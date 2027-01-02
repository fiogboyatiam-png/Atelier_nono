// Contact, paiement, packs, alertes, parrainage, reçu, bilan et installation
let stockAlerts = [];
let privateSettings = {};
let partners = [];
let partnerTerms = [];
let partnerSales = [];
let partnersReady = false;
let referralList = [];
let myFriends = [];
let pendingFactor = null;
const prepared = new Set();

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

// Contact : sans indicatif (8 chiffres), on ajoute 228. « +229... » ou « 00229... » sont gardés
const waNumber = (phone) => {
  const raw = String(phone ?? '').trim();
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) digits = digits.slice(2);
  else if (!raw.startsWith('+') && digits.length === 8) digits = `228${digits}`;
  return digits.length >= 8 ? digits : '';
};
const phoneText = (phone) => (waNumber(phone) ? `+${waNumber(phone)}` : phone ?? '');
const timeText = (value) => new Date(value).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h');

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
    <label>Je paierai le (facultatif)<input type="date" class="field" min="${today()}" value="${o.promise_date ?? ''}" required></label>
    <button class="btn-light">Noter</button>
  </form>`;
}

function promiseText(o) {
  if (!o.promise_date || o.total <= o.amount_paid) return '';
  return `<p class="promised">Paiement promis le <strong>${dayText(o.promise_date)}</strong></p>`;
}

function promiseNotices() {
  const waiting = orders.filter((o) => o.promise_date && o.status !== 'annulée' && o.amount_paid < o.total);
  return waiting.map((o) => {
    const due = o.promise_date <= today();
    return {
      id: due ? `promise-${o.id}-${today()}` : `promised-${o.id}-${o.promise_date}`,
      go: 'orders', target: String(o.id), tone: due ? 'bad' : 'info',
      title: due ? `${o.customer_name} doit te payer aujourd'hui` : `${o.customer_name} a noté une date de paiement`,
      body: `${o.total - o.amount_paid} F, le ${dayText(o.promise_date)}`
    };
  });
}

