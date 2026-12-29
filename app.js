const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const cart = new Map(JSON.parse(localStorage.getItem('cart') || '[]'));
const SECTIONS = {
  food: { label: 'Pains & Douceurs', categories: { pain: 'Pain', accompagnement: 'Accompagnement' } },
  boutique: { label: 'La Boutique', categories: { boutique: 'Article de boutique' } }
};
const STATUS_LABELS = { nouvelle: 'À livrer', 'livrée': 'Livrée', 'annulée': 'Annulée' };
let products = [];
let orders = [];
let accounts = [];
let user = null;
let isAdmin = false;
let section = 'food';
let tab = 'food';
let filter = 'nouvelle';
let myOrders = [];
let dueSections = [];
let settings = { is_open: true, debt_limit: null };
const TONES = {
  info: { title: 'Annonce', icon: 'megaphone' },
  good: { title: 'Bonne nouvelle', icon: 'circle-check' },
  bad: { title: 'Important', icon: 'triangle-alert' }
};

const esc = (value) => String(value ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function notify(text) {
  $('message').textContent = text;
  $('message').classList.remove('hidden');
  $('message').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function check({ data, error }) {
  if (error) {
    notify(error.message);
    throw error;
  }
  return data;
}

const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);
const owed = (order) => (order.status === 'livrée' ? order.total - order.amount_paid : 0);

async function loadProducts() {
  products = check(await db.from('products').select('*').order('price'));
  for (const category of ['pain', 'accompagnement', 'boutique']) {
    const items = products.filter((p) => p.category === category && p.available);
    $('list-' + category).innerHTML = items.map((p) => `
      <article class="card space-y-1">
        ${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy" class="aspect-square w-full rounded-xl object-cover">` : ''}
        <h3 class="font-semibold">${esc(p.name)}</h3>
        ${p.description ? `<p class="text-xs">${esc(p.description)}</p>` : ''}
        <p class="text-accent">${p.price} F</p>
        ${p.stock !== null && p.stock > 0 ? `<p class="text-xs">Il en reste ${p.stock}</p>` : ''}
        ${p.stock === 0
          ? '<p class="soldout">Épuisé</p>'
          : `<button type="button" class="btn w-full" data-add="${p.id}">Ajouter</button>`}
      </article>`).join('') || '<p class="text-sm">Bientôt disponible.</p>';
  }
}

function renderCart() {
  const lines = [];
  let total = 0;
  for (const [id, wanted] of cart) {
    const p = products.find((x) => x.id === id && x.available);
    if (!p || p.stock === 0) {
      cart.delete(id);
      continue;
    }
    const qty = Math.min(wanted, p.stock ?? wanted);
    cart.set(id, qty);
    total += p.price * qty;
    lines.push(`<li class="flex justify-between py-1"><span>${qty} x ${esc(p.name)}</span>
      <button type="button" class="text-accent" data-remove="${id}">Retirer 1</button></li>`);
  }
  localStorage.setItem('cart', JSON.stringify([...cart]));
  $('cart').innerHTML = lines.join('') + `<li class="font-semibold">Total : ${total} F</li>`;
}

function selectedRoom() {
  return $('room').value === 'other' ? $('otherRoom').value.trim() : $('room').value;
}

function setRoom(room) {
  const known = ROOMS.includes(room);
  $('room').value = !room ? '' : known ? room : 'other';
  $('otherRoom').value = known ? '' : room || '';
  $('room').dispatchEvent(new Event('change'));
}

function notice(message, title = TONES[message.tone].title, action = '') {
  return `<div class="notice notice-${message.tone}">
    <span class="notice-icon"><i data-lucide="${TONES[message.tone].icon}"></i></span>
    <div class="min-w-0 flex-1">
      <p class="notice-title">${esc(title)}</p>
      <p class="notice-body">${esc(message.body)}</p>
    </div>
    ${action}
  </div>`;
}

async function loadMessages() {
  const messages = check(await db.from('announcements').select('*').order('created_at', { ascending: false }).limit(50));
  const visible = messages.filter((m) => m.section === tab
    && (!m.user_id || (m.user_id === user?.id && dueSections.includes(m.section))));
  $('news').innerHTML = visible.map((m) => notice(m)).join('');
  lucide.createIcons();
  if (!isAdmin) return;
  $('messageLabel').textContent = `Message aux clients : ${SECTIONS[section].label}`;
  $('adminMessages').innerHTML = messages.filter((m) => m.section === section).map((m) => {
    const account = accounts.find((a) => a.user_id === m.user_id);
    const target = m.user_id ? `Rappel à ${account?.first_name || 'un client'}` : 'Annonce à tous';
    return notice(m, target, `<button class="notice-delete" data-unpost="${m.id}" aria-label="Supprimer"><i data-lucide="trash-2"></i></button>`);
  }).join('');
  lucide.createIcons();
}

async function loadDebt() {
  const mine = check(await db.from('orders').select('*').eq('user_id', user.id).order('created_at', { ascending: false }));
  const parts = Object.entries(SECTIONS)
    .map(([key, { label }]) => ({ key, label, due: sum(mine.filter((o) => o.section === key), owed) }))
    .filter((part) => part.due > 0);
  dueSections = parts.map((part) => part.key);
  $('debt').textContent = `Il te reste à régler : ${parts.map((p) => `${p.due} F (${p.label})`).join(', ')}.`;
  $('debt').classList.toggle('hidden', !parts.length);
  myOrders = mine;
  $('history').classList.toggle('hidden', !mine.length);
  $('historyList').innerHTML = mine.map((o) => `
    <article class="card space-y-2">
      <div class="flex items-center justify-between gap-2">
        <p class="font-semibold">${new Date(o.created_at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <span class="pill pill-${o.status}">${o.status === 'nouvelle' ? 'En attente' : STATUS_LABELS[o.status]}</span>
      </div>
      <ul class="text-sm">${o.items.map((i) => `<li class="flex justify-between"><span>${i.qty} x ${esc(i.name)}</span><span>${i.qty * i.price} F</span></li>`).join('')}</ul>
      <p class="flex justify-between border-t border-ink/10 pt-2 font-semibold"><span>Total</span><span>${o.total} F</span></p>
      ${o.status === 'annulée' ? '' : o.amount_paid >= o.total
        ? '<p class="pill pill-livrée">Payée</p>'
        : `<p class="pill pill-due">Payé ${o.amount_paid} F, reste ${o.total - o.amount_paid} F</p>`}
      <button type="button" class="btn-light w-full" data-again="${o.id}">Commander à nouveau</button>
    </article>`).join('');
}

async function loadSettings() {
  settings = check(await db.from('shop_settings').select('*').single());
  $('status').textContent = settings.is_open ? 'Commandes ouvertes' : 'Commandes fermées';
  $('status').classList.toggle('closed', !settings.is_open);
  $('orderBtn').disabled = !settings.is_open;
  $('openBtn').textContent = settings.is_open ? 'Fermer les commandes' : 'Ouvrir les commandes';
  $('debtLimit').value = settings.debt_limit ?? '';
}

async function loadAdmin() {
  orders = check(await db.from('orders').select('*').order('created_at', { ascending: false }));
  accounts = check(await db.rpc('admin_accounts'));
  renderAdmin();
  await loadMessages();
}

const stat = (value, label) => `<div class="card stat"><strong>${value}</strong><span>${label}</span></div>`;

function renderAdmin() {
  const fresh = orders.filter((o) => o.status === 'nouvelle').length;
  const active = orders.filter((o) => o.status !== 'annulée');
  $('adminBtn').textContent = fresh ? `Espace Norel (${fresh})` : 'Espace Norel';
  $('globalSummary').textContent = `Les deux parties : ${sum(active, (o) => o.amount_paid)} F encaissés, ${sum(active, owed)} F à récupérer.`;

  const mine = orders.filter((o) => o.section === section);
  const paidList = mine.filter((o) => o.status !== 'annulée');
  $('summary').innerHTML = stat(mine.filter((o) => o.status === 'nouvelle').length, 'à livrer')
    + stat(`${sum(paidList, (o) => o.amount_paid)} F`, 'encaissés')
    + stat(`${sum(paidList, owed)} F`, 'à récupérer');
  document.querySelectorAll('[data-section]').forEach((b) => {
    const count = orders.filter((o) => o.section === b.dataset.section && o.status === 'nouvelle').length;
    b.className = b.dataset.section === section ? 'btn' : 'btn-light';
    b.textContent = SECTIONS[b.dataset.section].label + (count ? ` (${count})` : '');
  });

  const shown = mine.filter((o) => filter === 'all'
    || (filter === 'unpaid' ? owed(o) > 0 : o.status === filter));
  $('adminOrders').innerHTML = shown.slice(0, 100).map((o) => `
    <article class="card space-y-2">
      <div class="flex justify-between gap-2">
        <div>
          <p class="text-lg font-semibold">${esc(o.customer_name)}</p>
          <p class="text-sm">${esc(o.room)} - ${esc(o.recess_slot)}</p>
        </div>
        <span class="pill pill-${o.status}">${STATUS_LABELS[o.status]}</span>
      </div>
      <ul>${o.items.map((i) => `<li>${i.qty} x ${esc(i.name)}</li>`).join('')}</ul>
      <p class="text-xs">${new Date(o.created_at).toLocaleString('fr-FR')}</p>
      <p class="font-semibold">Total ${o.total} F ${o.status === 'annulée' ? '' : o.amount_paid >= o.total ? '- payé' : `- reste ${o.total - o.amount_paid} F`}</p>
      <div class="grid gap-2">
        ${o.status === 'nouvelle' ? `<button class="btn" data-order="${o.id}" data-state="livrée">Marquer livrée</button>` : ''}
        ${o.status !== 'annulée' && o.amount_paid < o.total ? `<button class="btn" data-full="${o.id}">Tout payé</button>
        <button class="btn-light" data-pay="${o.id}">Paiement partiel</button>` : ''}
        ${o.status === 'nouvelle' ? `<button class="btn-light" data-order="${o.id}" data-state="annulée">Annuler la commande</button>` : ''}
        ${o.status !== 'nouvelle' ? `<button class="btn-light" data-order="${o.id}" data-state="nouvelle">Remettre à livrer</button>` : ''}
        ${o.amount_paid ? `<button class="btn-light" data-unpay="${o.id}">Effacer le paiement</button>` : ''}
      </div>
    </article>`).join('') || '<p>Aucune commande ici.</p>';

  const key = section === 'food' ? 'food' : 'shop';
  const sorted = [...accounts].sort((a, b) => b[`${key}_due`] - a[`${key}_due`]);
  $('adminAccounts').innerHTML = sorted.map((a) => {
    const due = Number(a[`${key}_due`]);
    let phone = String(a.phone || '').replace(/\D/g, '');
    if (phone.length === 8) phone = '228' + phone;
    const text = `Bonjour ${a.first_name || ''}, il te reste ${due} F à régler à L'Atelier de Norel (${SECTIONS[section].label}). Merci.`;
    return `<article class="card space-y-2 text-sm">
      <div class="flex items-center justify-between gap-2">
        <p class="text-lg font-semibold">${esc(a.first_name || 'Sans prénom')}</p>
        <span class="pill ${due ? 'pill-due' : 'pill-livrée'}">${due ? `Doit ${due} F` : 'À jour'}</span>
      </div>
      <p>${esc(a.room)} - ${a[`${key}_orders`]} commandes</p>
      <p>${esc(a.phone || 'Pas de numéro')}<br>${esc(a.email)}</p>
      ${due ? `<button class="btn w-full" data-remind="${a.user_id}">Rappel sur le site</button>
      <a class="btn-light block text-center" target="_blank" rel="noopener" href="https://wa.me/${phone}?text=${encodeURIComponent(text)}">Rappel sur WhatsApp</a>` : ''}
    </article>`;
  }).join('') || '<p>Aucun compte client.</p>';

  $('adminProducts').innerHTML = products.filter((p) => p.category in SECTIONS[section].categories).map((p) => `
    <article class="card space-y-2">
      <div class="flex justify-between gap-2">
        <p class="font-semibold">${esc(p.name)} - ${p.price} F</p>
        <span class="pill ${p.available && p.stock !== 0 ? 'pill-livrée' : 'pill-due'}">${!p.available ? 'Masqué' : p.stock === 0 ? 'Épuisé' : p.stock === null ? 'En vente' : `Stock ${p.stock}`}</span>
      </div>
      <div class="grid grid-cols-3 gap-2 text-sm">
        <button class="btn-light" data-edit="${p.id}">Modifier</button>
        <button class="btn-light" data-toggle="${p.id}">${p.available ? 'Masquer' : 'Afficher'}</button>
        <button class="btn-light" data-delete="${p.id}">Supprimer</button>
      </div>
    </article>`).join('') || '<p>Aucun produit.</p>';
}

function resetProductForm() {
  $('productForm').reset();
  $('pId').value = '';
  $('formTitle').textContent = 'Nouveau produit';
  $('pCategory').innerHTML = Object.entries(SECTIONS[section].categories)
    .map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
}

function showAdmin(visible) {
  $('admin').classList.toggle('hidden', !visible);
  $('shop').classList.toggle('hidden', visible);
}

async function refreshSession() {
  user = (await db.auth.getSession()).data.session?.user ?? null;
  isAdmin = user ? check(await db.rpc('is_admin')) === true : false;
  $('adminBtn').classList.toggle('hidden', !isAdmin);
  if (!user || isAdmin) return;
  const saved = check(await db.from('profiles').select('*').eq('id', user.id).maybeSingle());
  const profile = saved ?? user.user_metadata;
  $('firstName').value = profile.first_name || '';
  setRoom(profile.room);
  await loadDebt();
}

function watch() {
  db.channel('live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, loadMessages)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, async ({ eventType, new: order }) => {
      if (isAdmin) {
        if (eventType === 'INSERT') {
          const text = `Nouvelle commande de ${order.customer_name} (${order.room}) : ${order.total} F`;
          notify(text);
          if (window.Notification?.permission === 'granted') {
            try {
              new Notification("L'Atelier de Norel", { body: text });
            } catch (error) {
              console.warn(error);
            }
          }
        }
        await loadAdmin();
      } else if (user) {
        await loadDebt();
        await loadMessages();
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'shop_settings' }, loadSettings)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, async () => {
      await loadProducts();
      renderCart();
    })
    .subscribe();
}

async function removePhoto(url) {
  const path = url?.split('/photos/')[1];
  if (path) check(await db.storage.from('photos').remove([path]));
}

async function compress(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  context.fillStyle = '#FFFFFF';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
}

$('productForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const id = $('pId').value;
    const previous = products.find((p) => p.id === id);
    const row = {
      category: $('pCategory').value,
      name: $('pName').value.trim(),
      price: Number($('pPrice').value),
      description: $('pDescription').value.trim() || null,
      available: $('pAvailable').checked,
      stock: $('pStock').value === '' ? null : Number($('pStock').value)
    };
    const file = $('pPhoto').files[0];
    if (file) {
      const path = `products/${crypto.randomUUID()}.jpg`;
      check(await db.storage.from('photos').upload(path, await compress(file), { contentType: 'image/jpeg' }));
      row.image_url = db.storage.from('photos').getPublicUrl(path).data.publicUrl;
    }
    check(id ? await db.from('products').update(row).eq('id', id) : await db.from('products').insert(row));
    if (file) await removePhoto(previous?.image_url);
    resetProductForm();
    await loadProducts();
    renderAdmin();
    notify('Produit enregistré.');
  } finally {
    button.disabled = false;
  }
});

