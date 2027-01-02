const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const cart = new Map(JSON.parse(localStorage.getItem('cart') || '[]'));
let SECTIONS = {};
const STATUS_LABELS = { nouvelle: 'À livrer', 'livrée': 'Livrée', 'annulée': 'Annulée' };
let products = [];
let orders = [];
let accounts = [];
let user = null;
let isAdmin = false;
let section = 'food';
let tab = '';
let guestOk = false;
let chats = [];
const favorites = new Set(JSON.parse(localStorage.getItem('favorites') || '[]'));
const HELP = {
  services: 'Les services que tu proposes. Les clients te contactent sur WhatsApp.',
  prep: '',
  debts: '',
  requests: '',
  cleanup: '',
  price: 'Des prix conseillés à partir de ce que tu as payé.',
  sales: 'Les articles les plus commandés, sans les commandes annulées.',
  reviews: 'Un avis n\'est visible par tous qu\'après ton accord.',
  orders: 'Chaque carte est une commande. Livre-la, touche « Marquer livrée », puis enregistre le paiement reçu.',
  clients: 'Pour chaque client : ce qu\'il a acheté et ce qu\'il te doit. Tu décides d\'offrir un bonus ou non.',
  products: 'Ajoute ou modifie tes articles. « Masquer » retire un article de la vente sans le supprimer.',
  messages: 'Publie une annonce visible par tous, ou réponds aux discussions des clients.',
  buy: 'Écris le prix des lots, puis ton budget.',
  partners: 'Les articles des autres, vendus sur ton site. Ton pourcentage est calculé à chaque commande.',
  profiles: 'Tous les comptes clients et tes revendeurs.',
  shopfront: 'Change le slogan, les rubriques et leurs photos.',
  settings: 'Fixe la dette maximale, ton lieu de retrait et tes zones de livraison.'
};
let shopNumber = WHATSAPP_NUMBER;
let rooms = ROOMS;
let showRead = false;
let beforeFavorites = '';
const dismissed = new Set(JSON.parse(localStorage.getItem('dismissed') || '[]'));
let botLog = [];
let human = false;
let editingPhotos = [];
let kind = '';
let reviews = [];
let installEvent = null;
let bonuses = [];
let costs = new Map();
let allMessages = [];
let notices = [];
const seen = new Set(JSON.parse(localStorage.getItem('seen') || '[]'));
const colorOf = (item) => [item.model ? ` - modèle ${item.model}` : '', item.color ? ` (${item.color})` : ''].join('');
const thumbOf = (item) => (item.photo ? `<img src="${esc(item.photo)}" alt="" class="thumb-mini">` : '');
const photosOf = (p) => [p.image_url, ...(p.images ?? [])].filter(Boolean);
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

function notify(text, failed = false) {
  $('message').classList.toggle('error', failed);
  (document.activeElement?.closest('dialog[open]') ?? [...document.querySelectorAll('dialog[open]')].pop() ?? document.querySelector('main')).prepend($('message'));
  $('message').textContent = text;
  $('message').classList.remove('hidden');
  $('message').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  // Le message s'en va tout seul, ou d'un toucher
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => $('message').classList.add('hidden'), failed ? 12000 : 5000);
}

$('message').addEventListener('click', () => $('message').classList.add('hidden'));

function check({ data, error }) {
  if (error) {
    notify(error.message, true);
    throw error;
  }
  return data;
}

const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);
const owed = (order) => (order.status === 'livrée' ? order.total - order.amount_paid : 0);

function productCard(p, list) {
  const photos = photosOf(p);
  const colors = p.colors ?? [];
  const favorite = favorites.has(p.id);
  const isNew = p.created_at && Date.now() - new Date(p.created_at) < 14 * 864e5;
  return `<article class="card product space-y-2" data-id="${p.id}">
    <div class="photo">
      ${photos.length
        ? `<div class="slides">${photos.map((url) => `<button type="button" class="zoom" data-zoom="${p.id}" data-start="${esc(url)}" aria-label="Agrandir ${esc(p.name)}"><img src="${esc(url)}" alt="${esc(p.name)}" loading="lazy"></button>`).join('')}</div>`
        : '<span class="no-photo"><i data-lucide="image"></i></span>'}
      ${photos.length > 1 ? `<button type="button" class="arrow prev" data-slide="-1" aria-label="Photo précédente">&#8249;</button>
      <button type="button" class="arrow next" data-slide="1" aria-label="Photo suivante">&#8250;</button>
      <span class="counter">1 / ${photos.length}</span>` : ''}
      <button type="button" class="heart ${favorite ? 'on' : ''}" data-fav="${p.id}" aria-pressed="${favorite}" aria-label="Favori"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 16.5 2 12.8 2 9a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 3.8-3 7.5-10 12z"/></svg></button>
      <div class="badges">${p.old_price > p.price ? '<span class="promo">Promo</span>' : ''}${isNew ? '<span class="promo new">Nouveau</span>' : ''}</div>
    </div>
    <h3 class="font-semibold clamp">${esc(p.name)}</h3>
    ${partnerTag(p)}
    ${p.hook ? `<p class="hook clamp">${esc(p.hook)}</p>` : ''}
    <p class="price">${p.old_price > p.price ? `<s>${p.old_price} F</s> ` : ''}<strong>${p.price} F</strong></p>
    ${p.choose_photo !== false && photos.length > 1 ? `<fieldset class="models"><legend class="text-xs font-semibold">Choisis ton modèle</legend>${photos.map((url, i) => `<label><input type="radio" name="${list}-model-${p.id}" value="${esc(url)}" data-index="${i}" ${i ? '' : 'checked'}><span><img src="${esc(url)}" alt="Modèle ${i + 1}">${i + 1}</span></label>`).join('')}</fieldset>` : ''}
    ${colors.length ? `<fieldset class="colors"><legend class="sr-only">Couleur</legend>${colors.map((c, i) => `<label><input type="radio" name="${list}-${p.id}" value="${esc(c)}" ${i ? '' : 'checked'}><span>${esc(c)}</span></label>`).join('')}</fieldset>` : ''}
    ${p.stock !== null && p.stock > 0 ? `<p class="text-xs">Il en reste ${p.stock}</p>` : ''}
    <div class="card-actions">
      ${p.stock === 0 ? alertButton(p) : `<button type="button" class="btn" data-add="${p.id}">Ajouter</button>`}
      ${p.description ? `<button type="button" class="btn-light" data-details="${p.id}">Détails</button>` : ''}
      <button type="button" class="btn-light" data-share="${p.id}" aria-label="Partager"><i data-lucide="share-2"></i></button>
    </div>
  </article>`;
}

async function loadProducts() {
  products = check(await db.from('products').select('*').order('price'));
  renderProducts();
  renderKindPicks();
}

function shopItems(items) {
  const kinds = [...new Set(items.map((p) => p.kind).filter(Boolean))];
  if (!kinds.includes(kind)) kind = '';
  $('kinds').innerHTML = kinds.length
    ? ['', ...kinds].map((k) => `<button type="button" data-kind="${esc(k)}" aria-pressed="${k === kind}">${esc(k || 'Tout')}</button>`).join('')
    : '';
  const query = plain($('search').value.trim());
  const order = $('sort').value;
  return items
    .filter((p) => (!kind || p.kind === kind) && plain(`${p.name} ${p.description ?? ''} ${p.kind ?? ''}`).includes(query))
    .sort((a, b) => (order === 'cheap' ? a.price - b.price
      : order === 'costly' ? b.price - a.price
        : String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))));
}

const sectionOf = (product) => product.category;
const goalOf = (key) => SECTIONS[key]?.goal;
const bonusLeft = (key, userId) => sum(bonuses.filter((b) => b.section === key && b.user_id === userId), (b) => b.remaining);

function purchases(list, key, userId) {
  const last = bonuses.filter((b) => b.section === key && b.user_id === userId)
    .map((b) => b.created_at).sort().pop() ?? '';
  const names = new Map();
  let total = 0;
  let recent = 0;
  for (const order of list.filter((o) => o.section === key && o.status === 'livrée')) {
    for (const item of order.items.filter((i) => i.pid)) {
      names.set(item.name, (names.get(item.name) ?? 0) + item.qty);
      total += item.qty;
      if (order.created_at > last) recent += item.qty;
    }
  }
  return { names, total, recent };
}

function renderLoyalty() {
  if (!user || isAdmin) return;
  const lines = Object.entries(SECTIONS).flatMap(([key, { label }]) => {
    const gift = bonusLeft(key, user.id);
    const goal = goalOf(key);
    const { recent } = purchases(myOrders, key, user.id);
    return [
      gift ? `Cadeau : ${gift} F offerts sur ta prochaine commande (${label}).` : '',
      goal && recent ? `${label} : ${recent} sur ${goal} achats vers un bonus.` : ''
    ].filter(Boolean);
  });
  $('loyalty').innerHTML = lines.map((line) => `<span class="block">${esc(line)}</span>`).join('');
  $('loyalty').classList.toggle('hidden', !lines.length);
}

async function loadBonuses() {
  bonuses = user ? check(await db.from('bonuses').select('*')) : [];
  await loadExtras();
}

async function loadReviews() {
  reviews = check(await db.from('reviews').select('*').order('created_at', { ascending: false }).limit(50));
  const stars = (n) => '&#9733;'.repeat(n) + '&#9734;'.repeat(5 - n);
  const card = (r, actions = '') => `<article class="card space-y-1">
    <p class="text-accent">${stars(r.rating)}</p>
    <p>${esc(r.body)}</p>
    <p class="text-xs font-semibold">${esc(r.author)}</p>${actions}
  </article>`;
  $('reviewList').innerHTML = reviews.filter((r) => r.approved).slice(0, 6).map((r) => card(r)).join('') || '<p class="text-sm">Pas encore d\'avis.</p>';
  $('reviewForm').classList.toggle('hidden', !user || isAdmin);
  $('adminReviews').innerHTML = reviews.map((r) => card(r, `<div class="flex gap-2">
    ${r.approved ? '<span class="pill pill-livrée">Publié</span>' : `<button type="button" class="btn" data-approve="${r.id}">Publier</button>`}
    <button type="button" class="btn-light" data-unreview="${r.id}">Supprimer</button></div>`)).join('') || '<p>Aucun avis.</p>';
}