// Le jour promis, le client le voit sur l'accueil et dans ses notifications
function dueNotices() {
  const due = myOrders.filter((o) => o.promise_date && o.promise_date <= today() && o.status !== 'annulée' && o.amount_paid < o.total);
  const rest = sum(due, (o) => o.total - o.amount_paid);
  $('dueBanner').classList.toggle('hidden', !due.length);
  $('dueBanner').innerHTML = due.length
    ? `<p>C'est le jour de payer : <strong>${rest} F</strong></p><button type="button" class="btn" data-open="due-${due[0].id}-${today()}">Voir ma commande</button>` : '';
  return due.map((o) => ({
    id: `due-${o.id}-${today()}`, go: 'mine', target: String(o.id), tone: 'bad',
    title: "C'est le jour de payer", body: `${o.total - o.amount_paid} F, tu avais noté le ${dayText(o.promise_date)}`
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

async function receipt(id, note = '') {
  const order = (isAdmin ? orders : myOrders).find((o) => String(o.id) === id);
  await document.fonts.load('84px Yellowtail').catch(() => {});
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  const font = '32px "Plus Jakarta Sans", sans-serif';
  pen.font = font;
  const rows = order.items.map((i) => ({ lines: wrapText(pen, `${i.qty} x ${i.name}${colorOf(i)}`, 520), price: `${i.qty * i.price} F` }));
  canvas.width = 800;
  const extra = note ? wrapText(pen, note, 700) : [];
  canvas.height = 560 + sum(rows, (r) => r.lines.length * 44 + 8) + extra.length * 44;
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
  write('Norel', 400, 95, '84px Yellowtail, cursive', '#f0cd7c', 'center');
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
  extra.forEach((line, index) => write(line, 400, y + 226 + index * 44, font, '#2f2142', 'center'));
  write('Merci pour ta commande.', 400, y + 230 + extra.length * 44, font, '#6d2a86', 'center');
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
  const point = value.replace('GPS ', '');
  $('gpsPreview').classList.toggle('hidden', !value);
  $('gpsPreview').href = value ? `https://www.google.com/maps?q=${point}` : '#';
  $('gpsPreview').textContent = value ? `Voir le point joint (${point})` : '';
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
  const number = isAdmin ? waNumber(order?.phone ?? person?.phone) : shopNumber;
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
    number && toDeliver && (settings.my_place || settings.my_gps) ? link(chat(myPlaceMessage(o.customer_name)), 'Envoyer mon lieu') : '',
    courierLink(o),
    number ? `<a class="btn-light" href="tel:+${number}">Appeler</a>` : '',
    number ? link(chat(hello), 'WhatsApp') : ''
  ].join('');
  return buttons && `<div class="quick">${buttons}</div>`;
}

$('gpsBtn').addEventListener('click', togglePosition);

// Installation sur le téléphone
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;

const INSTALL_STEPS = [
  ['iPhone ou iPad', ['Ouvre ce site dans Safari.', 'Touche le bouton Partager (le carré avec une flèche).', 'Choisis « Sur l\'écran d\'accueil », puis « Ajouter ».']],
  ['Téléphone Android', ['Ouvre ce site dans Chrome.', 'Touche les trois points en haut à droite.', 'Choisis « Installer l\'application » ou « Ajouter à l\'écran d\'accueil ».']],
  ['Ordinateur (PC ou Mac)', ['Ouvre ce site dans Chrome ou Edge.', 'Clique sur la petite icône d\'installation au bout de la barre d\'adresse.', 'Sinon : menu à trois points, puis « Installer ».']]
];

function openInstall() {
  const agent = navigator.userAgent;
  const mine = /iphone|ipad|ipod/i.test(agent) ? 0 : /android/i.test(agent) ? 1 : 2;
  $('installSteps').innerHTML = INSTALL_STEPS.map(([title, steps], i) => `<section class="install-block ${i === mine ? 'mine' : ''}">
    <h3 class="font-semibold">${title}${i === mine ? ' (ton appareil)' : ''}</h3>
    <ol class="install-steps">${steps.map((step) => `<li>${step}</li>`).join('')}</ol></section>`).join('');
  $('installNow').classList.toggle('hidden', !installEvent);
  $('installDialog').showModal();
}

async function invite() {
  const code = user.id.replace(/-/g, '').slice(0, 8);
  const url = new URL(`connexion.html?parrain=${code}`, location.href).href;
  const text = `Viens commander chez Norel : ${url}`;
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
  if (data.receipt) await (isAdmin ? openReceipt(data.receipt) : receipt(data.receipt));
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

// Reçu envoyé dans le WhatsApp du client, avec une note
let receiptOrder = null;

function receiptText() {
  const o = receiptOrder;
  return [
    `Norel - Reçu du ${new Date(o.created_at).toLocaleDateString('fr-FR')}`,
    `Client : ${o.customer_name}`,
    '',
    ...o.items.map((i) => `- ${i.qty} x ${i.name}${colorOf(i)} : ${i.qty * i.price} F`),
    '',
    `Total : ${o.total} F`,
    `Payé : ${o.amount_paid} F`,
    `Reste : ${o.total - o.amount_paid} F`,
    ...($('receiptNote').value.trim() ? ['', $('receiptNote').value.trim()] : []),
    '',
    'Merci pour ta commande.'
  ].join('\n');
}

function updateReceiptLink() {
  const number = waNumber($('receiptPhone').value);
  $('receiptWa').href = `https://wa.me/${number}?text=${encodeURIComponent(receiptText())}`;
}

function openReceipt(id) {
  receiptOrder = orders.find((o) => String(o.id) === id);
  $('receiptPhone').value = phoneText(receiptOrder.phone);
  $('receiptNote').value = '';
  updateReceiptLink();
  $('receiptDialog').showModal();
}

$('receiptPhone').addEventListener('input', updateReceiptLink);
$('receiptNote').addEventListener('input', updateReceiptLink);
$('receiptImage').addEventListener('click', () => receipt(String(receiptOrder.id), $('receiptNote').value.trim()));
$('installNow').addEventListener('click', async () => {
  await installEvent?.prompt();
  installEvent = null;
  $('installDialog').close();
});

$('inviteBtn').addEventListener('click', invite);
$('accountBtn').addEventListener('click', () => {
  $('inviteBtn').classList.toggle('hidden', isAdmin || !settings.referral_percent);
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
    referral_percent: Number($('referralPercent').value) || null,
    referral_min: $('referralMin').value === '' ? 500 : Number($('referralMin').value)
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

// Position dans la fiche : l'heure de réception et un bouton vers la carte
function positionLine(o) {
  const map = orderMap(o);
  if (!map) return '';
  const point = map.split('?q=')[1];
  return `<p class="located"><span>Position reçue${o.gps_at ? ` à ${timeText(o.gps_at)}` : ''}<small>${esc(point)}</small></span>
    <a class="btn" target="_blank" rel="noopener" href="${esc(map)}">Carte</a></p>`;
}

// Mon lieu, donné aux clients
const myMap = () => (settings.my_gps ? `https://www.google.com/maps?q=${settings.my_gps}` : '');
const myPlaceMessage = (name) => [
  `Bonjour ${name}, voici où me trouver : ${settings.my_place ?? ''}`,
  myMap()
].filter(Boolean).join('\n');

// À préparer : une même personne, au même lieu et à la même heure, forme une seule livraison
function personDrops(list) {
  const groups = new Map();
  for (const o of list) {
    const key = [waNumber(o.phone), plain(o.customer_name), placeText(o.room), o.recess_slot].join('|');
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  return [...groups.values()].map((group) => {
    const first = group.find(orderMap) ?? group[0];
    const ids = group.map((o) => o.id).join(',');
    const rest = sum(group, (o) => o.total - o.amount_paid);
    const chips = group.flatMap((o) => o.items.filter((i) => i.pid).map((i, index) => {
      const key = `${o.id}-${index}`;
      return `<button type="button" data-chip="${key}" aria-pressed="${prepared.has(key)}">${i.qty} ${esc(i.name)}${esc(colorOf(i))}</button>`;
    })).join('');
    return `<li class="drop person-drop">
      <div><p class="font-semibold">${esc(first.customer_name)}${group.length > 1 ? ` <span class="pill pill-nouvelle">${group.length} commandes</span>` : ''}</p>
        <p class="text-sm">${esc(prepBy === 'place' ? first.recess_slot : placeText(first.room))}</p>
        <p>${rest > 0 ? `<span class="pill pill-due">À payer : ${rest} F</span>` : '<span class="pill pill-livrée">Payé</span>'}</p>
        <p class="chips">${chips}</p>
        ${positionLine(first)}
        ${deliveryTools(first, `Bonjour ${first.customer_name}, j'arrive avec ta commande.`)}</div>
      ${group.length > 1
    ? `<button type="button" class="btn big" data-deliver="${ids}">Tout livrer</button>`
    : `<button type="button" class="btn big" data-order="${ids}" data-state="livrée">Livrée</button>`}</li>`;
  }).join('');
}

async function deliverAll(ids) {
  check(await db.from('orders').update({ status: 'livrée' }).in('id', ids));
  await loadAdmin();
  const unpaid = orders.filter((o) => ids.includes(String(o.id)) && o.amount_paid < o.total);
  const rest = sum(unpaid, (o) => o.total - o.amount_paid);
  if (rest && confirm(`Livré. As-tu reçu les ${rest} F ?`)) {
    for (const o of unpaid) {
      check(await db.from('orders').update({
        amount_paid: o.total,
        payments: [...(o.payments ?? []), { amount: o.total - o.amount_paid, method: o.claim_method ?? 'especes', at: new Date().toISOString() }],
        claim_method: null,
        claim_ref: null
      }).eq('id', o.id));
    }
    await loadAdmin();
  }
  notify('Livraison notée.');
}

// Parrainage : la réduction qui s'appliquera au prochain achat
const nextReferral = () => myFriends.find((f) => f.rewarded && !f.used_order && f.percent)?.percent ?? 0;

async function renderReferral() {
  const percent = settings.referral_percent;
  myFriends = user && !isAdmin ? await rowsOf(db.from('referrals').select('*').eq('sponsor', user.id)) : [];
  renderSections();
  renderCart();
  if (!percent || isAdmin) return;
  const ready = myFriends.filter((f) => f.rewarded && !f.used_order && f.percent).length;
  $('referCard').innerHTML = `<h3 class="font-display text-xl">Invite un ami, gagne ${percent} %</h3>
    <p>Ton ami achète pour ${settings.referral_min ?? 500} F ou plus en une fois : tu as ${percent} % sur ton prochain achat.</p>
    ${user ? `<button type="button" class="btn big w-full" data-invite>Envoyer mon lien</button>
    <p class="text-sm">${myFriends.length} ami(s) inscrit(s), ${ready} réduction(s) à utiliser.</p>`
    : '<a class="btn block text-center" href="connexion.html?creer">Créer un compte pour inviter</a>'}`;
}

// Revendeurs
async function loadPartners() {
  const { data, error } = await db.from('partners').select('*').order('name');
  partnersReady = !error;
  partners = error ? [] : data ?? [];
  if (isAdmin && partnersReady) {
    partnerTerms = await rowsOf(db.from('partner_terms').select('*'));
    partnerSales = await rowsOf(db.from('partner_sales').select('*'));
  }
  renderSections();
  renderProducts();
  renderPartners();
  fillPartnerSelect();
}

function partnerTag(p) {
  const owner = partners.find((x) => x.id === p.partner_id);
  return owner ? `<p class="partner-tag" style="border-color:${nearColor(owner.color)}">Chez ${esc(owner.name)}</p>` : '';
}

// Dans la partie d'un revendeur, toute la page prend sa couleur
// Les revendeurs choisissent parmi des couleurs qui vont avec celles de la boutique
// [couleur, nom, fond clair, texte foncé, fond sombre, carte sombre, reflet]
const PARTNER_COLORS = [
  ['#6d3fb8', 'Violet', '#f3eefc', '#3b1f6b', '#160f24', '#251b39', '#c9a9f7'],
  ['#c2356a', 'Framboise', '#fdeef3', '#6e1638', '#200c14', '#351623', '#ff9dbd'],
  ['#0f7a76', 'Turquoise', '#e8f7f5', '#06403e', '#081a19', '#112b2b', '#6fd8d1'],
  ['#a85f14', 'Ambre', '#fdf3e6', '#5a3007', '#1e1308', '#332312', '#f6bd72'],
  ['#2f5fb3', 'Bleu', '#ecf2fd', '#15305f', '#0c1424', '#172541', '#9dbcf7'],
  ['#8a3a8f', 'Prune', '#f9eefa', '#4b1a4f', '#1c0d1e', '#301733', '#e3a3e8']
];

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Une ancienne couleur est remplacée par la plus proche de la liste
function nearColor(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? '')) return PARTNER_COLORS[0][0];
  const from = channels(hex);
  const gap = (to) => channels(to).reduce((total, value, i) => total + (value - from[i]) ** 2, 0);
  return PARTNER_COLORS.map(([value]) => value).sort((a, b) => gap(a) - gap(b))[0];
}

function renderSwatches() {
  document.querySelectorAll('.swatches').forEach((box) => {
    const input = $(box.dataset.for);
    input.value = nearColor(input.value);
    box.innerHTML = PARTNER_COLORS.map(([value, label]) => `<button type="button" data-swatch="${value}" style="background:${value}" aria-label="${label}" aria-pressed="${value === input.value}"></button>`).join('');
  });
}

for (const id of ['vColor', 'sColor']) {
  const input = $(id);
  input.type = 'text';
  input.classList.add('hidden');
  input.defaultValue = PARTNER_COLORS[0][0];
  input.insertAdjacentHTML('afterend', `<span class="swatches" data-for="${id}"></span>`);
}
renderSwatches();

document.addEventListener('click', (event) => {
  const swatch = event.target.closest('[data-swatch]');
  if (!swatch) return;
  event.preventDefault();
  $(swatch.parentElement.dataset.for).value = swatch.dataset.swatch;
  renderSwatches();
});
document.addEventListener('reset', () => setTimeout(renderSwatches));

function partnerTheme(color) {
  document.body.classList.toggle('partner-theme', !!color);
  if (!color) return;
  color = nearColor(color);
  const tones = PARTNER_COLORS.find(([value]) => value === color);
  ['--partner', '--tint', '--deep', '--night', '--night-card', '--glow'].forEach((name, i) => {
    document.body.style.setProperty(name, tones[i ? i + 1 : 0]);
  });
}

function renderPartnerHead() {
  const owner = partners.find((x) => `partner-${x.id}` === tab);
  partnerTheme(owner && (owner.color ?? '#8b5cc7'));
  $('partnerHead').classList.toggle('hidden', !owner);
  if (!owner) return;
  $('partnerHead').innerHTML = `${owner.image_url ? `<img src="${esc(owner.image_url)}" alt="">` : ''}
    <div><h2 class="font-display text-2xl">${esc(owner.name)}</h2><p>${esc(owner.slogan ?? '')}</p></div>`;
}

function fillPartnerSelect() {
  const chosen = $('pPartner').value;
  $('partnerField').classList.toggle('hidden', !partners.length);
  $('pPartner').innerHTML = '<option value="">Non, il est à moi</option>'
    + partners.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  $('pPartner').value = chosen;
}

function partnerMoney(id) {
  const sold = partnerSales.filter((x) => x.partner_id === id && x.delivered);
  const open = sold.filter((x) => !x.settled);
  return {
    total: sum(sold, (x) => x.amount),
    mine: sum(sold, (x) => x.share),
    due: sum(open, (x) => x.amount - x.share),
    open
  };
}

function renderPartners() {
  if (!isAdmin) return;
  $('partnerList').innerHTML = partners.map((p) => {
    const terms = partnerTerms.find((t) => t.partner_id === p.id) ?? {};
    const money = partnerMoney(p.id);
    const count = products.filter((x) => x.partner_id === p.id).length;
    const recap = [`Bonjour ${p.name}, voici tes ventes chez Norel.`,
      ...money.open.map((x) => `- ${x.qty} x ${x.item} : ${x.amount} F`),
      `Je te dois : ${money.due} F (après ${Number(terms.percent ?? 0)} % pour la boutique).`].join('\n');
    return `<article class="card space-y-2" style="border-top:6px solid ${nearColor(p.color)}">
      <div class="flex justify-between gap-2"><p class="font-semibold">${esc(p.name)}</p><span class="pill pill-nouvelle">${Number(terms.percent ?? 0)} %</span></div>
      <p class="text-sm">${count} article(s) - ${p.visible ? (p.own_page ? 'avec sa partie' : 'sans partie à part') : 'masqué'}</p>
      <ul class="lines"><li><span>Vendu et livré</span><strong>${money.total} F</strong></li>
        <li><span>Ma part</span><strong>${money.mine} F</strong></li>
        <li><span>À lui reverser</span><strong>${money.due} F</strong></li></ul>
      ${money.due ? `<button type="button" class="btn w-full" data-settle="${p.id}">J'ai reversé ${money.due} F</button>` : ''}
      ${terms.phone ? contactLinks(terms.phone, recap) : ''}
      <div class="actions small"><button type="button" class="btn-light" data-edit-partner="${p.id}">Modifier</button>
        <button type="button" class="btn-light" data-drop-partner="${p.id}">Supprimer</button></div>
    </article>`;
  }).join('') || '<p class="card">Aucun revendeur pour le moment.</p>';
}

function resetPartnerForm() {
  $('partnerForm').reset();
  $('vId').value = '';
  $('partnerFormTitle').textContent = 'Nouveau revendeur';
}

async function savePartner(event) {
  event.preventDefault();
  if (!partnersReady) return notify('Exécute d\'abord le fichier nouveau.sql dans Supabase.', true);
  const id = Number($('vId').value) || null;
  const row = {
    name: $('vName').value.trim(),
    slogan: $('vSlogan').value.trim() || null,
    color: $('vColor').value,
    own_page: $('vOwn').checked,
    visible: $('vVisible').checked
  };
  const file = $('vPhoto').files[0];
  if (file) row.image_url = await uploadPhoto(file, 'partners');
  const saved = check(id
    ? await db.from('partners').update(row).eq('id', id).select('id').single()
    : await db.from('partners').insert(row).select('id').single());
  check(await db.from('partner_terms').upsert({
    partner_id: saved.id, percent: Number($('vPercent').value), phone: $('vPhone').value.trim() || null
  }));
  resetPartnerForm();
  await loadPartners();
  notify('Revendeur enregistré. Choisis son nom dans la fiche de ses articles.');
}

// Profils : tous les comptes et les revendeurs
function renderProfiles() {
  const query = plain($('profileSearch').value.trim());
  const shown = accounts.filter((a) => plain(`${a.first_name ?? ''} ${a.email ?? ''} ${a.phone ?? ''}`).includes(query));
  $('accountCount').textContent = `${accounts.length} compte(s) client, ${partners.length} revendeur(s)`;
  $('profileList').innerHTML = shown.map((a) => {
    const mine = orders.filter((o) => o.user_id === a.user_id && o.status !== 'annulée');
    const due = sum(mine, owed);
    const invited = referralList.filter((r) => r.sponsor === a.user_id).length;
    return `<article class="card space-y-1">
      <div class="flex justify-between gap-2"><p class="font-semibold">${esc(a.first_name || 'Sans prénom')}</p><span class="pill ${due ? 'pill-due' : 'pill-livrée'}">${due ? `Doit ${due} F` : 'À jour'}</span></div>
      <p class="text-sm">${[a.email, phoneText(a.phone), a.room, a.address].filter(Boolean).map(esc).join('<br>')}</p>
      <p class="text-xs">${mine.length} commande(s)${invited ? `, ${invited} ami(s) invité(s)` : ''}</p>
      ${contactLinks(a.phone, `Bonjour ${a.first_name ?? ''}, c'est Norel.`)}
    </article>`;
  }).join('') || '<p>Aucun compte.</p>';
}

// Réglages : mon numéro, les salles, mon lieu
function fillShopForm() {
  $('myNumber').value = settings.whatsapp ? `+${settings.whatsapp}` : '';
  $('myNumber').placeholder = `Actuel : +${shopNumber}`;
  $('roomList').value = rooms.join(', ');
  $('myPlace').value = settings.my_place ?? '';
  $('myGps').value = settings.my_gps ?? '';
}

async function saveShop(event) {
  event.preventDefault();
  const number = $('myNumber').value.trim();
  if (number && !waNumber(number)) return notify('Ce numéro est trop court.', true);
  const list = [...new Set($('roomList').value.split(/[,\n]/).map((r) => r.trim()).filter(Boolean))];
  check(await db.from('shop_settings').update({
    whatsapp: waNumber(number) || null,
    rooms: list.length ? list : null,
    my_place: $('myPlace').value.trim() || null,
    my_gps: $('myGps').value.trim() || null
  }).eq('id', true));
  await loadSettings();
  notify('Enregistré.');
}

// Double sécurité avec une application de codes
async function needsCode() {
  const { data } = (await db.auth.mfa?.getAuthenticatorAssuranceLevel()) ?? {};
  return data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}

async function renderMfa() {
  const { data } = (await db.auth.mfa?.listFactors()) ?? {};
  const active = data?.totp?.[0];
  $('mfaState').textContent = active ? 'Activée : le code de ton téléphone est demandé à chaque connexion.' : 'Pas encore activée.';
  $('mfaStart').classList.toggle('hidden', !!active);
  $('mfaStop').classList.toggle('hidden', !active);
  $('mfaBox').classList.add('hidden');
}

async function startMfa() {
  const { data: list } = await db.auth.mfa.listFactors();
  for (const factor of (list?.all ?? []).filter((f) => f.status !== 'verified')) {
    await db.auth.mfa.unenroll({ factorId: factor.id });
  }
  const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Norel ${Date.now()}` });
  if (error) return notify(error.message, true);
  pendingFactor = data.id;
  $('mfaQr').src = data.totp.qr_code;
  $('mfaSecret').textContent = data.totp.secret;
  $('mfaBox').classList.remove('hidden');
}

async function confirmMfa(event) {
  event.preventDefault();
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId: pendingFactor, code: $('mfaCode').value.trim() });
  if (error) return notify('Code refusé. Vérifie l\'heure de ton téléphone et recommence.', true);
  $('mfaCode').value = '';
  await renderMfa();
  notify('Double sécurité activée.');
}

async function stopMfa() {
  if (!confirm('Désactiver la double sécurité ?')) return;
  const { data } = await db.auth.mfa.listFactors();
  for (const factor of data?.totp ?? []) check(await db.auth.mfa.unenroll({ factorId: factor.id }));
  await renderMfa();
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if ('invite' in data) await invite();
  if ('sell' in data) {
    openRequest('vendre');
  }
  if (data.chip) {
    prepared.has(data.chip) ? prepared.delete(data.chip) : prepared.add(data.chip);
    button.setAttribute('aria-pressed', prepared.has(data.chip));
  }
  if (data.deliver) await deliverAll(data.deliver.split(','));
  if (data.editPartner) {
    const p = partners.find((x) => String(x.id) === data.editPartner);
    const terms = partnerTerms.find((t) => t.partner_id === p.id) ?? {};
    $('vId').value = p.id;
    $('vName').value = p.name;
    $('vSlogan').value = p.slogan ?? '';
    $('vColor').value = nearColor(p.color);
    renderSwatches();
    $('vPercent').value = terms.percent ?? 10;
    $('vPhone').value = terms.phone ?? '';
    $('vOwn').checked = p.own_page;
    $('vVisible').checked = p.visible;
    $('partnerFormTitle').textContent = 'Modifier le revendeur';
    $('partnerForm').scrollIntoView({ behavior: 'smooth' });
  }
  if (data.settle) {
    const id = Number(data.settle);
    if (!confirm(`As-tu bien reversé ${partnerMoney(id).due} F ?`)) return;
    check(await db.from('partner_sales').update({ settled: true }).eq('partner_id', id).eq('delivered', true));
    await loadPartners();
  }
  if (data.dropPartner && confirm('Supprimer ce revendeur et son historique de ventes ? Ses articles restent dans tes produits.')) {
    check(await db.from('partners').delete().eq('id', data.dropPartner));
    await loadPartners();
    await loadProducts();
  }
});

$('partnerForm').addEventListener('submit', savePartner);
$('vReset').addEventListener('click', resetPartnerForm);
$('shopForm').addEventListener('submit', saveShop);
$('myGpsBtn').addEventListener('click', async () => {
  try {
    $('myGps').value = await locate();
    notify('Position trouvée. Touche « Enregistrer ».');
  } catch {
    notify('Position refusée ou introuvable. Active la localisation.', true);
  }
});
$('mfaStart').addEventListener('click', startMfa);
$('mfaStop').addEventListener('click', stopMfa);
$('mfaForm').addEventListener('submit', confirmMfa);
$('profileSearch').addEventListener('input', renderProfiles);
document.querySelector('[data-view="profiles"]').addEventListener('click', async () => {
  referralList = await rowsOf(db.from('referrals').select('*'));
  renderProfiles();
});
document.querySelector('[data-view="partners"]').addEventListener('click', loadPartners);
document.querySelector('[data-view="settings"]').addEventListener('click', renderMfa);

$('logo').parentElement.addEventListener('click', async () => {
  if ($('shop').classList.contains('hidden')) return;
  goHome();
  await loadMessages();
});
$('favBtn').addEventListener('click', async () => {
  if (tab === 'favoris') {
    beforeFavorites ? showTab(beforeFavorites) : goHome();
  } else {
    beforeFavorites = tab;
    showTab('favoris');
  }
  await loadMessages();
});

// Le chat reste entièrement visible quand le clavier du téléphone s'ouvre
window.visualViewport?.addEventListener('resize', () => {
  const view = window.visualViewport;
  const root = document.documentElement.style;
  root.setProperty('--view', `${view.height}px`);
  root.setProperty('--keyboard', `${Math.max(0, window.innerHeight - view.height - view.offsetTop)}px`);
});

if (standalone()) $('installBtn').classList.add('hidden');