$('messageForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  check(await db.from('announcements').insert({ body: $('messageBody').value.trim(), tone: $('messageTone').value, section }));
  event.target.reset();
  await loadMessages();
  notify('Message publié.');
});

$('orderForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!cart.size) return notify('Ton panier est vide.');
  if (!user) {
    location.href = 'connexion.html';
    return;
  }
  const name = $('firstName').value.trim();
  const room = selectedRoom();
  const slot = $('slot').value;
  $('orderBtn').disabled = true;
  try {
    const order = check(await db.rpc('place_order', {
      p_name: name,
      p_room: room,
      p_slot: slot,
      p_items: [...cart].map(([id, qty]) => ({ id, qty }))
    }));
    const text = [
      `Commande #${order.id} - L'Atelier de Norel`,
      `Prénom : ${name}`,
      `Salle : ${room}`,
      `Récréation : ${slot}`,
      ...order.items.map((i) => `${i.qty} x ${i.name} (${i.price} F)`),
      `Total : ${order.total} F`
    ].join('\n');
    $('waLink').href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
    $('waLink').classList.remove('hidden');
    cart.clear();
    renderCart();
    notify('Commande enregistrée. Envoie maintenant le récapitulatif sur WhatsApp.');
    await loadProducts();
    renderCart();
    if (!isAdmin) await loadDebt();
    if (!isAdmin) {
      check(await db.from('profiles').upsert({ id: user.id, first_name: name, room }));
    }
  } finally {
    $('orderBtn').disabled = !settings.is_open;
  }
});