async function share(id) {
  const p = products.find((x) => x.id === id);
  const url = new URL(`index.html?article=${id}`, location.href).href;
  const text = `${p.name} à ${p.price} F chez Norel`;
  if (navigator.share) {
    await navigator.share({ title: p.name, text, url }).catch(() => {});
  } else {
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text} : ${url}`)}`, '_blank', 'noopener');
  }
}

function openSharedArticle() {
  const id = new URLSearchParams(location.search).get('article');
  const p = products.find((x) => x.id === id && x.available);
  if (!p) return;
  showTab(p.category);
  $('catalog').querySelector(`[data-id="${p.id}"]`)?.scrollIntoView({ block: 'center' });
}

async function loadServices() {
  const services = check(await db.from('services').select('*').order('created_at'));
  const card = (item, action) => `<article class="card space-y-2">
    ${item.image_url ? `<img src="${esc(item.image_url)}" alt="${esc(item.title)}" loading="lazy" class="service-photo">` : ''}
    <h3 class="font-display text-xl">${esc(item.title)}</h3>
    ${item.hook ? `<p class="hook">${esc(item.hook)}</p>` : ''}
    ${item.details ? `<p class="text-sm">${esc(item.details)}</p>` : ''}
    ${item.price_label ? `<p class="font-semibold text-accent">${esc(item.price_label)}</p>` : ''}
    ${action}
  </article>`;
  $('serviceList').innerHTML = services.map((item) => card(item, `<a class="btn block text-center" target="_blank" rel="noopener" href="https://wa.me/${shopNumber}?text=${encodeURIComponent(`Bonjour, je suis intéressé par le service : ${item.title}`)}">Demander</a>`)).join('') || '<p class="text-sm">Bientôt disponible.</p>';
  $('adminServices').innerHTML = services.map((item) => card(item, `<button type="button" class="btn-light w-full" data-unservice="${item.id}">Supprimer</button>`)).join('') || '<p>Aucun service publié.</p>';
}

function renderProducts() {
  const visible = products.filter((p) => p.available);
  for (const list of ['catalog', 'favoris']) {
    let items = visible.filter((p) => (list === 'favoris' ? favorites.has(p.id)
      : tab.startsWith('partner-') ? `partner-${p.partner_id}` === tab : p.category === tab));
    if (list === 'catalog') items = shopItems(items);
    const empty = list === 'favoris' ? 'Touche le cœur d\'un article pour le retrouver ici.' : 'Bientôt disponible.';
    $('list-' + list).innerHTML = items.map((p) => productCard(p, list)).join('') || `<p class="text-sm">${empty}</p>`;
  }
  renderShowcase();
  lucide.createIcons();
}

function renderCart() {
  const lines = [];
  const used = new Map();
  let total = 0;
  let count = 0;
  for (const [key, wanted] of cart) {
    const [id, color = '', photo = ''] = key.split('|');
    const p = products.find((x) => x.id === id && x.available);
    const qty = p ? Math.min(wanted, (p.stock ?? 20) - (used.get(id) ?? 0)) : 0;
    if (qty <= 0) {
      cart.delete(key);
      continue;
    }
    cart.set(key, qty);
    used.set(id, (used.get(id) ?? 0) + qty);
    total += p.price * qty;
    count += qty;
    lines.push(`<li class="flex items-center justify-between gap-2 py-1"><span>${thumbOf({ photo })}${qty} x ${esc(p.name)}${esc(colorOf({ color, model: photo ? photosOf(p).indexOf(photo) + 1 : 0 }))}</span>
      <span class="stepper"><button type="button" class="btn-light" data-remove="${esc(key)}" aria-label="Retirer 1">&minus;</button><button type="button" class="btn-light" data-plus="${esc(key)}" aria-label="Ajouter 1">+</button></span></li>`);
  }
  localStorage.setItem('cart', JSON.stringify([...cart]));
  if (user && !isAdmin) {
    for (const key of Object.keys(SECTIONS)) {
      const amount = sum([...cart], ([entry, qty]) => {
        const p = products.find((x) => x.id === entry.split('|')[0]);
        return p && sectionOf(p) === key ? p.price * qty : 0;
      });
      const discount = Math.min(amount, bonusLeft(key, user.id));
      if (discount) {
        total -= discount;
        lines.push(`<li class="flex justify-between py-1"><span>Bonus (${SECTIONS[key].label})</span><span>-${discount} F</span></li>`);
      }
      const referral = Math.round(amount * nextReferral() / 100);
      if (referral) {
        total -= Math.min(referral, amount - discount);
        lines.push(`<li class="flex justify-between py-1"><span>Parrainage -${nextReferral()} %</span><span>-${Math.min(referral, amount - discount)} F</span></li>`);
      }
    }
  }
  const fee = count ? zoneFee() : 0;
  if (fee) {
    total += fee;
    lines.push(`<li class="flex justify-between py-1"><span>Frais de livraison</span><span>${fee} F</span></li>`);
  }
  $('cart').innerHTML = lines.join('') + `<li class="font-semibold">Total : ${total} F</li>`;
  $('cartBar').textContent = `Voir mon panier (${count}) - ${total} F`;
  $('cartBar').classList.toggle('hidden', !count || !$('admin').classList.contains('hidden'));
}

function zoneFee() {
  return $('mode').value === 'livraison' ? settings.zones?.[$('zone').value]?.fee ?? 0 : 0;
}

function renderModes() {
  const mode = $('mode').value;
  const zones = settings.zones ?? [];
  const zone = $('zone').value;
  $('mode').innerHTML = '<option value="retrait">Je passe récupérer</option>'
    + '<option value="autre">Autre lieu, je l\'écris</option>'
    + (zones.length ? '<option value="livraison">Livraison dans mon quartier</option>' : '')
    + (settings.room_enabled !== false ? '<option value="salle">En salle</option>' : '');
  $('mode').value = mode;
  if (!$('mode').value) $('mode').value = 'retrait';
  $('zone').innerHTML = zones.map((z, i) => `<option value="${i}">${esc(z.name)} - ${z.fee} F - ${esc(z.slot)}</option>`).join('');
  if (zones[zone]) $('zone').value = zone;
  applyMode();
}

function applyMode() {
  const mode = $('mode').value;
  const written = mode === 'autre' || mode === 'livraison';
  $('roomFields').classList.toggle('hidden', mode !== 'salle');
  $('zoneFields').classList.toggle('hidden', mode !== 'livraison');
  $('slotFields').classList.toggle('hidden', mode === 'livraison');
  $('placeBox').classList.toggle('hidden', mode === 'retrait');
  $('addressLabel').classList.toggle('hidden', !written);
  $('address').placeholder = mode === 'autre' ? 'Où veux-tu recevoir ta commande ?' : 'Repère pour te trouver';
  
  $('modeInfo').classList.toggle('hidden', mode !== 'retrait');
  const where = [settings.pickup_place || settings.my_place, settings.pickup_time].filter(Boolean).join(' ');
  $('modeInfo').innerHTML = `${where ? `Retrait : ${esc(where)}` : 'Tu viens récupérer ta commande à l\'horaire choisi.'}
    ${settings.my_gps ? `<a class="map-link" target="_blank" rel="noopener" href="${myMap()}">Voir sur la carte</a>` : ''}`;
  $('room').required = mode === 'salle';
  $('slot').required = mode !== 'livraison';
  $('otherSlot').required = mode !== 'livraison' && $('slot').value === 'other';
  $('otherSlot').classList.toggle('hidden', $('slot').value !== 'other');
  $('otherRoom').required = mode === 'salle' && $('room').value === 'other';
  $('address').required = written && !position;
  $('clientPhone').required = mode !== 'salle';
  renderCart();
}

