let suppliers = [];
let wishes = [];

const PRIORITIES = { 1: 'Urgent', 2: 'Important', 3: 'Peut attendre' };
const LOTS = [3, 6, 12];

const priceFor = (unit, factor = 1.5) => Math.ceil((unit * factor) / 25) * 25;

function lotPrices(item) {
  const unit = item.lot12 ? item.lot12 / 12 : item.lot6 ? item.lot6 / 6 : item.lot3 ? item.lot3 / 3 : item.unit_cost;
  return Object.fromEntries(LOTS.map((size) => [size, item[`lot${size}`] || Math.round(unit * size)]));
}

function buildPlan(items, sources, budget) {
  const bought = new Map();
  const visited = new Set();
  let spent = 0;

  const unitsOf = (item) => sum(bought.get(item.id) ?? [], (size) => size);
  const capOf = (item) => Math.ceil(item.qty / 3) * 3;
  const tripOf = (item) => {
    const source = sources.find((s) => s.id === item.supplier_id);
    return source && !visited.has(source.id) ? source.transport : 0;
  };
  const fits = (item) => LOTS.filter((size) => unitsOf(item) + size <= capOf(item)
    && spent + lotPrices(item)[size] + tripOf(item) <= budget);
  const buy = (item, size) => {
    spent += lotPrices(item)[size] + tripOf(item);
    if (item.supplier_id) visited.add(item.supplier_id);
    bought.set(item.id, [...(bought.get(item.id) ?? []), size]);
  };

  const ordered = [...items].sort((a, b) => a.priority - b.priority || b.people - a.people);

  for (const item of ordered) {
    const target = Math.min(capOf(item), Math.ceil((item.people || 3) / 3) * 3);
    while (unitsOf(item) < target) {
      const options = fits(item);
      if (!options.length) break;
      buy(item, options.find((size) => size >= target - unitsOf(item)) ?? options.at(-1));
    }
  }

  for (const level of [1, 2, 3]) {
    let progress = true;
    while (progress) {
      progress = false;
      for (const item of ordered.filter((i) => i.priority === level)) {
        const size = fits(item).at(-1);
        if (size) {
          buy(item, size);
          progress = true;
        }
      }
    }
  }
  return { bought, visited, spent };
}

const lotText = (sizes) => LOTS.filter((size) => sizes.includes(size)).reverse()
  .map((size) => `${sizes.filter((s) => s === size).length} lot de ${size}`).join(' + ');

