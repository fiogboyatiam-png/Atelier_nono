// Fiches par personne, récapitulatifs d'achat, rubriques et messages d'accueil
let purchasesList = [];
let peopleMode = 'due';
let selling = null;

function peopleList() {
  const people = new Map();
  const digits = (value) => String(value ?? '').replace(/\D/g, '').slice(-8);
  const person = (userId, name, phone) => {
    const key = userId || digits(phone) || plain(name ?? '');
    if (!people.has(key)) people.set(key, { key, userId, name, phone, orders: [], requests: [] });
    const found = people.get(key);
    found.phone ||= phone;
    return found;
  };
  for (const a of accounts) Object.assign(person(a.user_id, a.first_name, a.phone), { account: a });
  const byPhone = new Map([...people.values()].filter((p) => digits(p.phone)).map((p) => [digits(p.phone), p]));
  const match = (userId, name, phone) => (!userId && byPhone.get(digits(phone))) || person(userId, name, phone);
  for (const o of orders) match(o.user_id, o.customer_name, o.phone).orders.push(o);
  for (const r of requests) match(r.user_id, r.name, r.phone).requests.push(r);
  return [...people.values()].map((p) => ({ ...p, due: sum(p.orders, owed) }));
}

function personCard(p, open) {
  const name = p.name || 'Sans prénom';
  const a = p.account ?? {};
  const phone = waNumber(p.phone);
  const text = `Bonjour ${name}, ${p.due ? `il te reste ${p.due} F à régler. ` : ''}Norel te remercie.`;
  const active = p.orders.filter((o) => o.status !== 'annulée');
  const unpaid = p.orders.filter((o) => owed(o) > 0);
  const waiting = p.orders.filter((o) => o.status === 'nouvelle');
  const last = chats.filter((m) => m.user_id === p.userId).at(-1);
  const block = (title, rows) => (rows ? `<div><p class="person-title">${title}</p>${rows}</div>` : '');
  const line = (o, button) => `<div class="drop"><span class="min-w-0 flex-1 text-sm">${shortDate(o.created_at)} : ${esc(itemsText(o))} (${o.total} F)</span>${button}</div>`;
  return `<details class="card order-fold" data-card="person-${esc(p.key)}" ${open ? 'open' : ''}>
    <summary><span class="avatar">${esc(name.charAt(0).toUpperCase())}</span>
      <span class="min-w-0 flex-1"><span class="block font-semibold">${esc(name)}</span><span class="block text-xs">${active.length} commande(s), ${sum(active, (o) => o.amount_paid)} F payés</span></span>
      <span class="pill ${p.due ? 'pill-due' : 'pill-livrée'}">${p.due ? `Doit ${p.due} F` : 'À jour'}</span></summary>
    <div class="space-y-3 pt-3">
      <p class="text-sm">${[a.room, a.address, a.email, p.phone].filter(Boolean).map(esc).join(' - ') || 'Aucune information'}</p>
      <div class="actions small">
        ${phone ? `<a class="btn-light text-center" href="tel:+${phone}">Appeler</a>
        <a class="btn-light text-center" target="_blank" rel="noopener" href="https://wa.me/${phone}?text=${encodeURIComponent(text)}">WhatsApp</a>` : ''}
        ${phone ? `<button type="button" class="btn-light" data-mypos="${p.key}">Envoyer ma position</button>` : ''}
        ${p.due && p.userId ? `<button type="button" class="btn" data-debt-remind="${p.userId}">Envoyer un rappel</button>` : ''}
      </div>
      ${block('À encaisser', unpaid.map((o) => line(o, `<button type="button" class="btn" data-full="${o.id}">Encaisser</button>`)).join(''))}
      ${block('En attente de livraison', waiting.map((o) => line(o, `<button type="button" class="btn-light" data-order="${o.id}" data-state="livrée">Livrée</button>`)).join(''))}
      ${block('Demandes', p.requests.map((r) => `<p class="text-sm">${esc(r.body)} <span class="pill pill-nouvelle">${esc(r.status)}</span></p>`).join(''))}
      ${block('Dernier message', last ? `<button type="button" class="btn-light w-full" data-talk="${p.userId}">${esc(last.body)}</button>` : '')}
      ${block('Bonus', p.userId ? loyaltySummary(p.userId) : '')}
    </div>
  </details>`;
}