const plain = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function answer(question) {
  const q = plain(question);
  const onSale = products.filter((p) => p.available && p.stock !== 0);
  const named = onSale.filter((p) => q.includes(plain(p.name)));
  const zones = settings.zones ?? [];
  if (named.length) {
    return named.map((p) => `${p.name} : ${p.price} F${p.colors?.length ? `, couleurs : ${p.colors.join(', ')}` : ''}${p.stock ? `, il en reste ${p.stock}` : ''}.`).join(' ');
  }
  const numbers = [['TMoney', settings.momo], ['Flooz', settings.flooz]].filter(([, n]) => n).map(([l, n]) => `${l} : ${n}`).join(', ');
  const last = myOrders.find((o) => o.status === 'nouvelle');
  const debt = sum(myOrders, owed);
  if (/annul/.test(q)) return 'Ouvre « Mes commandes », touche ta commande puis « Annuler ». C\'est possible tant qu\'elle est en attente et non payée. Il faut un compte.';
  if (/ou est|suivi|ma commande|arrive|retard/.test(q)) {
    if (!user) return 'Avec un compte, tu suis ta commande dans « Mes commandes ». Sinon écris-nous sur WhatsApp.';
    return last ? `Ta commande de ${last.total} F est ${last.on_way ? 'en route' : 'en attente'}, prévue à ${last.recess_slot}.` : 'Tu n\'as aucune commande en attente.';
  }
  if (/dette|je dois|reste a payer/.test(q)) return user ? (debt ? `Il te reste ${debt} F à payer. Ouvre « Mes commandes », puis « À payer ».` : 'Tu ne dois rien.') : 'Connecte-toi pour voir ce que tu dois.';
  if (/tmoney|flooz|mixx|mobile money|numero|envoy/.test(q)) return `${numbers ? `${numbers}. ` : ''}Dans « Mes commandes », touche « Payer par TMoney » ou Flooz et dis si l'argent est déjà envoyé ou pas encore.`;
  if (/pay|argent|monnaie|espece/.test(q)) return 'Tu peux payer en espèces à la livraison, ou par TMoney ou Flooz, avant ou après.';
  if (/demande|chercher|trouver|pour moi|service/.test(q)) return 'Ouvre « Services », puis « Faire une demande » : j\'achète pour toi, je cherche un produit ou je rends un autre service.';
  if (/mot de passe|email|mail|modifier|compte|inscri|connex|prenom/.test(q)) return 'Touche l\'icône personne en haut. Tu peux créer un compte, ou modifier ton email, mot de passe, prénom, salle et numéro. Mot de passe oublié : page de connexion.';
  if (/bonus|fidel|promo|reduction|cadeau/.test(q)) return 'Les promos sont marquées sur les articles. Les bonus offerts par Norel sont déduits tout seuls de ton panier.';
  if (/prix|combien|tarif|coute/.test(q)) return onSale.map((p) => `${p.name} : ${p.price} F`).join(', ') || 'Aucun article pour le moment.';
  if (/dispo|reste|stock|fini|vend|article|couleur/.test(q)) return onSale.length ? `Disponible : ${onSale.map((p) => p.name).join(', ')}.` : 'Tout est épuisé pour le moment.';
  if (/livr|quartier|zone|retrait|recuper|salle/.test(q)) {
    const list = zones.map((z) => `${z.name} (${z.fee} F, ${z.slot})`).join(', ');
    return `Tu peux recevoir en salle, passer récupérer ou écrire un autre lieu.${list ? ` Livraison : ${list}.` : ''}`;
  }
  if (/heure|horaire|quand|recre|ouvert|ferme/.test(q)) return `Les commandes sont ${settings.is_open ? 'ouvertes' : 'fermées'}. Horaires proposés : 14h30 – 14h45 et 16h45 – 17h15, ou écris le tien.`;
  if (/command|panier|acheter/.test(q)) return 'Choisis une rubrique, ajoute au panier, puis touche le panier en bas.';
  if (/^(bonjour|bonsoir|salut|coucou|merci)/.test(q)) return 'Avec plaisir. Que veux-tu savoir ?';
  return null;
}

async function ask(question) {
  const reply = human ? null : answer(question);
  if (reply) {
    botLog.push({ body: question, mine: true }, { body: reply, mine: false });
  } else if (user) {
    await sendChat(question);
    botLog.push({ body: 'Ton message est envoyé à Norel. Sa réponse s\'affichera ici.', mine: false });
  } else {
    botLog.push({ body: question, mine: true }, { body: 'Pour parler à Norel, touche « Écrire sur WhatsApp » ou crée un compte.', mine: false });
  }
  await loadChat();
}

function animate(element, name) {
  element.classList.remove(name);
  void element.offsetWidth;
  element.classList.add(name);
}

async function loadSections() {
  const rows = check(await db.from('sections').select('*').order('position'));
  SECTIONS = Object.fromEntries(rows.map((r) => [r.id, { ...r, label: r.name }]));
  if (!SECTIONS[section]) section = rows[0]?.id;
  renderSections();
}

// La rubrique échange sa place avec sa voisine, puis tout est renuméroté
async function moveSection(id, step) {
  const list = Object.values(SECTIONS);
  const from = list.findIndex((x) => x.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= list.length) return;
  [list[from], list[to]] = [list[to], list[from]];
  for (const [index, x] of list.entries()) {
    const position = (index + 1) * 10;
    if (x.position !== position) check(await db.from('sections').update({ position }).eq('id', x.id));
  }
  await loadSections();
}

$('adminSections').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-move]');
  if (!button) return;
  button.disabled = true;
  try {
    await moveSection(button.dataset.move, Number(button.dataset.step));
  } catch {
    button.disabled = false;
  }
});

function renderSections() {
  const open = Object.values(SECTIONS).filter((x) => x.visible);
  // Le menu du haut montre toutes les rubriques dès l'accueil
  // Chaque rubrique a sa porte : la photo choisie, sinon un dessin
  const icon = (id, label) => {
    if (id === 'services') return 'concierge-bell';
    if (id === 'parrainage') return 'gift';
    if (id === 'vendre' || id.startsWith('partner-')) return 'store';
    return /pain|douceur|g[aâ]teau|choco/i.test(label) ? 'croissant' : 'shopping-bag';
  };
  const door = (id, label, url) => `<span class="door">${url ? `<img src="${esc(url)}" alt="">` : `<i data-lucide="${icon(id, label)}"></i>`}</span>`;
  const button = ([id, label, image]) => `<button type="button" class="${id === tab ? 'btn' : 'btn-light'}" data-tab="${id}">${door(id, label, image)}<span>${esc(label)}</span></button>`;
  $('tabs').innerHTML = [...open.map((x) => [x.id, x.label, x.image_url]),
      ...partners.filter((p) => p.visible && p.own_page).map((p) => [`partner-${p.id}`, p.name, p.image_url])]
    .map(button).join('');
  // Les services et les propositions sont rangés à part des articles
  $('extraTabs').innerHTML = '<h2>Besoin d\'autre chose ?</h2>' + [
    ['services', 'Services'],
    ...(settings.referral_percent && !isAdmin ? [['parrainage', 'Inviter un ami']] : []),
    ...(partnersReady && !isAdmin ? [['vendre', 'Vendre avec nous']] : [])
  ].map(button).join('');
  // Au-delà de six rubriques, l'accueil en montre cinq et un bouton pour le reste
  const count = $('tabs').children.length;
  $('tabs').classList.toggle('many', count > 6);
  if (count > 6) {
    const open = $('tabs').classList.contains('all');
    $('tabs').insertAdjacentHTML('beforeend', `<button type="button" class="more-tabs" data-more aria-expanded="${open}">
      <span class="door"><i data-lucide="layout-grid"></i></span><span data-more-label>${open ? 'Réduire' : `Voir tout (+${count - 5})`}</span></button>`);
  }
  $('adminSections').innerHTML = Object.values(SECTIONS).map((x, index, all) => `<article class="card space-y-2">
    ${x.image_url ? `<img src="${esc(x.image_url)}" alt="" class="cover">` : ''}
    <p class="font-semibold">${esc(x.label)} ${x.visible ? '' : '(masquée)'}</p>
    <div class="grid grid-cols-2 gap-2">
      <button type="button" class="btn-light" data-move="${x.id}" data-step="-1" ${index ? '' : 'disabled'}>&#8593; Monter</button>
      <button type="button" class="btn-light" data-move="${x.id}" data-step="1" ${index < all.length - 1 ? '' : 'disabled'}>&#8595; Descendre</button>
    </div>
    <button type="button" class="btn w-full" data-edit-section="${x.id}">Modifier</button>
    <button type="button" class="btn-light w-full" data-drop-section="${x.id}">Supprimer</button>
  </article>`).join('');
  lucide.createIcons();
}

function resetSectionForm() {
  $('sectionForm').reset();
  $('sId').value = '';
  $('sectionFormTitle').textContent = 'Nouvelle rubrique';
}

const PANES = ['catalog', 'services', 'favoris', 'referCard', 'sellCard'];

$('tabs').addEventListener('click', (event) => {
  const more = event.target.closest('[data-more]');
  if (!more) return;
  const open = $('tabs').classList.toggle('all');
  more.setAttribute('aria-expanded', open);
  more.querySelector('[data-more-label]').textContent = open ? 'Réduire' : `Voir tout (+${$('tabs').children.length - 6})`;
});

// Des flèches montrent qu'il reste des rubriques d'un côté ou de l'autre
const tabsWrap = document.createElement('div');
tabsWrap.className = 'tabs-bar';
const tabsBar = $('tabs');
tabsBar.replaceWith(tabsWrap);

const [tabsPrev, tabsNext] = [-1, 1].map((direction) => {
  const arrow = document.createElement('button');
  arrow.type = 'button';
  arrow.className = 'tabs-arrow';
  arrow.hidden = true;
  arrow.textContent = direction < 0 ? '\u2039' : '\u203a';
  arrow.setAttribute('aria-label', direction < 0 ? 'Rubriques précédentes' : 'Rubriques suivantes');
  arrow.addEventListener('click', () => $('tabs').scrollBy({ left: direction * $('tabs').clientWidth * 0.7, behavior: 'smooth' }));
  return arrow;
});
tabsWrap.append(tabsPrev, tabsBar, tabsNext);
const extraTabs = document.createElement('nav');
extraTabs.id = 'extraTabs';
extraTabs.className = 'extra-tabs';
extraTabs.setAttribute('aria-label', 'Services et propositions');
tabsWrap.after(extraTabs);

function updateArrows() {
  const bar = $('tabs');
  tabsPrev.hidden = bar.scrollLeft <= 4;
  tabsNext.hidden = bar.scrollLeft >= bar.scrollWidth - bar.clientWidth - 4;
}

$('tabs').addEventListener('scroll', updateArrows, { passive: true });
window.addEventListener('resize', updateArrows);

// La rubrique choisie reste visible dans la ligne qui glisse
function centerTab() {
  const bar = $('tabs');
  const current = bar.querySelector('[data-tab].btn');
  if (current) bar.scrollLeft = current.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2;
  setTimeout(updateArrows);
}

function showTab(name) {
  tab = name;
  kind = '';
  const pane = SECTIONS[name] || name.startsWith('partner-') ? 'catalog'
    : { parrainage: 'referCard', vendre: 'sellCard' }[name] ?? name;
  animate($(pane), 'enter');
  $('shop').classList.add('browsing');
  $('shop').classList.toggle('extra-page', ['services', 'parrainage', 'vendre'].includes(name));
  $('favBtn').classList.toggle('on', name === 'favoris');
  $('homeBtn').classList.remove('on');
  renderPartnerHead();
  $('search').value = '';
  renderProducts();
  for (const id of PANES) $(id).classList.toggle('hidden', id !== pane);
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.className = b.dataset.tab === name ? 'btn' : 'btn-light';
  });
  centerTab();
  window.scrollTo?.({ top: 0 });
}