function renderPlan() {
  const budget = Number($('budget').value);
  if (!budget) {
    $('planResult').innerHTML = '';
    return;
  }
  const { bought, visited, spent } = buildPlan(wishes, suppliers, budget);
  const lines = [...bought].map(([id, sizes]) => {
    const item = wishes.find((w) => w.id === id);
    const units = sum(sizes, (size) => size);
    const goods = sum(sizes, (size) => lotPrices(item)[size]);
    return { item, sizes, units, goods };
  });
  let revenue = 0;
  const cards = lines.map(({ item, sizes, units, goods }, index) => {
    const source = suppliers.find((s) => s.id === item.supplier_id);
    const shared = sum(lines.filter((l) => l.item.supplier_id === item.supplier_id), (l) => l.units);
    const trip = source ? (source.transport * units) / shared : 0;
    const price = item.sale_price || priceFor((goods + trip) / units);
    revenue += price * units;
    return `<article class="card advice">
      <label class="pick"><input type="checkbox" data-pick="${item.id}" checked aria-label="Garder ${esc(item.name)}"><span class="rank">${index + 1}</span></label>
      ${item.image_url ? `<img src="${esc(item.image_url)}" alt="" class="thumb">` : ''}
      <div class="min-w-0 flex-1">
        <p class="font-semibold">${esc(item.name)}</p>
        <p>${lotText(sizes)} : <strong>${goods} F</strong></p>
        <p class="text-sm">Vends ${price} F pièce, gain ${Math.round(price * units - goods - trip)} F</p>
        <p class="text-xs">${PRIORITIES[item.priority]}${item.people ? ` - ${item.people} personne(s) le veulent` : ''}${source ? ` - ${esc(source.name)}` : ''}</p>
      </div>
    </article>`;
  }).join('');
  const trips = suppliers.filter((s) => visited.has(s.id) && s.transport)
    .map((s) => `<li><span>Transport ${esc(s.name)}</span><strong>${s.transport} F</strong></li>`).join('');
  const later = wishes.filter((w) => !bought.has(w.id)).map((w) => {
    const source = suppliers.find((s) => s.id === w.supplier_id);
    const needed = lotPrices(w)[3] + (source && !visited.has(source.id) ? source.transport : 0);
    return `<li><span>${esc(w.name)}</span><strong>il manque ${needed - (budget - spent)} F</strong></li>`;
  }).join('');
  $('planResult').innerHTML = `<div class="grid grid-cols-3 gap-2">
      ${stat(`${spent} F`, 'à dépenser')}${stat(`${budget - spent} F`, 'il te reste')}${stat(`${revenue - spent} F`, 'bénéfice si tout part')}
    </div>
    ${cards ? `<h3 class="font-display text-xl">Ce que je te conseille d'acheter</h3>${cards}` : '<p class="card">Ce budget ne suffit pour aucun lot.</p>'}
    ${trips ? `<ul class="card lines">${trips}</ul>` : ''}
    ${cards ? '<div id="planSum" class="card"></div><button id="acceptPlan" type="button" class="btn big w-full">J\'accepte, fais le récapitulatif</button>' : ''}
    ${later ? `<div class="card"><p class="font-semibold">Pas cette fois</p><ul class="lines">${later}</ul></div>` : ''}`;
  updatePlanSum();
}

async function loadPurchases() {
  suppliers = check(await db.from('suppliers').select('*').order('name'));
  wishes = check(await db.from('wishes').select('*').order('priority'));
  const chosen = $('wSupplier').value;
  $('wSupplier').innerHTML = '<option value="">Aucun</option>'
    + suppliers.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  $('wSupplier').value = chosen;
  $('wishList').innerHTML = wishes.map((w) => `<article class="card space-y-2">
    ${w.image_url ? `<img src="${esc(w.image_url)}" alt="" class="service-photo">` : ''}
    <div class="flex justify-between gap-2"><p class="font-semibold">${esc(w.name)}</p><span class="pill pill-nouvelle">${PRIORITIES[w.priority]}</span></div>
    <div class="grid grid-cols-3 gap-2">${LOTS.map((size) => stat(`${lotPrices(w)[size]} F`, `lot de ${size}`)).join('')}</div>
    <p class="text-sm">${w.people} intéressée(s), ${w.qty} au maximum. Prix conseillé : ${w.sale_price || priceFor(lotPrices(w)[12] / 12)} F</p>
    <div class="actions small">
      <button type="button" class="btn-light" data-wish-edit="${w.id}">Modifier</button>
      <button type="button" class="btn" data-buy-now="${w.id}">J'ai acheté</button>
      <button type="button" class="btn-light" data-wish-delete="${w.id}">Retirer</button>
    </div></article>`).join('') || '<p>Aucun article à acheter.</p>';
  $('supplierList').innerHTML = suppliers.map((s) => `<article class="card space-y-2">
    <p class="font-semibold">${esc(s.name)}</p>
    <p class="text-sm">${esc(s.place)} ${s.phone ? `- <a href="tel:${esc(s.phone)}">${esc(s.phone)}</a>` : ''}<br>Transport : ${s.transport} F</p>
    <div class="actions small">
      <button type="button" class="btn-light" data-supplier-edit="${s.id}">Modifier</button>
      <button type="button" class="btn-light" data-supplier-delete="${s.id}">Supprimer</button>
    </div></article>`).join('') || '<p>Aucun fournisseur.</p>';
  renderPlan();
}

async function save(table, id, row) {
  check(id ? await db.from(table).update(row).eq('id', id) : await db.from(table).insert(row));
  await loadPurchases();
  notify('Enregistré.');
}

const lotValues = () => Object.fromEntries(LOTS.map((size) => [`lot${size}`, Number($(`wLot${size}`).value) || null]));

function previewLots() {
  const values = lotValues();
  const filled = LOTS.some((size) => values[`lot${size}`]);
  const prices = lotPrices(values);
  for (const size of LOTS) $(`wLot${size}`).placeholder = filled ? `calculé : ${prices[size]}` : '';
  $('wSale').placeholder = filled ? `conseillé : ${priceFor(prices[12] / 12)}` : '';
}

$('wishForm').addEventListener('input', previewLots);

$('planForm').addEventListener('submit', (event) => {
  event.preventDefault();
  renderPlan();
});

$('wishForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const lots = lotValues();
  if (!LOTS.some((size) => lots[`lot${size}`])) return notify('Écris le prix d\'au moins un lot.');
  const file = $('wPhoto').files[0];
  const previous = wishes.find((w) => String(w.id) === $('wId').value)?.image_url;
  await save('wishes', $('wId').value, {
    ...lots,
    ...(file ? { image_url: await uploadPhoto(file, 'achats') } : {}),
    name: $('wName').value.trim(),
    unit_cost: Math.max(1, Math.round(lotPrices(lots)[12] / 12)),
    sale_price: Number($('wSale').value) || 0,
    qty: Number($('wQty').value),
    people: Number($('wPeople').value) || 0,
    priority: Number($('wPriority').value),
    supplier_id: Number($('wSupplier').value) || null
  });
  if (file && previous) await removePhoto(previous);
  event.target.reset();
  $('wId').value = '';
  previewLots();
});

$('supplierForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  await save('suppliers', $('fId').value, {
    name: $('fName').value.trim(),
    phone: $('fPhone').value.trim() || null,
    place: $('fPlace').value.trim(),
    transport: Number($('fTransport').value) || 0
  });
  event.target.reset();
  $('fId').value = '';
});

$('view-buy').addEventListener('click', async (event) => {
  const data = event.target.closest('button')?.dataset;
  if (!data) return;
  if (data.wishEdit) {
    const w = wishes.find((x) => String(x.id) === data.wishEdit);
    const values = { wId: w.id, wName: w.name, wLot12: w.lot12 ?? '', wLot6: w.lot6 ?? '', wLot3: w.lot3 ?? '', wSale: w.sale_price || '', wQty: w.qty, wPeople: w.people, wPriority: w.priority, wSupplier: w.supplier_id ?? '' };
    for (const [id, value] of Object.entries(values)) $(id).value = value;
    previewLots();
    $('wishBox').open = true;
    $('wishForm').scrollIntoView({ behavior: 'smooth' });
  }
  if (data.supplierEdit) {
    const s = suppliers.find((x) => String(x.id) === data.supplierEdit);
    const values = { fId: s.id, fName: s.name, fPhone: s.phone ?? '', fPlace: s.place, fTransport: s.transport };
    for (const [id, value] of Object.entries(values)) $(id).value = value;
    $('supplierBox').open = true;
  }
  for (const [key, table] of [['wishDelete', 'wishes'], ['supplierDelete', 'suppliers']]) {
    if (data[key] && confirm('Retirer définitivement ?')) {
      const image = table === 'wishes' ? wishes.find((w) => String(w.id) === data[key])?.image_url : null;
      check(await db.from(table).delete().eq('id', data[key]));
      if (image) await removePhoto(image);
      await loadPurchases();
    }
  }
});

document.querySelector('[data-view="buy"]').addEventListener('click', loadPurchases);