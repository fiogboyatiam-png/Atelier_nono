// Contact, paiement, packs, alertes, parrainage, reçu, bilan et installation
let stockAlerts = [];
let privateSettings = {};

const PAY_CHOICES = { livraison: 'à la livraison', tmoney: 'par TMoney', flooz: 'par Flooz' };
const today = () => new Date().toLocaleDateString('en-CA');
const dayText = (value) => new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

async function rowsOf(query) {
  const { data, error } = await query;
  return error ? [] : data ?? [];
}

async function loadExtras() {
  stockAlerts = user ? await rowsOf(db.from('stock_alerts').select('*')) : [];
  if (!isAdmin) return;
  const { data } = await db.from('private_settings').select('*').maybeSingle();
  privateSettings = data ?? {};
  $('ntfyTopic').value = privateSettings.ntfy_topic ?? '';
}

// Contact : un numéro togolais à 8 chiffres reçoit l'indicatif 228
const waNumber = (phone) => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 8) return '';
  return digits.length === 8 ? `228${digits}` : digits;
};

function contactLinks(phone, text = '') {
  const digits = waNumber(phone);
  if (!digits) return '';
  return `<div class="contact">
    <a class="btn-light" href="tel:+${digits}">Appeler</a>
    <a class="btn-light" target="_blank" rel="noopener" href="https://wa.me/${digits}?text=${encodeURIComponent(text)}">WhatsApp</a>
  </div>`;
}

function showWho(name) {
  $('whoName').textContent = name ? name.split(' ')[0] : '';
  $('logoutTop').classList.toggle('hidden', !user);
}

// Choix du paiement et date promise, côté client
function promisePart(o) {
  if (o.total <= o.amount_paid || o.status === 'annulée') return '';
  return `<form class="promise" data-promise="${o.id}">
    <label>Je paierai le<input type="date" class="field" min="${today()}" value="${o.promise_date ?? ''}" required></label>
    <button class="btn-light">Noter</button>
  </form>`;
}

function promiseText(o) {
  if (!o.promise_date || o.total <= o.amount_paid) return '';
  return `<p class="pill pill-nouvelle">Paiement promis le ${dayText(o.promise_date)}</p>`;
}

function promiseNotices() {
  return orders.filter((o) => o.promise_date && o.promise_date <= today() && owed(o) > 0).map((o) => ({
    id: `promise-${o.id}-${o.promise_date}`, go: 'orders', target: String(o.id), tone: 'bad',
    title: `${o.customer_name} doit te payer`, body: `${owed(o)} F, promis le ${dayText(o.promise_date)}`
  }));
}

// Localisations reçues, avec les articles commandés
function positionNotices() {
  return orders.filter((o) => o.status === 'nouvelle' && orderMap(o)).map((o) => ({
    id: `gps-${o.id}-${o.gps_at ?? ''}`, go: 'orders', target: String(o.id), tone: 'good',
    title: o.gps_at ? `${o.customer_name} t'envoie sa localisation sur WhatsApp` : `${o.customer_name} a joint sa localisation`,
    body: `${itemsText(o)} - ${o.total} F`
  }));
}

// Préviens-moi
function alertButton(p) {
  const waiting = stockAlerts.some((a) => a.product_id === String(p.id) && a.user_id === user?.id);
  return `<p class="soldout">Épuisé</p>
    <button type="button" class="btn-light" data-alert="${p.id}">${waiting ? 'Tu seras prévenu' : 'Préviens-moi'}</button>`;
}

function backInStock() {
  return stockAlerts.filter((a) => a.user_id === user?.id)
    .map((a) => products.find((p) => String(p.id) === a.product_id && p.available && p.stock !== 0))
    .filter(Boolean)
    .map((p) => ({ id: `back-${p.id}`, go: 'product', target: String(p.id), tone: 'good', title: `${p.name} est de retour`, body: 'Commande vite, avant qu\'il soit épuisé.' }));
}