function goHome() {
  tab = '';
  $('shop').classList.remove('browsing', 'extra-page');
  $('favBtn').classList.remove('on');
  $('homeBtn').classList.add('on');
  for (const id of PANES) $(id).classList.add('hidden');
  renderPartnerHead();
  document.querySelectorAll('[data-tab]').forEach((b) => { b.className = 'btn-light'; });
  window.scrollTo?.({ top: 0 });
}

async function loadChat() {
  chats = user ? check(await db.from('chat_messages').select('*').order('created_at')) : [];
  const bubble = (m) => `<p class="bubble ${m.from_admin === isAdmin ? 'mine' : ''}">${m.request_id ? '<small>Sur une demande</small> ' : ''}${esc(m.body)}</p>`;
  if (!isAdmin) {
    const local = botLog.map((m) => `<p class="bubble ${m.mine ? 'mine' : ''}">${esc(m.body)}</p>`);
    $('chatLog').innerHTML = '<p class="bubble">Bonjour, pose ta question ou touche un bouton.</p>'
      + chats.map(bubble).join('') + local.join('');
    $('chatLog').scrollTop = $('chatLog').scrollHeight;
    renderNotifications();
    return;
  }
  $('adminChats').innerHTML = [...new Set(chats.map((m) => m.user_id))].map((id) => {
    const account = accounts.find((a) => a.user_id === id);
    return `<article class="card space-y-2" data-card="messages-${id}">
      <p class="font-semibold">${esc(account?.first_name || 'Client')} - ${esc(account?.room || account?.address || '')}</p>
      <div class="chat-log">${chats.filter((m) => m.user_id === id).map(bubble).join('')}</div>
      <form class="flex gap-2" data-reply="${id}">
        <input class="field" maxlength="300" aria-label="Réponse" required>
        <button class="btn">Répondre</button>
      </form>
    </article>`;
  }).join('') || '<p>Aucune discussion.</p>';
  renderNotifications();
}

async function sendChat(body, userId = user.id) {
  check(await db.from('chat_messages').insert({ user_id: userId, from_admin: isAdmin, body }));
  await loadChat();
}

function selectedRoom() {
  return $('room').value === 'other' ? $('otherRoom').value.trim() : $('room').value;
}

function fillRooms() {
  const chosen = selectedRoom();
  $('room').innerHTML = '<option value="">Salle</option>'
    + rooms.map((r) => `<option>${esc(r)}</option>`).join('')
    + '<option value="other">Autre salle</option>';
  if (chosen) setRoom(chosen);
}

function setRoom(room) {
  const known = rooms.includes(room);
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
  allMessages = messages;
  renderNotifications();
  const visible = messages.filter((m) => m.section === tab && !m.user_id);
  $('news').innerHTML = visible.filter((m) => !dismissed.has(String(m.id)))
    .map((m) => notice(m, TONES[m.tone].title, `<button type="button" class="notice-delete" data-dismiss="${m.id}" aria-label="Fermer"><i data-lucide="x"></i></button>`)).join('');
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
  myOrders = mine;
  await loadBonuses();
  renderLoyalty();
  renderNotifications();
  renderCart();
  $('ordersBtn').classList.toggle('hidden', !mine.length);
  renderHistory();
}

const shortDate = (value) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
const itemsText = (order) => order.items.filter((i) => i.pid).map((i) => `${i.qty} x ${i.name}`).join(', ');

function renderNotifications() {
  $('bellBtn').classList.toggle('hidden', !user);
  if (!user) return;
  if (isAdmin) return renderAdminNotices();
  notices = [];
  for (const o of myOrders) {
    const open = { go: 'mine', target: String(o.id) };
    if (o.status === 'nouvelle' && (o.on_way || o.note)) {
      notices.push({ ...open, id: `track-${o.id}-${o.on_way}-${o.note}`, tone: 'good', title: o.on_way ? "J'arrive avec ta commande" : 'Message sur ta commande', body: o.note || itemsText(o) });
    }
    if (o.claim_refused_at && !o.claim_method && o.amount_paid < o.total) {
      notices.push({ ...open, id: `refused-${o.id}-${o.claim_refused_at}`, tone: 'bad', title: 'Paiement non reçu', body: `Norel n'a pas reçu tes ${o.total - o.amount_paid} F. Vérifie puis signale de nouveau.` });
    }
    if (owed(o) > 0) {
      notices.push({ ...open, id: `debt-${o.id}-${owed(o)}`, tone: 'bad', title: `Il te reste ${owed(o)} F à payer`, body: `${itemsText(o)} (commande du ${shortDate(o.created_at)})` });
    }
  }
  for (const m of allMessages.filter((x) => x.user_id === user.id && dueSections.includes(x.section))) {
    notices.push({ id: `msg-${m.id}`, go: 'mine', target: String(myOrders.find((o) => owed(o) > 0)?.id), tone: 'bad', title: 'Rappel de Norel', body: m.body });
  }
  const reply = chats.at(-1);
  if (reply?.from_admin) {
    notices.push({ id: `chat-${reply.id}`, go: reply.request_id ? 'services' : 'chat', target: String(reply.request_id), tone: 'info', title: 'Norel t\'a répondu', body: reply.body });
  }
  notices.push(...dueNotices());
  for (const r of requests.filter((x) => x.reply || x.status !== 'nouvelle')) {
    notices.push({ id: `answer-${r.id}-${r.status}-${r.reply}`, go: 'services', target: String(r.id), tone: 'info', title: `Ta demande est ${r.status === 'nouvelle' ? 'lue' : r.status}`, body: r.reply || r.body });
  }
  if (nextReferral()) {
    notices.push({ id: `referral-${user.id}-${myFriends.filter((f) => f.rewarded).length}`, go: '', tone: 'good', title: 'Parrainage réussi', body: `Tu as ${nextReferral()} % sur ton prochain achat.` });
  }
  for (const b of bonuses.filter((x) => x.user_id === user.id && x.remaining > 0)) {
    notices.push({ id: `bonus-${b.id}`, go: '', tone: 'good', title: 'Tu as un bonus', body: `${b.remaining} F offerts sur ta prochaine commande.` });
  }
  notices.push(...backInStock());
  showNotices();
}

function showNotices() {
  const unread = notices.filter((n) => !seen.has(n.id)).length;
  $('bellCount').textContent = unread;
  $('bellCount').classList.toggle('hidden', !unread);
  $('bellBtn').classList.toggle('ringing', unread > 0);
  const old = notices.length - unread;
  const items = notices.filter((n) => showRead || !seen.has(n.id))
    .sort((x, y) => seen.has(x.id) - seen.has(y.id)).map((n) => {
    const read = seen.has(n.id);
    return `<div class="notice notice-${n.tone} ${read ? 'read' : 'unread'}">
      <button type="button" class="notice-open" ${n.go ? `data-open="${esc(n.id)}"` : `data-read="${esc(n.id)}"`}>
        <span class="notice-title block">${esc(n.title)}</span><span class="notice-body block">${esc(n.body)}</span></button>
      ${read ? '<span class="text-xs">Lu</span>' : `<button type="button" class="btn-light text-xs" data-read="${esc(n.id)}">Marquer lu</button>`}
    </div>`;
  }).join('');
  $('bellList').innerHTML = (items
    ? `${unread ? '<button type="button" class="btn-light w-full" data-readall>Tout marquer comme lu</button>' : ''}${items}`
    : '<p>Rien de nouveau.</p>')
    + (old ? `<button type="button" class="btn-light w-full" data-showread>${showRead ? 'Cacher les lues' : `Voir les lues (${old})`}</button>` : '');
}

function tracking(order) {
  if (order.status === 'annulée') return '';
  const step = order.status === 'livrée' ? 3 : order.on_way ? 2 : 1;
  return `<ol class="track">${['Reçue', 'En route', 'Livrée'].map((label, i) => `<li class="${i < step ? 'done' : ''}">${label}</li>`).join('')}</ol>
    ${order.note && order.status === 'nouvelle' ? `<p class="bubble">${esc(order.note)}</p>` : ''}`;
}

const momoBlock = () => [['TMoney', settings.momo], ['Flooz', settings.flooz]]
  .filter(([, number]) => number)
  .map(([label, number]) => `<p class="balance">${label}<button type="button" class="btn-light" data-copy="${esc(number)}">${esc(number)} - copier</button></p>`)
  .join('');