function renderPeople() {
  const all = peopleList();
  const debtors = all.filter((p) => p.due > 0);
  const query = plain($('peopleSearch').value.trim());
  const shown = (peopleMode === 'due' ? debtors : all)
    .filter((p) => plain(`${p.name ?? ''} ${p.phone ?? ''}`).includes(query))
    .sort((a, b) => b.due - a.due || String(a.name).localeCompare(String(b.name)));
  const opened = new Set([...$('debtList').querySelectorAll('details[open]')].map((d) => d.dataset.card));
  $('debtCount').textContent = debtors.length ? ` (${debtors.length})` : '';
  $('debtTotal').innerHTML = `On te doit<strong>${sum(debtors, (p) => p.due)} F</strong>`;
  document.querySelectorAll('[data-people]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.people === peopleMode));
  $('debtList').innerHTML = shown.map((p) => personCard(p, opened.has(`person-${p.key}`))).join('')
    || `<p class="card">${peopleMode === 'due' ? 'Personne ne te doit rien.' : 'Aucune personne.'}</p>`;
}

// Descriptions : des modèles de phrases choisis selon le nom de l'article
const PITCHES = [
  [/boucle/, [['Le détail qui illumine ton visage', 'Des boucles d\'oreilles légères et élégantes, à porter en cours comme en sortie. Elles réveillent la tenue la plus simple.'], ['Elles font toute la différence', 'Une paire qui attrape la lumière et se porte avec une robe comme avec un jean.'], ['Ose un peu plus', 'Des boucles qui donnent du caractère à une coiffure simple.']]],
  [/bracelet|gourmette/, [['Ton poignet mérite mieux', 'Un bracelet fin et chic qui va avec tout. À porter seul ou à superposer, et à offrir sans hésiter.'], ['Discret mais remarqué', 'Il se glisse au poignet et habille la tenue sans en faire trop.'], ['Un cadeau qui plaît', 'Pour toi ou pour quelqu\'un que tu aimes, il se porte tous les jours.']]],
  [/collier|chaine|pendentif/, [['La touche qui change tout', 'Un collier délicat qui met ton décolleté en valeur. Simple le matin, parfait pour le soir.'], ['Près du coeur', 'Un collier fin qui se porte seul ou avec d\'autres, selon ton humeur.'], ['Simple et chic', 'Il relève un haut uni en une seconde.']]],
  [/bague/, [['Une main qu\'on remarque', 'Une bague jolie et facile à porter, pour te faire plaisir ou faire plaisir.'], ['Petite mais présente', 'Elle accompagne tes gestes et se porte du matin au soir.']]],
  [/foulard|fourlard|bandeau|voile/, [['La couleur qui te va', 'Doux et pratique, il se noue de mille façons et donne du style en quelques secondes.'], ['Change de style en une minute', 'Sur la tête, au cou ou au sac, à toi de choisir.'], ['Ta couleur du jour', 'Léger et facile à nouer, il réveille une tenue unie.']]],
  [/montre/, [['L\'élégance à l\'heure', 'Une montre sobre et stylée qui complète ta tenue au quotidien.'], ['Toujours à l\'heure, avec allure', 'Facile à lire et agréable à porter au quotidien.']]],
  [/sac|trousse|pochette/, [['Tout ton monde, avec style', 'Pratique et joli, il garde tes affaires à portée de main sans alourdir ta tenue.'], ['Il te suit partout', 'La bonne taille pour l\'essentiel, avec une belle allure.']]],
  [/pain|chocolat|gateau|biscuit/, [['La pause qui fait du bien', 'Gourmand à souhait, parfait pour tenir jusqu\'à la fin de la journée. Précommande avant qu\'il n\'y en ait plus.'], ['Ton petit moment à toi', 'À savourer pendant la pause ou à partager, si tu y arrives.'], ['Difficile de n\'en prendre qu\'un', 'Moelleux et gourmand, il disparaît vite. Réserve le tien.']]]
];

function pitch(name, units) {
  const found = PITCHES.find(([pattern]) => pattern.test(plain(name)));
  const choices = found?.[1] ?? [
    ['Ton prochain coup de coeur', `${name} : un choix malin et joli, à petit prix. Essaie-le et fais-toi plaisir.`],
    ['À découvrir', `${name} : pratique, agréable et à prix doux. Il n'attend que toi.`],
    ['Fais-toi plaisir', `${name} : le petit plus qui change la journée.`]
  ];
  const [hook, text] = choices[Math.floor(Math.random() * choices.length)];
  return { hook, description: units && units <= 6 ? `${text} Seulement ${units} pièces disponibles.` : text };
}

const itemCost = (item) => Math.round((item.goods + item.trip) / item.units);

function renderRecaps() {
  $('recapList').innerHTML = purchasesList.map((p) => {
    const bought = p.status === 'acheté';
    const rows = p.items.map((item, index) => `<li class="recap-item">
      ${item.image ? `<img src="${esc(item.image)}" alt="">` : `<span class="no-photo">${esc(item.name.charAt(0))}</span>`}
      <div class="min-w-0 flex-1"><p class="font-semibold">${esc(item.name)}</p>
        <p class="text-sm">${item.units} pièces, ${item.goods} F${item.supplier ? ` chez ${esc(item.supplier)}` : ''}</p>
        ${bought ? `<p class="text-xs">Revient à ${itemCost(item)} F pièce${item.price ? `, vendu ${item.price} F` : ''}</p>
        <div class="prices">${[['Petit prix', 1.3], ['Conseillé', 1.5], ['Belle marge', 1.8]].map(([label, factor]) => {
    const price = priceFor(itemCost(item), factor);
    return `<button type="button" class="btn-light" data-price="${p.id}:${index}:${price}">${label}<strong>${price} F</strong></button>`;
  }).join('')}<button type="button" class="btn-light" data-price="${p.id}:${index}:0">Autre<strong>prix</strong></button></div>` : ''}
      </div></li>`).join('');
    return `<article class="card space-y-2">
      <div class="flex justify-between gap-2"><p class="font-semibold">${shortDate(p.created_at)} - ${p.total} F</p><span class="pill ${bought ? 'pill-livrée' : 'pill-nouvelle'}">${bought ? 'Acheté' : 'À acheter'}</span></div>
      <ul class="space-y-2">${rows}</ul>
      ${totalsList(p.items, p.budget)}
      <div class="actions small"><button type="button" class="btn-light" data-add-item="${p.id}">Ajouter un article</button>
        <a class="btn-light text-center" target="_blank" rel="noopener" href="https://wa.me/${shopNumber}?text=${encodeURIComponent(recapMessage(p))}">Envoyer sur WhatsApp</a></div>
      <div class="actions small">${bought ? '' : `<button type="button" class="btn" data-bought="${p.id}">J'ai acheté</button>
        <button type="button" class="btn-light" data-undo="${p.id}">Annuler ce récap</button>`}
        ${bought ? `<button type="button" class="btn-light" data-drop-recap="${p.id}">Supprimer ce récap</button>` : ''}</div>
    </article>`;
  }).join('');
}

async function loadRecaps() {
  const { data, error } = await db.from('purchases').select('*').order('created_at', { ascending: false });
  purchasesList = error ? [] : data ?? [];
  renderRecaps();
}

function recapItem(wish, units, goods, trip) {
  const source = suppliers.find((s) => s.id === wish.supplier_id);
  return { name: wish.name, image: wish.image_url ?? '', units, goods, trip: Math.round(trip), supplier: source?.name ?? '', price: wish.sale_price || 0, wish };
}

const saleValue = (item) => (item.price || priceFor(itemCost(item))) * item.units;

function totals(items, budget) {
  const total = sum(items, (i) => i.goods + i.trip);
  const rows = [['Total à dépenser', total]];
  if (budget) rows.push(['Reste du budget', budget - total]);
  rows.push(['Vente prévue', sum(items, saleValue)], ['Bénéfice prévu', sum(items, saleValue) - total]);
  return rows;
}

const totalsList = (items, budget) => `<ul class="lines">${totals(items, budget)
  .map(([label, value]) => `<li><span>${label}</span><strong>${value} F</strong></li>`).join('')}</ul>`;

function planSelection() {
  const chosen = new Set([...document.querySelectorAll('[data-pick]:checked')].map((box) => Number(box.dataset.pick)));
  const { bought } = buildPlan(wishes, suppliers, Number($('budget').value));
  const lines = [...bought].filter(([id]) => chosen.has(id)).map(([id, sizes]) => {
    const wish = wishes.find((w) => w.id === id);
    return { wish, units: sum(sizes, (s) => s), goods: sum(sizes, (s) => lotPrices(wish)[s]) };
  });
  return lines.map(({ wish, units, goods }) => {
    const source = suppliers.find((s) => s.id === wish.supplier_id);
    const shared = sum(lines.filter((l) => l.wish.supplier_id === wish.supplier_id), (l) => l.units);
    return recapItem(wish, units, goods, source ? (source.transport * units) / shared : 0);
  });
}

function updatePlanSum() {
  if ($('planSum')) $('planSum').innerHTML = totalsList(planSelection(), Number($('budget').value));
}

async function saveRecap(items, status = 'prévu', budget = null) {
  check(await db.from('purchases').insert({ items, status, budget, total: sum(items, (i) => i.goods + i.trip) }));
  check(await db.from('wishes').delete().in('id', items.map((i) => i.wish.id)));
  await loadPurchases();
  await loadRecaps();
  notify(status === 'acheté' ? 'Noté. Choisis maintenant un prix.' : 'Récapitulatif enregistré.');
  $('recapList').scrollIntoView({ behavior: 'smooth' });
}

async function acceptPlan() {
  const items = planSelection();
  if (!items.length) return notify('Coche au moins un article.');
  await saveRecap(items, 'prévu', Number($('budget').value));
  $('budget').value = '';
  renderPlan();
}

function recapMessage(recap) {
  return [
    `Récapitulatif d'achat du ${shortDate(recap.created_at)}`,
    ...recap.items.map((i) => `- ${i.units} x ${i.name} : ${i.goods} F${i.supplier ? ` (${i.supplier})` : ''}`),
    `Transport : ${sum(recap.items, (i) => i.trip)} F`,
    ...totals(recap.items, recap.budget).map(([label, value]) => `${label} : ${value} F`)
  ].join('\n');
}

async function buyNow(id) {
  const wish = wishes.find((w) => String(w.id) === id);
  const units = Number(prompt(`Combien de pièces de « ${wish.name} » as-tu achetées ?`, Math.min(12, Math.ceil(wish.qty / 3) * 3)));
  if (!units || units < 1) return;
  const goods = Number(prompt('Combien as-tu payé pour ces pièces, en F ?', Math.round(lotPrices(wish)[12] / 12 * units)));
  if (!goods) return;
  const source = suppliers.find((s) => s.id === wish.supplier_id);
  const trip = Number(prompt('Transport payé, en F (0 si déjà compté)', source?.transport ?? 0)) || 0;
  await saveRecap([recapItem(wish, units, goods, trip)], 'acheté');
}

async function choosePrice(value) {
  const [id, index, proposed] = value.split(':').map(Number);
  const recap = purchasesList.find((p) => p.id === id);
  const item = recap.items[index];
  const price = proposed || Number(prompt('Ton prix de vente en F', item.price || priceFor(itemCost(item))));
  if (!price) return;
  item.price = price;
  check(await db.from('purchases').update({ items: recap.items }).eq('id', id));
  renderRecaps();
  if (!confirm(`Prix retenu : ${price} F. Mettre « ${item.name} » en vente maintenant ?`)) return;
  await sell(item, price);
}

// La fiche produit reçoit sa propre copie de la photo, le récapitulatif garde la sienne
async function copyPhoto(url) {
  const from = url.split('/photos/')[1];
  if (!from) return url;
  const to = `products/${crypto.randomUUID()}.jpg`;
  const { error } = await db.storage.from('photos').copy(from, to);
  return error ? url : db.storage.from('photos').getPublicUrl(to).data.publicUrl;
}

async function sell(item, price) {
  selling = item;
  document.querySelector('[data-view="products"]').click();
  resetProductForm();
  $('productForm').classList.remove('hidden');
  $('moreFields').open = true;
  $('formTitle').textContent = 'Mettre en vente';
  $('pName').value = item.name;
  $('pPrice').value = price;
  $('pCost').value = itemCost(item);
  $('pStock').value = item.units;
  $('pChoose').checked = false;
  fillPitch();
  editingPhotos = item.image ? [await copyPhoto(item.image)] : [];
  renderPhotoList();
  $('productForm').scrollIntoView({ behavior: 'smooth' });
}

function fillPitch() {
  const name = $('pName').value.trim();
  if (!name) return notify('Écris d\'abord le nom de l\'article.');
  const { hook, description } = pitch(name, Number($('pStock').value));
  $('pHook').value = hook;
  $('pDescription').value = description;
  selling = null;
}

async function dropRecap(id, restore) {
  const recap = purchasesList.find((p) => String(p.id) === id);
  if (!confirm(restore ? 'Annuler ce récapitulatif et remettre les articles dans la liste ?' : 'Supprimer ce récapitulatif et ses photos ?')) return;
  if (restore) {
    const rows = recap.items.filter((i) => i.wish).map(({ wish }) => {
      const { id: unused, ...row } = wish;
      return { ...row, supplier_id: suppliers.some((s) => s.id === row.supplier_id) ? row.supplier_id : null };
    });
    if (rows.length) check(await db.from('wishes').insert(rows));
  }
  check(await db.from('purchases').delete().eq('id', recap.id));
  if (!restore) for (const item of recap.items) await removePhoto(item.image);
  await loadPurchases();
  await loadRecaps();
}

let greeted = false;

// Un simple bonjour qui apparaît puis disparaît
function greet() {
  if (isAdmin || greeted) return;
  greeted = true;
  const hour = new Date().getHours();
  const name = $('firstName').value.trim();
  const hello = hour < 18 ? 'Bonjour' : 'Bonsoir';
  // On attend la fin de l'écran d'ouverture pour que le bonjour soit vu
  setTimeout(() => {
    $('welcome').textContent = name ? `${hello} ${name}` : hello;
    setTimeout(() => { $('welcome').textContent = ''; }, 3200);
  }, Math.max(0, 2100 - performance.now()));
}

$('extraForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const recap = purchasesList.find((p) => String(p.id) === $('extraRecap').value);
  const file = $('extraPhoto').files[0];
  const item = {
    name: $('extraName').value.trim(),
    image: file ? await uploadPhoto(file, 'achats') : '',
    units: Number($('extraUnits').value),
    goods: Number($('extraCost').value),
    trip: 0,
    supplier: '',
    price: Number($('extraPrice').value) || 0
  };
  const items = [...recap.items, item];
  check(await db.from('purchases').update({ items, total: sum(items, (i) => i.goods + i.trip) }).eq('id', recap.id));
  event.target.reset();
  $('extraDialog').close();
  await loadRecaps();
});
$('planResult').addEventListener('change', updatePlanSum);
$('peopleSearch').addEventListener('input', renderPeople);
$('pitchBtn').addEventListener('click', describeProduct);
$('planResult').addEventListener('click', async (event) => {
  if (event.target.closest('#acceptPlan')) await acceptPlan();
});
document.querySelector('[data-view="buy"]').addEventListener('click', loadRecaps);