const waitingText = (p) => {
  const count = stockAlerts.filter((a) => a.product_id === String(p.id)).length;
  return count ? `<p class="text-sm">${count} personne(s) attendent son retour</p>` : '';
};

// Packs : un article composé d'autres articles
function openPack() {
  const list = products.filter((p) => p.available);
  $('packItems').innerHTML = list.map((p) => `<label class="flex gap-2"><input type="checkbox" value="${p.id}"> ${esc(p.name)} (${p.price} F)</label>`).join('');
  $('packForm').reset();
  $('packTotal').textContent = '';
  $('packDialog').showModal();
}

const packChoice = () => [...$('packItems').querySelectorAll('input:checked')]
  .map((box) => products.find((p) => String(p.id) === box.value));

async function createPack(event) {
  event.preventDefault();
  const chosen = packChoice();
  if (chosen.length < 2) return notify('Coche au moins deux articles.', true);
  const button = $('packForm').querySelector('.btn');
  button.disabled = true;
  try {
    const photos = [];
    for (const p of chosen) {
      if (p.image_url) photos.push(await copyPhoto(p.image_url));
    }
    const price = Number($('packPrice').value);
    const separate = sum(chosen, (p) => p.price);
    check(await db.from('products').insert({
      category: chosen[0].category,
      name: $('packName').value.trim(),
      hook: 'Ensemble, c\'est moins cher',
      price,
      old_price: separate > price ? separate : null,
      description: `Le pack contient : ${chosen.map((p) => p.name).join(', ')}.`,
      kind: 'Packs',
      choose_photo: false,
      available: true,
      image_url: photos[0] ?? null,
      images: photos.slice(1),
      colors: []
    }));
    $('packDialog').close();
    await loadProducts();
    await loadAdmin();
    notify('Pack mis en vente.');
  } finally {
    button.disabled = false;
  }
}

// Reçu en image
function wrapText(pen, text, width) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (pen.measureText(next).width > width && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines;
}

async function receipt(id) {
  const order = (isAdmin ? orders : myOrders).find((o) => String(o.id) === id);
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  const font = '32px "Plus Jakarta Sans", sans-serif';
  pen.font = font;
  const rows = order.items.map((i) => ({ lines: wrapText(pen, `${i.qty} x ${i.name}${colorOf(i)}`, 520), price: `${i.qty * i.price} F` }));
  canvas.width = 800;
  canvas.height = 560 + sum(rows, (r) => r.lines.length * 44 + 8);
  pen.fillStyle = '#fffaf1';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#2f2142';
  pen.fillRect(0, 0, canvas.width, 170);
  const write = (text, x, y, style = font, color = '#2f2142', align = 'left') => {
    pen.font = style;
    pen.fillStyle = color;
    pen.textAlign = align;
    pen.fillText(text, x, y);
  };
  write("L'Atelier de Norel", 400, 85, '600 52px "Playfair Display", serif', '#fffaf1', 'center');
  write(`Reçu du ${new Date(order.created_at).toLocaleDateString('fr-FR')}`, 400, 135, font, '#f0cd7c', 'center');
  write(order.customer_name, 50, 240, '600 38px "Plus Jakarta Sans", sans-serif');
  let y = 310;
  for (const row of rows) {
    write(row.price, 750, y, font, '#2f2142', 'right');
    for (const line of row.lines) {
      write(line, 50, y);
      y += 44;
    }
    y += 8;
  }
  pen.fillStyle = '#e3b95b';
  pen.fillRect(50, y, 700, 4);
  const rest = order.total - order.amount_paid;
  [['Total', order.total], ['Payé', order.amount_paid], ['Reste', rest]].forEach(([label, value], index) => {
    const style = '600 36px "Plus Jakarta Sans", sans-serif';
    const color = label === 'Reste' && rest > 0 ? '#9f1239' : '#2f2142';
    write(label, 50, y + 60 + index * 52, style, color);
    write(`${value} F`, 750, y + 60 + index * 52, style, color, 'right');
  });
  write('Merci pour ta commande.', 400, y + 230, font, '#6d2a86', 'center');
  const blob = await new Promise((resolve) => canvas.toBlob(resolve));
  const file = new File([blob], 'recu Norel.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(() => download(file.name, blob));
  } else {
    download(file.name, blob);
  }
}