async function loadSettings() {
  settings = check(await db.from('shop_settings').select('*').single());
  shopNumber = settings.whatsapp || WHATSAPP_NUMBER;
  rooms = settings.rooms?.length ? settings.rooms : ROOMS;
  fillRooms();
  fillShopForm();
  $('chatWa').href = `https://wa.me/${shopNumber}`;
  for (const [id, key] of [['tagline', 'tagline'], ['heroTitle', 'hero_title'], ['heroAccent', 'hero_accent'], ['heroText', 'hero_text']]) {
    if (settings[key] != null) $(id).textContent = settings[key];
    $(id + 'Input').value = $(id).textContent;
  }
  $('roomEnabled').checked = settings.room_enabled !== false;
  if (settings.logo_url) $('logoPreview').innerHTML = `<img src="${esc(settings.logo_url)}" alt="Logo actuel">`;
  if (settings.logo_url) $('logo').innerHTML = `<img src="${esc(settings.logo_url)}" alt="Logo">`;
  $('status').textContent = settings.is_open ? 'Commandes ouvertes' : 'Commandes fermées';
  $('status').classList.toggle('closed', !settings.is_open);
  $('orderBtn').disabled = !settings.is_open;
  $('openBtn').textContent = settings.is_open ? 'Fermer les commandes' : 'Ouvrir les commandes';
  $('debtLimit').value = settings.debt_limit ?? '';
  $('pickupPlace').value = settings.pickup_place ?? '';
  $('pickupTime').value = settings.pickup_time ?? '';
  $('zonesInput').value = (settings.zones ?? []).map((z) => `${z.name} ; ${z.fee} ; ${z.slot}`).join('\n');
  $('cutoffNoon').value = settings.cutoff_noon?.slice(0, 5) ?? '';
  $('cutoffEvening').value = settings.cutoff_evening?.slice(0, 5) ?? '';
  $('momoInput').value = settings.momo ?? '';
  $('floozInput').value = settings.flooz ?? '';
  $('doneMomo').innerHTML = momoBlock();
  $('closedMessage').value = settings.closed_message ?? '';
  $('referralPercent').value = settings.referral_percent ?? '';
  $('referralMin').value = settings.referral_min ?? 500;
  $('closedNote').textContent = settings.closed_message ?? '';
  $('closedNote').classList.toggle('hidden', settings.is_open || !settings.closed_message);
  renderModes();
}

async function loadAdmin() {
  orders = check(await db.from('orders').select('*').order('created_at', { ascending: false }));
  accounts = check(await db.rpc('admin_accounts'));
  costs = new Map(check(await db.from('product_costs').select('*')).map((c) => [c.product_id, c.cost]));
  await loadBonuses();
  renderAdmin();
  await loadMessages();
  await loadChat();
}

function loyaltySummary(userId) {
  const { names, total, recent } = purchases(orders.filter((o) => o.user_id === userId), section, userId);
  const goal = goalOf(section);
  const gift = bonusLeft(section, userId);
  return `<div class="recap">
    <p class="font-semibold">Achats livrés : ${total}</p>
    <ul>${[...names].map(([name, qty]) => `<li>${qty} x ${esc(name)}</li>`).join('')}</ul>
    <p>Depuis le dernier bonus : ${recent}${goal ? ` sur ${goal}` : ''}</p>
    ${goal && recent >= goal ? '<p class="pill pill-livrée">Objectif atteint</p>' : ''}
    ${gift ? `<p class="pill pill-nouvelle">Bonus en attente : ${gift} F</p>` : ''}
  </div>
  <button type="button" class="btn w-full" data-gift="${userId}">Offrir un bonus</button>`;
}