$('openBtn').addEventListener('click', async () => {
  check(await db.from('shop_settings').update({ is_open: !settings.is_open }).eq('id', true));
  await loadSettings();
});

$('limitForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const limit = $('debtLimit').value === '' ? null : Number($('debtLimit').value);
  check(await db.from('shop_settings').update({ debt_limit: limit }).eq('id', true));
  await loadSettings();
  notify('Limite enregistrée.');
});

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;

  if (data.tab) {
    for (const id of ['food', 'boutique']) $(id).classList.toggle('hidden', id !== data.tab);
    document.querySelectorAll('[data-tab]').forEach((b) => {
      b.className = b.dataset.tab === data.tab ? 'btn' : 'btn-light';
    });
    tab = data.tab;
    await loadMessages();
  }
  if (data.add) {
    const stock = products.find((p) => p.id === data.add)?.stock ?? 20;
    cart.set(data.add, Math.min(20, stock, (cart.get(data.add) || 0) + 1));
    $('waLink').classList.add('hidden');
    renderCart();
  }
  if (data.remove) {
    cart.get(data.remove) > 1 ? cart.set(data.remove, cart.get(data.remove) - 1) : cart.delete(data.remove);
    renderCart();
  }
  if (data.section) {
    section = data.section;
    resetProductForm();
    renderAdmin();
    await loadMessages();
  }
  if (data.view) {
    for (const view of document.querySelectorAll('[data-view]')) {
      view.setAttribute('aria-pressed', view === button);
      $('view-' + view.dataset.view).classList.toggle('hidden', view !== button);
    }
  }
  if (data.filter) {
    filter = data.filter;
    document.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b === button));
    renderAdmin();
  }
  if (data.order) {
    if (data.state === 'annulée' && !confirm('Annuler cette commande ?')) return;
    check(await db.from('orders').update({ status: data.state }).eq('id', data.order));
    await loadAdmin();
  }
  if (data.full) {
    const order = orders.find((o) => String(o.id) === data.full);
    if (!confirm(`${order.customer_name} a payé ${order.total - order.amount_paid} F ?`)) return;
    check(await db.from('orders').update({ amount_paid: order.total }).eq('id', data.full));
    await loadAdmin();
  }
  if (data.again) {
    for (const item of myOrders.find((o) => String(o.id) === data.again).items) {
      if (products.some((p) => p.id === item.pid && p.available)) cart.set(item.pid, item.qty);
    }
    renderCart();
    notify('Les produits encore disponibles sont dans ton panier.');
  }
  if (data.pay) {
    const order = orders.find((o) => String(o.id) === data.pay);
    const rest = order.total - order.amount_paid;
    const answer = prompt(`Montant reçu en F (reste ${rest} F)`, rest);
    if (answer === null) return;
    const amount = Number(answer);
    if (!Number.isInteger(amount) || amount < 1 || amount > rest) {
      notify(`Saisis un montant entre 1 et ${rest} F.`);
      return;
    }
    check(await db.from('orders').update({ amount_paid: order.amount_paid + amount }).eq('id', data.pay));
    await loadAdmin();
  }
  if (data.unpay && confirm('Remettre le montant payé à zéro ?')) {
    check(await db.from('orders').update({ amount_paid: 0 }).eq('id', data.unpay));
    await loadAdmin();
  }
  if (data.remind) {
    const body = `Rappel : pense à régler ce que tu dois (${SECTIONS[section].label}). Merci.`;
    check(await db.from('announcements').insert({ body, user_id: data.remind, tone: 'bad', section }));
    await loadMessages();
    notify('Rappel envoyé.');
  }
  if (data.unpost) {
    check(await db.from('announcements').delete().eq('id', data.unpost));
    await loadMessages();
  }
  if (data.toggle) {
    const p = products.find((x) => x.id === data.toggle);
    check(await db.from('products').update({ available: !p.available }).eq('id', p.id));
    await loadProducts();
    renderAdmin();
  }
  if (data.edit) {
    const p = products.find((x) => x.id === data.edit);
    resetProductForm();
    $('formTitle').textContent = 'Modifier le produit';
    $('pId').value = p.id;
    $('pCategory').value = p.category;
    $('pName').value = p.name;
    $('pPrice').value = p.price;
    $('pDescription').value = p.description || '';
    $('pAvailable').checked = p.available;
    $('pStock').value = p.stock ?? '';
    $('productForm').scrollIntoView({ behavior: 'smooth' });
  }
  if (data.delete && confirm('Supprimer ce produit ?')) {
    const p = products.find((x) => x.id === data.delete);
    check(await db.from('products').delete().eq('id', p.id));
    await removePhoto(p.image_url);
    await loadProducts();
    renderAdmin();
  }
});

$('newProduct').addEventListener('click', resetProductForm);

$('room').innerHTML = '<option value="">Salle</option>'
  + ROOMS.map((r) => `<option>${r}</option>`).join('')
  + '<option value="other">Autre salle</option>';

$('room').addEventListener('change', () => {
  const other = $('room').value === 'other';
  $('otherRoom').classList.toggle('hidden', !other);
  $('otherRoom').required = other;
});

$('adminBtn').addEventListener('click', async () => {
  window.Notification?.requestPermission();
  showAdmin(true);
  resetProductForm();
  await loadProducts();
  await loadAdmin();
});

$('backBtn').addEventListener('click', async () => {
  showAdmin(false);
  await loadProducts();
  renderCart();
});

async function start() {
  lucide.createIcons();
  await loadProducts();
  renderCart();
  await refreshSession();
  await loadSettings();
  await loadMessages();
  watch();
}

start();