// Bilan du mois
function renderMonth() {
  const month = $('month').value || today().slice(0, 7);
  $('month').value = month;
  const within = (value) => new Date(value).toLocaleDateString('en-CA').startsWith(month);
  const delivered = orders.filter((o) => o.status === 'livrée' && within(o.created_at));
  const received = sum(orders.flatMap((o) => o.payments ?? []).filter((x) => within(x.at)), (x) => x.amount);
  const spent = sum(purchasesList.filter((p) => p.status === 'acheté' && within(p.created_at)), (p) => p.total);
  const count = new Map();
  for (const item of delivered.flatMap((o) => o.items).filter((i) => i.pid)) {
    count.set(item.name, (count.get(item.name) ?? 0) + item.qty);
  }
  const best = [...count].sort((a, b) => b[1] - a[1])[0];
  $('monthSummary').innerHTML = [
    ['Ventes livrées', `${sum(delivered, (o) => o.total)} F`],
    ['Argent reçu', `${received} F`],
    ['Dépensé en achats', `${spent} F`],
    ['Reçu moins achats', `${received - spent} F`],
    ['Article le plus vendu', best ? `${esc(best[0])} (${best[1]})` : 'aucun']
  ].map(([label, value]) => `<li><span>${label}</span><strong>${value}</strong></li>`).join('');
}

// Description : l'IA regarde la photo, sinon des phrases toutes prêtes
async function photoData() {
  const source = $('pPhoto').files[0]
    ?? (editingPhotos[0] ? await (await fetch(editingPhotos[0])).blob() : null);
  if (!source) return null;
  const small = await compress(source);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(small);
  });
}

async function describeProduct() {
  const button = $('pitchBtn');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Je regarde la photo...';
  try {
    const image = await photoData();
    if (!image) {
      fillPitch();
      return;
    }
    const { data } = await db.auth.getSession();
    const answer = await fetch('api/describe', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ image, name: $('pName').value.trim() })
    });
    const found = await answer.json().catch(() => ({}));
    if (!answer.ok) throw new Error(found.error ?? 'L\'IA n\'est pas disponible ici.');
    if (!$('pName').value.trim()) $('pName').value = found.name;
    $('pHook').value = found.hook;
    $('pDescription').value = found.description;
    $('moreFields').open = true;
  } catch (error) {
    if ($('pName').value.trim()) fillPitch();
    notify(`${error.message} Écris le nom pour avoir une phrase toute prête.`, true);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

// Position GPS : ajoutée à la fin du lieu, lue ensuite comme un lien vers la carte
const GPS = /\s*GPS (-?\d+\.\d+),(-?\d+\.\d+)$/;
let position = '';

const placeText = (room) => room.replace(GPS, '').replace(/\s*[,:]$/, '');
const orderMap = (o) => (o.gps ? `https://www.google.com/maps?q=${o.gps}` : mapUrl(o.room));
const mapUrl = (room) => {
  const found = room.match(GPS);
  return found ? `https://www.google.com/maps?q=${found[1]},${found[2]}` : '';
};

function setPosition(value) {
  position = value;
  $('gpsBtn').textContent = value ? 'Position jointe (toucher pour retirer)' : 'Joindre ma position';
  $('gpsBtn').className = `${value ? 'btn-light' : 'btn'} w-full`;
  $('gpsBtn').setAttribute('aria-pressed', !!value);
  applyMode();
}

const locate = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error('indisponible'));
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve(`${coords.latitude.toFixed(5)},${coords.longitude.toFixed(5)}`),
    reject,
    { enableHighAccuracy: true, timeout: 15000 }
  );
});

async function togglePosition() {
  if (position) return setPosition('');
  $('gpsBtn').textContent = 'Recherche de ta position...';
  try {
    setPosition(`GPS ${await locate()}`);
  } catch {
    setPosition('');
    notify('Position refusée ou introuvable. Active la localisation, ou écris un repère.', true);
  }
}