document.addEventListener('click', async (event) => {
  const data = event.target.closest('button')?.dataset;
  if (!data) return;
  if (data.people) {
    peopleMode = data.people;
    renderPeople();
  }
  if (data.talk) {
    document.querySelector('[data-view="messages"]').click();
    flash(`[data-card="messages-${data.talk}"]`);
  }
  if (data.buyNow) await buyNow(data.buyNow);
  if (data.bought) {
    const recap = purchasesList.find((p) => String(p.id) === data.bought);
    const paid = Number(prompt('Total réellement payé en F (transport compris)', recap.total));
    if (!paid) return;
    const ratio = paid / recap.total;
    const items = recap.items.map((i) => ({ ...i, goods: Math.round(i.goods * ratio), trip: Math.round(i.trip * ratio) }));
    check(await db.from('purchases').update({ status: 'acheté', total: paid, items }).eq('id', recap.id));
    await loadRecaps();
    notify('Bravo. Choisis maintenant tes prix de vente.');
  }
  if (data.addItem) {
    $('extraForm').reset();
    $('extraRecap').value = data.addItem;
    $('extraDialog').showModal();
  }
  if (data.undo) await dropRecap(data.undo, true);
  if (data.dropRecap) await dropRecap(data.dropRecap, false);
  if (data.price) await choosePrice(data.price);
  if (data.dropSection && confirm('Supprimer cette rubrique ?')) {
    check(await db.rpc('delete_section', { p_id: data.dropSection }));
    await loadSections();
    await loadAdmin();
    notify('Rubrique supprimée.');
  }
});