function orderCard(o) {
  const rest = o.total - o.amount_paid;
  const pending = o.status === 'nouvelle';
  const delivered = o.status === 'livrée';
  const place = /^(Retrait|Autre lieu|Livraison) :/.test(o.room) ? placeText(o.room) : `Salle : ${placeText(o.room)}`;
  const button = (attribute, label, style = 'btn-light') => `<button type="button" class="${style}" ${attribute}>${label}</button>`;
  const main = pending
    ? button(`data-order="${o.id}" data-state="livrée"`, 'Marquer livrée', 'btn big')
      + button(`data-way="${o.id}"`, o.on_way ? 'Client prévenu' : "J'arrive")
    : delivered && rest > 0
      ? button(`data-full="${o.id}"`, `Argent reçu (${rest} F)`, 'btn big') + button(`data-pay="${o.id}"`, 'Payé en partie')
      : delivered ? button(`data-erase="${o.id}"`, 'Supprimer (livrée et payée)', 'btn-light trash') : '';
  const claim = o.claim_method && rest > 0 ? `<div class="claim">
    <p>${o.claim_sent === false ? 'Compte payer' : 'Dit avoir envoyé'} par <strong>${METHODS[o.claim_method]}</strong>${o.claim_ref ? ` (réf. ${esc(o.claim_ref)})` : ''}. ${o.claim_sent === false ? 'Pas encore envoyé.' : 'Vérifie ton téléphone.'}</p>
    <div class="actions">${button(`data-full="${o.id}"`, 'Argent reçu', 'btn')}${button(`data-noclaim="${o.id}"`, 'Rien reçu')}</div></div>` : '';
  const methods = [...new Set((o.payments ?? []).map((p) => METHODS[p.method]))].join(', ');
  const other = (pending
    ? button(`data-note="${o.id}"`, 'Écrire au client') + button(`data-order="${o.id}" data-state="annulée"`, 'Annuler')
    : button(`data-order="${o.id}" data-state="nouvelle"`, 'Remettre à livrer'))
    + (pending && rest > 0 ? button(`data-full="${o.id}"`, 'Argent reçu') : '')
    + (o.amount_paid ? button(`data-unpay="${o.id}"`, 'Effacer le paiement') : '')
    + button(`data-receipt="${o.id}"`, 'Reçu')
    + button(`data-erase="${o.id}"`, 'Supprimer');
  return `<article class="card ticket ticket-${o.status}" data-card="orders-${o.id}">
    <header>
      <span class="avatar">${esc(o.customer_name.charAt(0).toUpperCase())}</span>
      <div class="min-w-0 flex-1">
        <p class="text-lg font-semibold">${esc(o.customer_name)}</p>
        <p class="text-xs">${shortDate(o.created_at)} à ${timeText(o.created_at)}${o.user_id ? '' : ' - sans compte'}</p>
      </div>
      <span class="pill pill-${o.status}">${STATUS_LABELS[o.status]}</span>
    </header>
    <p class="where"><strong>${esc(place)}</strong><span>${esc(o.recess_slot)}</span>${o.phone ? `<span>${esc(phoneText(o.phone))}</span>` : ''}</p>
    ${positionLine(o)}
    <ul class="lines">${o.items.map((i) => `<li>${thumbOf(i)}<span>${i.qty} x ${esc(i.name)}${esc(colorOf(i))}</span><strong>${i.qty * i.price} F</strong></li>`).join('')}</ul>
    <p class="total"><span>Total</span><strong>${o.total} F</strong></p>
    ${delivered || o.amount_paid ? `<p class="pill ${rest > 0 ? 'pill-due' : 'pill-livrée'}">${rest > 0 ? `Reste ${rest} F` : 'Payée'}${methods ? ` - ${methods}` : ''}</p>` : ''}
    ${claim}
    ${o.note && pending ? `<p class="bubble">${esc(o.note)}</p>` : ''}
    ${pending && rest > 0 && o.pay_choice && !o.claim_method ? `<p class="pill pill-nouvelle">Paiera ${PAY_CHOICES[o.pay_choice]}</p>` : ''}
    ${promiseText(o)}
    ${deliveryTools(o, `Bonjour ${o.customer_name}, c'est Norel, au sujet de ta commande de ${o.total} F.`)}
    ${main ? `<div class="actions">${main}</div>` : ''}
    <details class="more"><summary>Autres actions</summary><div class="actions small">${other}</div></details>
  </article>`;
}

let prepBy = 'slot';

function renderPrep() {
  const pending = orders.filter((o) => o.status === 'nouvelle');
  const groupOf = (o) => (prepBy === 'place' ? placeText(o.room) : o.recess_slot);
  const slots = [...new Set(pending.map(groupOf))].sort();
  $('prepList').innerHTML = slots.map((slot) => {
    const list = pending.filter((o) => groupOf(o) === slot);
    const totals = new Map();
    for (const item of list.flatMap((o) => o.items).filter((i) => i.pid)) {
      const label = `${item.name}${colorOf(item)}`;
      const photo = item.photo || products.find((p) => p.id === item.pid)?.image_url;
      totals.set(label, { photo, qty: (totals.get(label)?.qty ?? 0) + item.qty });
    }
    const tiles = [...totals].map(([name, { photo, qty }]) => `<figure class="tile">
      ${photo ? `<img src="${esc(photo)}" alt="">` : `<span class="no-photo">${esc(name.charAt(0))}</span>`}
      <strong>${qty}</strong><figcaption>${esc(name)}</figcaption></figure>`).join('');
    const drops = personDrops(list);
    return `<article class="card space-y-3">
      <header class="slot"><h3 class="font-display text-xl">${esc(slot)}</h3><span class="pill pill-nouvelle">${list.length} commande(s)</span></header>
      <div class="tiles">${tiles}</div>
      <ul class="drops">${drops}</ul>
    </article>`;
  }).join('') || '<p class="card">Rien à préparer.</p>';
  $('prepList').insertAdjacentHTML('afterbegin', `<div class="filters">
    ${[['slot', 'Par horaire'], ['place', 'Liste de livraison par lieu']].map(([key, label]) => `<button type="button" data-prep="${key}" aria-pressed="${key === prepBy}">${label}</button>`).join('')}</div>`);
  const unpaid = orders.filter((o) => owed(o) > 0);
  if (unpaid.length) {
    $('prepList').insertAdjacentHTML('beforeend', `<article class="card due-box space-y-3"><h3 class="font-display text-xl">Livrées, pas encore payées (${unpaid.length})</h3>
      <ul class="space-y-3">${unpaid.map((o) => `<li class="due-row">
        <p class="due-head"><strong>${esc(o.customer_name)}</strong><strong>${o.total - o.amount_paid} F</strong></p>
        <p class="text-sm">${esc(itemsText(o))} - ${shortDate(o.created_at)}</p>
        ${promiseText(o)}
        <button type="button" class="btn big w-full" data-full="${o.id}">Encaisser</button>
        ${contactLinks(o.phone, `Bonjour ${o.customer_name}, il te reste ${o.total - o.amount_paid} F à régler. Merci.`)}</li>`).join('')}</ul></article>`);
  }
}

function profit(list) {
  let total = 0;
  for (const item of list.filter((o) => o.status === 'livrée').flatMap((o) => o.items)) {
    if (costs.has(item.pid)) total += item.qty * (item.price - costs.get(item.pid));
  }
  return total;
}

function suggestPrices() {
  const unit = (Number($('lotCost').value) + Number($('lotExtra').value)) / Number($('lotQty').value);
  const market = Number($('marketPrice').value);
    const options = [['Prix d\'appel', 1.3], ['Prix conseillé', 1.5], ['Prix élevé', 1.8]].map(([label, factor]) => {
    const price = priceFor(unit, factor);
    const note = !market ? '' : price > market ? 'au-dessus des autres' : price < market ? 'moins cher que les autres' : 'comme les autres';
    return `<article class="card"><p class="font-semibold">${label} : ${price} F</p>
      <p class="text-sm">Tu gagnes ${Math.round(price - unit)} F par article ${note ? `- ${note}` : ''}</p></article>`;
  });
  const kindName = plain($('priceKind').value.trim());
  const similar = new Set(products.filter((p) => kindName && plain(p.kind ?? '') === kindName).map((p) => p.id));
  const sold = orders.filter((o) => o.status === 'livrée').flatMap((o) => o.items).filter((i) => similar.has(i.pid));
  const count = sum(sold, (i) => i.qty);
  const history = count
    ? `Tes ventes de ce type : ${count} articles, à ${Math.round(sum(sold, (i) => i.qty * i.price) / count)} F en moyenne.`
    : 'Pas encore de ventes de ce type pour comparer.';
  const warning = market && market <= unit ? '<p class="notice notice-bad">Les autres vendent moins cher que ton coût : évite d\'en racheter à ce prix.</p>' : '';
  $('priceResult').innerHTML = `<p class="card">Chaque article te coûte ${Math.round(unit)} F.</p>${warning}${options.join('')}<p class="card text-sm">${history}</p>`;
}

const stat = (value, label) => `<div class="card stat"><strong>${value}</strong><span>${label}</span></div>`;

function renderAdmin() {
  const fresh = orders.filter((o) => o.status === 'nouvelle').length;
  const active = orders.filter((o) => o.status !== 'annulée');
  $('adminBtn').textContent = fresh ? `Espace Norel (${fresh})` : 'Espace Norel';
  $('globalSummary').textContent = `Les deux parties : ${sum(active, (o) => o.amount_paid)} F encaissés, ${sum(active, owed)} F à récupérer.`;
  const claims = orders.filter((o) => o.claim_method && o.amount_paid < o.total).length;
  $('claimCount').textContent = claims ? ` (${claims})` : '';

  const mine = orders.filter((o) => o.section === section);
  $('viewHelp').textContent = HELP[document.querySelector('[data-view][aria-pressed="true"]').dataset.view];
  const paidList = mine.filter((o) => o.status !== 'annulée');
  $('summary').innerHTML = stat(mine.filter((o) => o.status === 'nouvelle').length, 'à livrer')
    + stat(`${sum(paidList, (o) => o.amount_paid)} F`, 'encaissés')
    + stat(`${sum(paidList, owed)} F`, 'à récupérer');
  $('sectionTabs').innerHTML = Object.values(SECTIONS).map((x) => {
    const count = orders.filter((o) => o.section === x.id && o.status === 'nouvelle').length;
    return `<button type="button" data-section="${x.id}" aria-pressed="${x.id === section}">${esc(x.label)}${count ? ` (${count})` : ''}</button>`;
  }).join('');

  const shown = mine.filter((o) => filter === 'all'
    || (filter === 'gps' ? o.status === 'nouvelle' && orderMap(o)
      : filter === 'unpaid' ? owed(o) > 0 : filter === 'claim' ? o.claim_method && o.amount_paid < o.total : o.status === filter));
  const located = mine.filter((o) => o.status === 'nouvelle' && orderMap(o)).length;
  $('gpsCount').textContent = located ? ` (${located})` : '';
  $('oldOrders').classList.toggle('hidden', !orders.some((o) => o.status === 'livrée' && o.amount_paid >= o.total));
  $('adminOrders').innerHTML = shown.slice(0, 100).map(orderCard).join('') || '<p>Aucune commande ici.</p>';

  renderPrep();
  renderPeople();
  renderToday();
  renderNotifications();
  const sold = new Map();
  for (const item of paidList.flatMap((o) => o.items).filter((i) => i.pid)) {
    sold.set(item.name, (sold.get(item.name) ?? 0) + item.qty);
  }
  $('salesList').innerHTML = [...sold].sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([name, qty], i) => `<li class="flex justify-between"><span>${i + 1}. ${esc(name)}</span><strong>${qty} vendus</strong></li>`).join('') || '<li>Aucune vente.</li>';
  $('salesList').insertAdjacentHTML('beforeend', `<li class="flex justify-between border-t pt-2"><span>Bénéfice estimé (articles avec prix d'achat)</span><strong>${profit(mine)} F</strong></li>`);

  $('adminProducts').innerHTML = products.filter((p) => p.category === section).map((p) => `
    <article class="card space-y-2">
      <div class="flex justify-between gap-2">
        <p class="font-semibold">${esc(p.name)} - ${p.price} F</p>
        <span class="pill ${p.available && p.stock !== 0 ? 'pill-livrée' : 'pill-due'}">${!p.available ? 'Masqué' : p.stock === 0 ? 'Épuisé' : p.stock === null ? 'En vente' : `Stock ${p.stock}`}</span>
      </div>
      ${waitingText(p)}
      <button class="btn w-full" data-edit="${p.id}">Modifier</button>
      <details class="more"><summary>Autres actions</summary><div class="actions small">
        <button class="btn-light" data-toggle="${p.id}">${p.available ? 'Masquer' : 'Afficher'}</button>
        <button class="btn-light" data-delete="${p.id}">Supprimer</button>
      </div></details>
    </article>`).join('') || '<p>Aucun produit.</p>';
}

function renderPhotoList() {
  $('photoList').innerHTML = editingPhotos.map((url) => `<figure class="text-center">
      <img src="${esc(url)}" alt="" class="thumb">
      <button type="button" class="btn-light text-xs" data-remove-photo="${esc(url)}">Retirer</button>
    </figure>`).join('');
}

// Les sous-catégories déjà créées se choisissent d'un toucher
function renderKindPicks() {
  document.querySelectorAll('[data-kinds-for]').forEach((box) => {
    const input = $(box.dataset.kindsFor);
    const inSection = input.id === 'pKind' ? products.filter((p) => p.category === $('pCategory').value) : products;
    const kinds = [...new Set(inSection.map((p) => p.kind).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    box.innerHTML = kinds.map((k) => `<button type="button" data-pick="${esc(k)}" aria-pressed="${plain(k) === plain(input.value.trim())}">${esc(k)}</button>`).join('');
  });
}

document.addEventListener('click', (event) => {
  const pick = event.target.closest('[data-pick]');
  if (!pick) return;
  const input = $(pick.closest('[data-kinds-for]').dataset.kindsFor);
  input.value = input.value.trim() === pick.dataset.pick ? '' : pick.dataset.pick;
  renderKindPicks();
});

for (const id of ['pKind', 'priceKind']) $(id).addEventListener('input', renderKindPicks);
$('pCategory').addEventListener('change', renderKindPicks);

function resetProductForm() {
  editingPhotos = [];
  renderPhotoList();
  $('productForm').reset();
  $('productForm').classList.add('hidden');
  $('moreFields').open = false;
  $('pId').value = '';
  $('formTitle').textContent = 'Nouveau produit';
  fillPartnerSelect();
  $('pCategory').innerHTML = Object.values(SECTIONS)
    .map((x) => `<option value="${x.id}">${esc(x.label)}</option>`).join('');
  $('pCategory').value = section;
  renderKindPicks();
}

function showAdmin(visible) {
  // L'espace vendeuse garde les couleurs de la boutique
  partnerTheme(visible ? '' : partners.find((p) => `partner-${p.id}` === tab)?.color);
  $('admin').classList.toggle('hidden', !visible);
  $('shop').classList.toggle('hidden', visible);
  $('chatBtn').classList.toggle('hidden', visible);
  $('favBtn').classList.toggle('hidden', visible);
  $('homeBtn').classList.toggle('hidden', visible);
  $('chat').classList.add('hidden');
  if (visible) $('cartBar').classList.add('hidden');
}

async function refreshSession() {
  user = (await db.auth.getSession()).data.session?.user ?? null;
  isAdmin = user ? check(await db.rpc('is_admin')) === true : false;
  $('adminBtn').classList.toggle('hidden', !isAdmin);
  showWho(isAdmin ? 'Norel' : '');
  if (user && !isAdmin && await needsCode()) {
    location.href = 'connexion.html?code';
    return;
  }
  await renderReferral();
  if (!user || isAdmin) return;
  const saved = check(await db.from('profiles').select('*').eq('id', user.id).maybeSingle());
  const profile = saved ?? user.user_metadata;
  showWho(profile.first_name);
  await applyReferral();
  $('firstName').value = profile.first_name || '';
  $('clientPhone').value = profile.phone || '';
  setRoom(profile.room);
  $('address').value = profile.address || '';
  if (profile.room && settings.room_enabled !== false) $('mode').value = 'salle';
  else if (profile.address) $('mode').value = 'autre';
  applyMode();
  await loadDebt();
}

function watch() {
  db.channel('live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, loadMessages)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages' }, loadChat)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, async ({ eventType, new: order }) => {
      if (isAdmin) {
        if (eventType === 'INSERT') {
          const text = `Nouvelle commande de ${order.customer_name} (${placeText(order.room)}) : ${order.total} F`;
          notify(text);
          if (window.Notification?.permission === 'granted') {
            try {
              new Notification('Norel', { body: text });
            } catch (error) {
              console.warn(error);
            }
          }
        }
        await loadAdmin();
      } else if (user) {
        if (eventType === 'UPDATE' && order.user_id === user.id && order.status === 'nouvelle' && (order.on_way || order.note)) {
          const text = order.note || "J'arrive avec ta commande.";
          notify(text);
          if (window.Notification?.permission === 'granted') {
            try {
              new Notification('Norel', { body: text });
            } catch (error) {
              console.warn(error);
            }
          }
        }
        await loadDebt();
        await loadMessages();
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'shop_settings' }, loadSettings)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sections' }, async () => {
      await loadSections();
      renderProducts();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, async () => {
      await loadProducts();
      renderCart();
      renderNotifications();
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

async function uploadPhoto(file, folder) {
  const path = `${folder}/${crypto.randomUUID()}.jpg`;
  check(await db.storage.from('photos').upload(path, await compress(file), { contentType: 'image/jpeg' }));
  return db.storage.from('photos').getPublicUrl(path).data.publicUrl;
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
      hook: $('pHook').value.trim() || null,
      price: Number($('pPrice').value),
      description: $('pDescription').value.trim() || null,
      available: $('pAvailable').checked,
      stock: $('pStock').value === '' ? null : Number($('pStock').value),
      kind: $('pKind').value.trim() || null,
      choose_photo: $('pChoose').checked,
      ...(partnersReady ? { partner_id: Number($('pPartner').value) || null } : {})
    };
    row.old_price = $('pOldPrice').value === '' ? null : Number($('pOldPrice').value);
    row.colors = $('pColors').value.split(',').map((c) => c.trim()).filter(Boolean);
    const urls = [];
    for (const file of $('pPhoto').files) {
      const path = `products/${crypto.randomUUID()}.jpg`;
      check(await db.storage.from('photos').upload(path, await compress(file), { contentType: 'image/jpeg' }));
      urls.push(db.storage.from('photos').getPublicUrl(path).data.publicUrl);
    }
    const photos = [...editingPhotos, ...urls];
    row.image_url = photos[0] ?? null;
    row.images = photos.slice(1);
    const saved = check(id
      ? await db.from('products').update(row).eq('id', id).select('id').single()
      : await db.from('products').insert(row).select('id').single());
    check($('pCost').value === ''
      ? await db.from('product_costs').delete().eq('product_id', saved.id)
      : await db.from('product_costs').upsert({ product_id: saved.id, cost: Number($('pCost').value) }));
    if (previous) {
      for (const url of photosOf(previous).filter((u) => !photos.includes(u))) await removePhoto(url);
    }
    resetProductForm();
    await loadProducts();
    await loadAdmin();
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
  if (!user && !guestOk) {
    $('guestDialog').showModal();
    return;
  }
  const name = $('firstName').value.trim();
  const mode = $('mode').value;
  const zone = settings.zones?.[$('zone').value];
  const room = mode === 'livraison' ? zone.name : mode === 'salle' ? selectedRoom() : '';
  const slot = mode === 'livraison' ? '' : $('slot').value === 'other' ? $('otherSlot').value.trim() : $('slot').value;
  const phone = $('clientPhone').value.trim();
  $('orderBtn').disabled = true;
  try {
    const payChoice = $('payChoice').value;
    const args = {
      p_name: name,
      p_room: mode === 'salle' && position ? `${room.slice(0, 35)} ${position}` : room,
      p_slot: slot,
      p_mode: mode,
      p_phone: phone || null,
      p_address: [$('address').value.trim(), mode === 'autre' || mode === 'livraison' ? position : ''].filter(Boolean).join(' ') || null,
      p_items: [...cart].map(([key, qty]) => {
        const [id, color, photo] = key.split('|');
        return { id, color, photo, qty };
      })
    };
    let placed = await db.rpc('place_order_with', { p_pay: payChoice, ...args });
    // Tant que complements.sql n'est pas exécuté, la commande passe quand même
    if (placed.error?.code === 'PGRST202') placed = await db.rpc('place_order', args);
    const order = check(placed);
    const text = [
      `*Nouvelle commande* - Norel`,
      '',
      `*Client :* ${name}`,
      `*Réception :* ${placeText(order.place)}`,
      ...(mapUrl(order.place) ? [`*Position :* ${mapUrl(order.place)}`] : []),
      `*Horaire :* ${order.slot}`,
      `*Paiement :* ${PAY_CHOICES[payChoice]}`,
      '',
      ...order.items.map((i) => `- ${i.qty} x ${i.name}${colorOf(i)} : ${i.qty * i.price} F`),
      '',
      `*Total : ${order.total} F*`
    ].join('\n');
    $('waLink').href = `https://wa.me/${shopNumber}?text=${encodeURIComponent(text)}`;
    cart.clear();
    setPosition('');
    renderCart();
    $('cartDialog').close();
    $('donePay').classList.toggle('hidden', !user || payChoice === 'livraison');
    $('doneMomo').classList.toggle('hidden', payChoice === 'livraison');
    $('doneThanks').textContent = `Merci ${name}, ta commande est bien notée. À très vite !`;
    $('doneDialog').showModal();
    celebrate();
    await loadProducts();
    renderCart();
    if (user && !isAdmin) await loadDebt();
    if (user && !isAdmin) {
      check(await db.from('profiles').upsert({
        id: user.id,
        first_name: name,
        ...(mode === 'salle' ? { room } : {}),
        ...(phone ? { phone } : {}),
        ...($('address').value.trim() && mode !== 'salle' && mode !== 'retrait' ? { address: $('address').value.trim() } : {})
      }));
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

  if (data.way) {
    check(await db.from('orders').update({ on_way: true }).eq('id', data.way));
    await loadAdmin();
    notify('Le client voit que tu arrives.');
  }
  if (data.note) {
    const answer = prompt('Message au client', 'Désolée, je ne peux pas passer à l\'heure prévue. ');
    if (answer === null) return;
    check(await db.from('orders').update({ note: answer.trim().slice(0, 300) || null }).eq('id', data.note));
    await loadAdmin();
    notify('Message enregistré.');
  }
  if (data.gift) {
    const answer = prompt(`Montant offert en F (${SECTIONS[section].label})`);
    if (answer === null) return;
    const amount = Number(answer);
    if (!Number.isInteger(amount) || amount < 1) {
      notify('Saisis un montant en F.');
      return;
    }
    check(await db.from('bonuses').insert({ user_id: data.gift, section, amount, remaining: amount }));
    await loadAdmin();
    notify('Bonus offert.');
  }
  if (data.copy) {
    await navigator.clipboard.writeText(data.copy);
    button.textContent = 'Numéro copié';
  }
  if (data.unservice && confirm('Supprimer ce service ?')) {
    check(await db.from('services').delete().eq('id', data.unservice));
    await loadServices();
  }
  if (data.editSection) {
    const x = SECTIONS[data.editSection];
    $('sId').value = x.id;
    $('sName').value = x.name;
    $('sSubtitle').value = x.subtitle ?? '';
    $('sPosition').value = x.position;
    $('sGoal').value = x.goal ?? '';
    $('sVisible').checked = x.visible;
    $('sectionFormTitle').textContent = 'Modifier la rubrique';
    $('sectionForm').scrollIntoView({ behavior: 'smooth' });
  }
  if (data.details) {
    const p = products.find((x) => x.id === data.details);
    $('detailTitle').textContent = p.name;
    $('detailText').textContent = p.description;
    $('detailDialog').showModal();
  }
  if (data.share) await share(data.share);
  if ('kind' in data) {
    kind = data.kind;
    renderProducts();
  }
  if (data.approve) {
    check(await db.from('reviews').update({ approved: true }).eq('id', data.approve));
    await loadReviews();
  }
  if (data.unreview && confirm('Supprimer cet avis ?')) {
    check(await db.from('reviews').delete().eq('id', data.unreview));
    await loadReviews();
  }
  if ('home' in data) {
    goHome();
    await loadMessages();
  }
  if (data.dismiss) {
    dismissed.add(data.dismiss);
    localStorage.setItem('dismissed', JSON.stringify([...dismissed].slice(-100)));
    await loadMessages();
  }
  if ('showread' in data) {
    showRead = !showRead;
    showNotices();
  }
  if (data.tab || data.choose) {
    showTab(data.tab || data.choose);
    await loadMessages();
  }
  if (data.add) {
    const card = button.closest('article');
    const color = card.querySelector('.colors input:checked')?.value ?? '';
    const photo = card.querySelector('.models input:checked')?.value ?? '';
    const key = `${data.add}|${color}|${photo}`;
    cart.set(key, (cart.get(key) || 0) + 1);
    renderCart();
    animate($('cartBar'), 'bump');
    button.textContent = 'Ajouté';
    setTimeout(() => { button.textContent = 'Ajouter'; }, 900);
  }
  if (data.plus) {
    cart.set(data.plus, cart.get(data.plus) + 1);
    renderCart();
  }
  if (data.remove) {
    cart.get(data.remove) > 1 ? cart.set(data.remove, cart.get(data.remove) - 1) : cart.delete(data.remove);
    renderCart();
  }
  if (data.fav) {
    favorites.has(data.fav) ? favorites.delete(data.fav) : favorites.add(data.fav);
    localStorage.setItem('favorites', JSON.stringify([...favorites]));
    renderProducts();
  }
  if (data.zoom) {
    const p = products.find((x) => x.id === data.zoom);
    const photos = photosOf(p);
    $('viewerImg').src = data.start || photos[0];
    $('viewerImg').alt = p.name;
    $('viewerThumbs').innerHTML = photos.length > 1
      ? photos.map((url) => `<button type="button" data-photo="${esc(url)}"><img src="${esc(url)}" alt="" class="thumb"></button>`).join('')
      : '';
    $('viewer').showModal();
  }
  if (data.photo) $('viewerImg').src = data.photo;
  if (data.slide) {
    const slides = button.parentElement.querySelector('.slides');
    const count = slides.children.length;
    const next = (Math.round(slides.scrollLeft / slides.clientWidth) + Number(data.slide) + count) % count;
    slides.scrollTo?.({ left: next * slides.clientWidth, behavior: 'smooth' });
  }
  if (data.removePhoto) {
    editingPhotos = editingPhotos.filter((url) => url !== data.removePhoto);
    renderPhotoList();
  }
  if ('close' in data) button.closest('dialog').close();
  if (data.ask) {
    human = false;
    $('humanBtn').setAttribute('aria-pressed', 'false');
    await ask(data.ask);
  }
  if (button.id === 'humanBtn') {
    human = !human;
    button.setAttribute('aria-pressed', human);
    $('chatInput').placeholder = human ? 'Ton message à Norel' : 'Pose ta question';
    $('chatInput').focus();
  }
  if (data.cancel && confirm('Annuler cette commande ?')) {
    check(await db.rpc('cancel_order', { p_id: data.cancel }));
    await loadDebt();
    notify('Commande annulée.');
  }
  if (data.nudge) {
    const order = myOrders.find((o) => String(o.id) === data.nudge);
    $('ordersDialog').close();
    $('chat').classList.remove('hidden');
    human = true;
    $('humanBtn').setAttribute('aria-pressed', 'true');
    $('chatInput').value = `Bonjour, où en est ma commande de ${order.total} F prévue à ${order.recess_slot} ?`;
    $('chatInput').focus();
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
    $('viewHelp').textContent = HELP[data.view];
      $('viewHelp').classList.toggle('hidden', !HELP[data.view]);
    const global = ['price', 'reviews', 'settings', 'prep', 'services', 'shopfront', 'buy', 'requests', 'cleanup', 'debts', 'partners', 'profiles'].includes(data.view);
    $('sectionTabs').classList.toggle('hidden', global);
    $('summary').classList.toggle('hidden', data.view !== 'orders');
    const main = ['orders', 'prep', 'products', 'debts'].includes(data.view);
    $('moreMenu').classList.add('hidden');
    $('moreBtn').setAttribute('aria-expanded', false);
    $('moreBtn').classList.toggle('current', !main);
    $('viewTitle').textContent = button.textContent.trim();
    window.scrollTo({ top: 0 });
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
    if (data.state === 'livrée') askPayment(data.order);
  }
  if (data.again) {
    for (const item of myOrders.find((o) => String(o.id) === data.again).items) {
      if (products.some((p) => p.id === item.pid && p.available)) cart.set(`${item.pid}|${item.color ?? ''}|${item.photo ?? ''}`, item.qty);
    }
    renderCart();
    $('ordersDialog').close();
    $('cartDialog').showModal();
    notify('Les produits encore disponibles sont dans ton panier.');
  }
  if (data.unpay && confirm('Remettre le montant payé à zéro ?')) {
    check(await db.from('orders').update({ amount_paid: 0, payments: [] }).eq('id', data.unpay));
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
    $('productForm').classList.remove('hidden');
    $('moreFields').open = true;
    $('pId').value = p.id;
    $('pCategory').value = p.category;
    $('pName').value = p.name;
    $('pHook').value = p.hook ?? '';
    $('pPrice').value = p.price;
    $('pDescription').value = p.description || '';
    $('pAvailable').checked = p.available;
    $('pStock').value = p.stock ?? '';
    $('pKind').value = p.kind ?? '';
    renderKindPicks();
    $('pCost').value = costs.get(p.id) ?? '';
    $('pChoose').checked = p.choose_photo !== false;
    $('pOldPrice').value = p.old_price ?? '';
    $('pColors').value = (p.colors ?? []).join(', ');
    $('pPartner').value = p.partner_id ?? '';
    editingPhotos = photosOf(p);
    renderPhotoList();
    $('productForm').scrollIntoView({ behavior: 'smooth' });
  }
  if (data.delete && confirm('Supprimer ce produit ?')) {
    const p = products.find((x) => x.id === data.delete);
    check(await db.from('products').delete().eq('id', p.id));
    for (const url of photosOf(p)) await removePhoto(url);
    await loadProducts();
    renderAdmin();
  }
});

$('newProduct').addEventListener('click', resetProductForm);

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

$('ordersBtn').addEventListener('click', () => $('ordersDialog').showModal());
$('reviewsBtn').addEventListener('click', () => $('reviewsDialog').showModal());
$('bellBtn').addEventListener('click', () => {
  window.Notification?.requestPermission();
  $('bellDialog').showModal();
});
$('moreBtn').addEventListener('click', () => {
  const hidden = $('moreMenu').classList.toggle('hidden');
  $('moreBtn').setAttribute('aria-expanded', !hidden);
});
$('addProduct').addEventListener('click', () => {
  resetProductForm();
  $('productForm').classList.remove('hidden');
  $('pName').focus();
});
$('cartBar').addEventListener('click', () => $('cartDialog').showModal());
$('guestBtn').addEventListener('click', () => {
  guestOk = true;
  $('guestDialog').close();
  $('orderForm').requestSubmit();
});
$('themeBtn').addEventListener('click', toggleTheme);
$('chatBtn').addEventListener('click', () => $('chat').classList.toggle('hidden'));
$('chatClose').addEventListener('click', () => $('chat').classList.add('hidden'));
$('chatForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const question = $('chatInput').value.trim();
  event.target.reset();
  if (question) await ask(question);
  human = false;
  $('humanBtn').setAttribute('aria-pressed', 'false');
});
$('adminChats').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  await sendChat(form.querySelector('input').value.trim(), form.dataset.reply);
});

$('mode').addEventListener('change', applyMode);
$('slot').addEventListener('change', applyMode);
$('zone').addEventListener('change', renderCart);
$('deliveryForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const zones = [];
  for (const line of $('zonesInput').value.split('\n').filter((l) => l.trim())) {
    const [name, fee, slot] = line.split(';').map((part) => part.trim());
    if (!name || !slot || !/^\d+$/.test(fee)) return notify(`Ligne à corriger : ${line}`);
    zones.push({ name, fee: Number(fee), slot });
  }
  check(await db.from('shop_settings').update({
    pickup_place: $('pickupPlace').value.trim() || null,
    pickup_time: $('pickupTime').value.trim() || null,
    zones
  }).eq('id', true));
  await loadSettings();
  notify('Réception enregistrée.');
});