// Envoi de sa propre position : le lien WhatsApp est touché à la main,
// sinon l'iPhone bloque l'ouverture après la recherche GPS
async function sharePosition(target) {
  const order = isAdmin
    ? orders.find((o) => String(o.id) === target)
    : myOrders.find((o) => String(o.id) === target) ?? myOrders.find((o) => o.status === 'nouvelle');
  const person = isAdmin && !order ? peopleList().find((p) => p.key === target) : null;
  const number = isAdmin ? waNumber(order?.phone ?? person?.phone) : WHATSAPP_NUMBER;
  $('shareStatus').textContent = 'Recherche de ta position...';
  $('shareLink').classList.add('hidden');
  $('shareDialog').showModal();
  try {
    const gps = await locate();
    const url = `https://www.google.com/maps?q=${gps}`;
    const text = isAdmin
      ? `Bonjour ${order?.customer_name ?? person?.name ?? ''}, voici où je suis : ${url}`
      : [
        `Bonjour, c'est ${order?.customer_name ?? ($('firstName').value.trim() || 'un client')}. Voici ma position : ${url}`,
        ...(order ? [`Ma commande : ${itemsText(order)} (${order.total} F)`] : [])
      ].join('\n');
    // La notification de Norel part quand le client touche le bouton WhatsApp
    $('shareLink').onclick = isAdmin || !order ? null : async () => {
      await db.rpc('share_position', { p_id: String(order.id), p_gps: gps });
    };
    $('shareLink').href = `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
    $('shareLink').classList.remove('hidden');
    $('shareStatus').textContent = 'Position trouvée.';
  } catch {
    $('shareStatus').textContent = 'Position refusée ou introuvable. Active la localisation puis recommence.';
  }
}

// Fiche à transmettre au livreur : WhatsApp demande à qui l'envoyer
function courierLink(o) {
  if (o.status !== 'nouvelle' || /^(Retrait) :/.test(o.room)) return '';
  const rest = o.total - o.amount_paid;
  const text = [
    `Livraison pour ${o.customer_name}`,
    o.phone ? `Numéro : ${o.phone}` : '',
    `Lieu : ${placeText(o.room)}`,
    `Heure : ${o.recess_slot}`,
    `Articles : ${itemsText(o)}`,
    orderMap(o) ? `Carte : ${orderMap(o)}` : '',
    rest > 0 ? `À encaisser : ${rest} F` : 'Déjà payé'
  ].filter(Boolean).join('\n');
  return `<a class="btn-light" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">Envoyer au livreur</a>`;
}

// Tous les boutons d'une commande au même endroit : carte, livreur, appel
function deliveryTools(o, hello) {
  const number = waNumber(o.phone);
  const toDeliver = o.status === 'nouvelle';
  const link = (href, label) => `<a class="btn-light" target="_blank" rel="noopener" href="${href}">${label}</a>`;
  const chat = (text) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
  const map = orderMap(o);
  const buttons = [
    map ? link(map, 'Voir sur la carte') : '',
    !map && number && toDeliver && !/^Retrait :/.test(o.room)
      ? link(chat(`Bonjour ${o.customer_name}, peux-tu m'envoyer ta position ? Dans WhatsApp : trombone ou +, puis Localisation.`), 'Demander sa position')
      : '',
    number && toDeliver ? `<button type="button" class="btn-light" data-mypos="${o.id}">Envoyer ma position</button>` : '',
    courierLink(o),
    number ? `<a class="btn-light" href="tel:+${number}">Appeler</a>` : '',
    number ? link(chat(hello), 'WhatsApp') : ''
  ].join('');
  return buttons && `<div class="quick">${buttons}</div>`;
}

$('gpsBtn').addEventListener('click', togglePosition);

// Installation sur le téléphone
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;

async function openInstall() {
  if (installEvent) {
    await installEvent.prompt();
    installEvent = null;
    return;
  }
  const apple = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $('installSteps').innerHTML = (apple
    ? ['Ouvre ce site dans Safari.', 'Touche le bouton Partager (le carré avec une flèche).', 'Choisis « Sur l\'écran d\'accueil », puis « Ajouter ».']
    : ['Ouvre ce site dans Chrome.', 'Touche les trois points en haut à droite.', 'Choisis « Installer l\'application » ou « Ajouter à l\'écran d\'accueil ».'])
    .map((step) => `<li>${step}</li>`).join('');
  $('installDialog').showModal();
}

async function invite() {
  const code = user.id.replace(/-/g, '').slice(0, 8);
  const url = new URL(`connexion.html?parrain=${code}`, location.href).href;
  const text = `Viens commander chez L'Atelier de Norel : ${url}`;
  if (navigator.share) await navigator.share({ text }).catch(() => {});
  else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

async function applyReferral() {
  const code = localStorage.getItem('parrain');
  if (!code) return;
  const { error } = await db.rpc('use_referral', { p_code: code });
  if (!error) localStorage.removeItem('parrain');
}

document.addEventListener('click', async (event) => {
  const data = event.target.closest('button')?.dataset;
  if (!data) return;
  if (data.alert) {
    if (!user) return notify('Connecte-toi pour être prévenu.');
    const { error } = await db.from('stock_alerts').insert({ product_id: data.alert });
    if (error && error.code !== '23505') return notify(error.message, true);
    await loadExtras();
    renderProducts();
    notify('D\'accord, une notification t\'attendra ici quand il revient.');
  }
  if (data.mypos) await sharePosition(data.mypos);
  if (data.receipt) await receipt(data.receipt);
  if (data.cod) {
    check(await db.rpc('pay_on_delivery', { p_id: data.cod }));
    await loadDebt();
    notify('Noté : tu paies à la livraison.');
  }
  if (data.prep) {
    prepBy = data.prep;
    renderPrep();
  }
});

document.addEventListener('submit', async (event) => {
  const id = event.target.dataset?.promise;
  if (!id) return;
  event.preventDefault();
  check(await db.rpc('promise_payment', { p_id: id, p_date: event.target.querySelector('input').value }));
  await loadDebt();
  notify('Date notée. Merci.');
});

$('logoutTop').addEventListener('click', async () => {
  if (!confirm('Se déconnecter ?')) return;
  await db.auth.signOut();
  location.reload();
});

$('inviteBtn').addEventListener('click', invite);
$('accountBtn').addEventListener('click', () => {
  $('inviteBtn').classList.toggle('hidden', isAdmin || !settings.referral_bonus);
});

$('packBtn').addEventListener('click', openPack);
$('packForm').addEventListener('submit', createPack);
$('packItems').addEventListener('change', () => {
  $('packTotal').textContent = `Séparément : ${sum(packChoice(), (p) => p.price)} F`;
});

$('month').addEventListener('change', renderMonth);
document.querySelector('[data-view="sales"]').addEventListener('click', async () => {
  await loadRecaps();
  renderMonth();
});

$('extrasForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  check(await db.from('shop_settings').update({
    closed_message: $('closedMessage').value.trim() || null,
    referral_bonus: Number($('referralBonus').value) || null
  }).eq('id', true));
  await loadSettings();
  notify('Enregistré.');
});

$('ntfyNew').addEventListener('click', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  $('ntfyTopic').value = `norel-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
});

$('ntfyForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  check(await db.from('private_settings').update({ ntfy_topic: $('ntfyTopic').value.trim() || null }).eq('id', true));
  notify('Alerte enregistrée. Abonne-toi à ce code dans l\'appli ntfy.');
});

// Le chat reste entièrement visible quand le clavier du téléphone s'ouvre
window.visualViewport?.addEventListener('resize', () => {
  const view = window.visualViewport;
  const root = document.documentElement.style;
  root.setProperty('--view', `${view.height}px`);
  root.setProperty('--keyboard', `${Math.max(0, window.innerHeight - view.height - view.offsetTop)}px`);
});

if (standalone()) $('installBtn').classList.add('hidden');