function renderShowcase() {
  const latest = products.filter((p) => p.available && p.stock !== 0 && photosOf(p).length)
    .sort((x, y) => String(y.created_at ?? '').localeCompare(String(x.created_at ?? ''))).slice(0, 8);
  $('showcase').classList.toggle('hidden', latest.length < 2);
  $('showcaseList').innerHTML = latest.map((p) => `<button type="button" class="star-item" data-see="${p.id}">
    <img src="${esc(photosOf(p)[0])}" alt="" loading="lazy"><span>${esc(p.name)}</span><strong>${p.price} F</strong></button>`).join('');
}

function renderToday() {
  const today = new Date().toDateString();
  const received = sum(orders.flatMap((o) => o.payments ?? []).filter((x) => new Date(x.at).toDateString() === today), (x) => x.amount);
  const running = products.filter((p) => p.available && p.stock !== null && p.stock !== undefined && p.stock <= 2)
    .sort((a, b) => a.stock - b.stock);
  const low = running.length;
  $('lowStock').classList.toggle('hidden', !low);
  $('lowStock').innerHTML = `<h3 class="font-display text-xl">Bientôt épuisés (2 pièces ou moins)</h3>
    <ul class="space-y-2">${running.map((p) => `<li class="low-row">${photosOf(p)[0] ? `<img src="${esc(photosOf(p)[0])}" alt="" class="thumb-mini">` : ''}
      <span class="min-w-0 flex-1"><strong>${esc(p.name)}</strong> <span class="pill pill-due">${p.stock === 0 ? 'Épuisé' : `Reste ${p.stock}`}</span></span>
      <button type="button" class="btn-light" data-edit="${p.id}">Modifier</button></li>`).join('')}</ul>`;
  $('today').innerHTML = [
    ['current', 'bike', orders.filter((o) => o.status === 'nouvelle').length, 'à livrer', 'prep'],
    ['done', 'coins', `${received} F`, "reçus aujourd'hui", 'sales'],
    ['due', 'wallet', `${sum(orders, owed)} F`, 'on te doit', 'debts'],
    ['stock', 'package', low, low ? `bientôt épuisés : ${esc(running.slice(0, 2).map((p) => p.name).join(', '))}` : 'bientôt épuisé', 'products']
  ].map(([tone, icon, value, label, view]) => `<button type="button" class="today-tile square-${tone}" data-jump="${view}">
    <i data-lucide="${icon}"></i><strong>${value}</strong><span>${label}</span></button>`).join('');
  lucide.createIcons();
}