document.addEventListener('scroll', ({ target }) => {
  if (!target.classList?.contains('slides')) return;
  const counter = target.parentElement.querySelector('.counter');
  if (counter) counter.textContent = `${Math.round(target.scrollLeft / target.clientWidth) + 1} / ${target.children.length}`;
}, true);

$('search').addEventListener('input', renderProducts);
$('sort').addEventListener('change', renderProducts);
$('reviewForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  check(await db.from('reviews').insert({
    user_id: user.id,
    author: $('firstName').value.trim() || 'Client',
    rating: Number($('rating').value),
    body: $('reviewBody').value.trim()
  }));
  event.target.reset();
  notify('Merci. Ton avis sera visible après validation.');
});

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installEvent = event;
});
$('installBtn').addEventListener('click', () => openInstall());
navigator.serviceWorker?.register('sw.js');

$('textForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  check(await db.from('shop_settings').update({
    tagline: $('taglineInput').value.trim(),
    hero_title: $('heroTitleInput').value.trim(),
    hero_accent: $('heroAccentInput').value.trim(),
    hero_text: $('heroTextInput').value.trim(),
    room_enabled: $('roomEnabled').checked
  }).eq('id', true));
  await loadSettings();
  notify('Vitrine enregistrée.');
});

$('sectionForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = $('sId').value;
  const previous = SECTIONS[id];
  const row = {
    name: $('sName').value.trim(),
    subtitle: $('sSubtitle').value.trim() || null,
    position: Number($('sPosition').value),
    goal: $('sGoal').value === '' ? null : Number($('sGoal').value),
    visible: $('sVisible').checked
  };
  const file = $('sPhoto').files[0];
  if (file) {
    const path = `sections/${crypto.randomUUID()}.jpg`;
    check(await db.storage.from('photos').upload(path, await compress(file), { contentType: 'image/jpeg' }));
    row.image_url = db.storage.from('photos').getPublicUrl(path).data.publicUrl;
  }
  check(id
    ? await db.from('sections').update(row).eq('id', id)
    : await db.from('sections').insert({ id: `r${Date.now().toString(36)}`, ...row }));
  if (file) await removePhoto(previous?.image_url);
  resetSectionForm();
  await loadSections();
  renderAdmin();
  notify('Rubrique enregistrée.');
});
$('sReset').addEventListener('click', resetSectionForm);

document.addEventListener('change', ({ target }) => {
  if (!target.closest?.('.models')) return;
  const slides = target.closest('article').querySelector('.slides');
  slides.scrollTo?.({ left: Number(target.dataset.index) * slides.clientWidth, behavior: 'smooth' });
});

$('priceForm').addEventListener('submit', (event) => {
  event.preventDefault();
  suggestPrices();
});
$('toolsForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  check(await db.from('shop_settings').update({
    cutoff_noon: $('cutoffNoon').value || null,
    cutoff_evening: $('cutoffEvening').value || null,
    momo: $('momoInput').value.trim() || null,
    flooz: $('floozInput').value.trim() || null
  }).eq('id', true));
  await loadSettings();
  notify('Réglages enregistrés.');
});

$('serviceForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const photo = $('servicePhoto').files[0];
  check(await db.from('services').insert({
    hook: $('serviceHook').value.trim() || null,
    image_url: photo ? await uploadPhoto(photo, 'services') : null,
    title: $('serviceTitle').value.trim(),
    details: $('serviceDetails').value.trim() || null,
    price_label: $('servicePrice').value.trim() || null
  }));
  event.target.reset();
  await loadServices();
  notify('Service publié.');
});

async function start() {
  lucide.createIcons();
  await loadSections();
  await loadProducts();
  renderCart();
  await loadSettings();
  await loadPartners();
  await refreshSession();
  renderLoyalty();
  await loadMessages();
  await loadChat();
  await loadReviews();
  await loadServices();
  openSharedArticle();
  watch();
}