function celebrate() {
  const colors = ['#e3b95b', '#d9467a', '#7c4dbe', '#18a5a0', '#ff7a59'];
  const rain = document.createElement('div');
  rain.className = 'confetti';
  rain.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 70; i += 1) {
    const piece = document.createElement('i');
    piece.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.8}s`;
    rain.append(piece);
  }
  $('doneDialog').append(rain);
  setTimeout(() => rain.remove(), 3500);
}

let touched = 0;
$('showcaseList').addEventListener('pointerdown', () => { touched = Date.now(); });
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setInterval(() => {
    const list = $('showcaseList');
    if (!list.firstElementChild || Date.now() - touched < 8000) return;
    const end = list.scrollLeft + list.clientWidth >= list.scrollWidth - 5;
    list.scrollTo({ left: end ? 0 : list.scrollLeft + list.firstElementChild.offsetWidth + 12, behavior: 'smooth' });
  }, 3000);
}

document.addEventListener('click', (event) => {
  const data = event.target.closest('button')?.dataset;
  if (data?.see) {
    showTab(products.find((p) => p.id === data.see).category);
    kind = '';
    $('search').value = '';
    renderProducts();
    flash(`#list-catalog [data-id="${data.see}"]`);
  }
  if (data?.jump) {
    document.querySelector(`[data-view="${data.jump}"]`).click();
    if (data.jump === 'products') flash('#lowStock');
  }
});

start().then(async () => {
  if (location.search === '?bienvenue') {
    notify('Bienvenue ! Ton compte est créé. Bonne visite à Norel.');
    history.replaceState(null, '', 'index.html');
  }
  greet();
  if (!isAdmin) {
    if (user) await loadRequests();
    return;
  }
  await loadAdmin();
  await loadRequests();
  renderPeople();
});