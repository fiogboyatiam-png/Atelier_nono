const METHODS = { especes: 'Espèces', tmoney: 'TMoney', flooz: 'Flooz' };
const REQUEST_KINDS = { acheter: 'Acheter pour moi', chercher: 'Chercher un produit', autre: 'Autre service', vendre: 'Vendre ses articles' };
let requests = [];
let paying = null;

function openPayment(id, full) {
  paying = orders.find((o) => String(o.id) === id);
  const rest = paying.total - paying.amount_paid;
  $('payWho').textContent = `${paying.customer_name}, reste ${rest} F`;
  $('payAmount').max = rest;
  $('payAmount').value = full ? rest : '';
  $('payForm').elements.method.value = paying.claim_method ?? 'especes';
  $('payDialog').showModal();
}

function payState(o) {
  const rest = o.total - o.amount_paid;
  if (rest <= 0) return '<span class="pill pill-livrée">Payée</span>';
  if (o.claim_method) return `<span class="pill pill-due">${o.claim_sent === false ? `Paiera par ${METHODS[o.claim_method]}` : `Envoyé par ${METHODS[o.claim_method]}, à vérifier`}</span>`;
  return `<span class="pill pill-due">À payer : ${rest} F</span>`;
}

function askPayment(id) {
  const order = orders.find((o) => String(o.id) === id);
  if (order.total > order.amount_paid) openPayment(id, true);
  else notify('Livrée, et déjà payée.');
}

function renderAdminNotices() {
  const claims = orders.filter((o) => o.claim_method && o.amount_paid < o.total).map((o) => ({
    id: `claim-${o.id}-${o.claim_sent}`, go: 'orders', target: String(o.id), tone: 'bad',
    title: o.claim_sent === false ? `${o.customer_name} paiera par ${METHODS[o.claim_method]}` : `Paiement à vérifier : ${o.customer_name}`,
    body: `${METHODS[o.claim_method]}, ${o.total - o.amount_paid} F`
  }));
  const fresh = orders.filter((o) => o.status === 'nouvelle').map((o) => ({
    id: `new-${o.id}`, go: 'orders', target: String(o.id), tone: 'good', title: `Commande de ${o.customer_name} : ${o.total} F`, body: `${itemsText(o)} - ${o.recess_slot}`
  }));
  const asked = requests.filter((r) => r.status === 'nouvelle').map((r) => ({
    id: `request-${r.id}`, go: 'requests', target: String(r.id), tone: 'info', title: `Demande de ${r.name}`, body: r.body
  }));
  const written = [...new Map(chats.map((m) => [m.user_id, m])).values()].filter((m) => !m.from_admin).map((m) => ({
    id: `chat-${m.id}`, go: m.request_id ? 'requests' : 'messages', target: m.request_id ? String(m.request_id) : m.user_id, tone: 'info',
    title: `Message de ${accounts.find((x) => x.user_id === m.user_id)?.first_name || 'un client'}`, body: m.body
  }));
  notices = [...positionNotices(), ...claims, ...promiseNotices(), ...written, ...asked, ...fresh];
  showNotices();
}

$('logoInput').addEventListener('change', async () => {
  const file = $('logoInput').files[0];
  if (!file) return;
  const previous = settings.logo_url;
  check(await db.from('shop_settings').update({ logo_url: await uploadPhoto(file, 'logo') }).eq('id', true));
  await removePhoto(previous);
  $('logoInput').value = '';
  await loadSettings();
  lucide.createIcons();
  notify('Logo enregistré.');
});

// Échanges sous une demande, des deux côtés
function thread(r) {
  const lines = chats.filter((m) => m.request_id === r.id && m.user_id === r.user_id)
    .map((m) => `<p class="bubble ${m.from_admin === isAdmin ? 'mine' : ''}">${esc(m.body)}</p>`).join('');
  return `<div class="thread">${r.reply ? `<p class="bubble">${esc(r.reply)}</p>` : ''}${lines}</div>
    ${r.user_id ? `<form class="flex gap-2" data-talk-request="${r.id}">
      <input class="field" maxlength="300" placeholder="Répondre" aria-label="Répondre" required>
      <button class="btn">Envoyer</button></form>` : ''}`;
}

document.addEventListener('submit', async (event) => {
  const id = Number(event.target.dataset?.talkRequest);
  if (!id) return;
  event.preventDefault();
  const request = requests.find((r) => r.id === id);
  check(await db.from('chat_messages').insert({
    user_id: request.user_id, from_admin: isAdmin, request_id: id, body: event.target.querySelector('input').value.trim()
  }));
  event.target.reset();
  await loadChat();
  await loadRequests();
  notify('Réponse envoyée.');
});

async function loadRequests() {
  const { data, error } = await db.from('requests').select('*').order('created_at', { ascending: false });
  requests = error ? [] : data;
  if (isAdmin) renderPeople();
  const when = (r) => `<p class="text-xs">${shortDate(r.created_at)} - ${REQUEST_KINDS[r.kind]}</p>`;
  $('myRequests').innerHTML = user && !isAdmin ? requests.map((r) => `<article class="card space-y-1" data-card="services-${r.id}">
    <div class="flex justify-between gap-2">${when(r)}<span class="pill pill-nouvelle">${esc(r.status)}</span></div>
    <p class="whitespace-pre-line">${esc(r.body)}</p>
    ${thread(r)}
  </article>`).join('') : '';
  renderNotifications();
  if (!isAdmin) return;
  const waiting = requests.filter((r) => r.status === 'nouvelle').length;
  $('requestCount').textContent = waiting ? ` (${waiting})` : '';
  $('adminRequests').innerHTML = requests.map((r) => `<article class="card space-y-2" data-card="requests-${r.id}">
    <div class="flex justify-between gap-2"><p class="font-semibold">${esc(r.name)}</p><span class="pill pill-nouvelle">${esc(r.status)}</span></div>
    ${when(r)}
    <p class="whitespace-pre-line">${esc(r.body)}</p>
    ${r.budget ? `<p class="font-semibold">Budget : ${r.budget} F</p>` : ''}
    ${r.kind === 'vendre' ? `<button type="button" class="btn w-full" data-make-partner="${r.id}">Créer sa partie</button>` : ''}
    ${thread(r)}
    <p class="text-sm">${esc(phoneText(r.phone))}</p>
    ${contactLinks(r.phone, `Bonjour ${r.name}, c'est Norel, au sujet de ta demande : ${r.body}`)}
    <div class="actions small">
      <button type="button" class="btn" data-request="${r.id}" data-status="acceptée">Accepter</button>
      ${r.user_id ? '' : '<span class="text-xs">Sans compte : réponds par WhatsApp.</span>'}
      <button type="button" class="btn-light" data-request="${r.id}" data-status="terminée">Terminée</button>
      <button type="button" class="btn-light" data-request="${r.id}" data-status="refusée">Refuser</button>
      <button type="button" class="btn-light" data-unrequest="${r.id}">Supprimer</button>
    </div>
  </article>`).join('') || '<p>Aucune demande.</p>';
}

document.addEventListener('click', async (event) => {
  const data = event.target.closest('button')?.dataset;
  if (!data) return;
  if (data.makePartner) partnerFromRequest(Number(data.makePartner));
  if (data.full) openPayment(data.full, true);
  if (data.pay) openPayment(data.pay, false);
  if (data.noclaim && confirm('Tu n\'as rien reçu pour ce paiement ?')) {
    check(await db.from('orders').update({ claim_method: null, claim_ref: null, claim_refused_at: new Date().toISOString() }).eq('id', data.noclaim));
    await loadAdmin();
  }
  if (data.erase && confirm('Supprimer définitivement cette commande ? Elle ne comptera plus dans tes bilans.')) {
    check(await db.rpc('admin_delete_order', { p_id: data.erase }));
    await loadAdmin();
  }
  if (data.cleanup) {
    if (prompt(`${event.target.closest('button').textContent.trim()} : cette suppression est définitive. Écris SUPPRIMER pour confirmer.`) !== 'SUPPRIMER') return;
    const count = check(await db.rpc('admin_cleanup', { p_what: data.cleanup }));
    await loadAdmin();
    await loadRequests();
    notify(`${count} élément(s) supprimé(s).`);
  }
  if (data.request) {
    check(await db.from('requests').update({ status: data.status }).eq('id', data.request));
    await loadRequests();
  }
  if (data.unrequest && confirm('Supprimer cette demande ?')) {
    check(await db.from('requests').delete().eq('id', data.unrequest));
    await loadRequests();
  }
  if (data.tab === 'services' || data.choose === 'services' || data.view === 'requests') await loadRequests();
});

$('payForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const amount = Number($('payAmount').value);
  const method = $('payForm').elements.method.value;
  check(await db.from('orders').update({
    amount_paid: paying.amount_paid + amount,
    payments: [...(paying.payments ?? []), { amount, method, at: new Date().toISOString() }],
    claim_method: null,
    claim_ref: null
  }).eq('id', paying.id));
  $('payDialog').close();
  await loadAdmin();
  notify(`${amount} F reçus par ${METHODS[method]}.`);
});

// Un revendeur donne d'autres informations qu'un budget
function showRequestFields() {
  const selling = $('rKind').value === 'vendre';
  $('sellFields').classList.toggle('hidden', !selling);
  $('budgetField').classList.toggle('hidden', selling);
  $('rBodyLabel').textContent = selling ? 'Autre chose à nous dire (facultatif)' : 'Explique ta demande';
  $('rBody').required = !selling;
  $('rBody').maxLength = selling ? 120 : 500;
  for (const id of ['sBrand', 'sType', 'sCount']) $(id).required = selling;
}
$('rKind').addEventListener('change', showRequestFields);

function requestText() {
  if ($('rKind').value !== 'vendre') return $('rBody').value;
  return [
    `Marque : ${$('sBrand').value}`,
    `Vend : ${$('sType').value}`,
    `Articles à publier : ${$('sCount').value}`,
    $('sPrices').value && `Prix : ${$('sPrices').value}`,
    $('sStock').value && `Stock : ${$('sStock').value}`,
    `Sa propre partie : ${$('sOwn').checked ? 'oui' : 'non'}`,
    $('sOwn').checked && `Couleur : ${$('sColor').value}`,
    $('rBody').value && `Message : ${$('rBody').value}`
  ].filter(Boolean).join('\n').slice(0, 500);
}

// Depuis la demande, le formulaire du revendeur est déjà rempli
function partnerFromRequest(id) {
  const request = requests.find((r) => r.id === id);
  const line = (label) => request.body.split('\n').find((l) => l.startsWith(`${label} : `))?.slice(label.length + 3) ?? '';
  document.querySelector('[data-view="partners"]').click();
  resetPartnerForm();
  $('vName').value = line('Marque') || request.name;
  $('vPhone').value = request.phone;
  $('vColor').value = nearColor(line('Couleur'));
  renderSwatches();
  $('vOwn').checked = line('Sa propre partie') !== 'non';
  $('partnerForm').scrollIntoView({ behavior: 'smooth' });
}

function openRequest(kind) {
  if (kind) $('rKind').value = kind;
  showRequestFields();
  $('rName').value ||= $('firstName').value;
  $('rPhone').value ||= $('clientPhone').value;
  $('requestDialog').showModal();
}
$('requestBtn').addEventListener('click', () => openRequest());

$('requestForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  // La fenêtre WhatsApp doit s'ouvrir tout de suite, sinon l'iPhone la bloque
  if (event.submitter?.value === 'wa') {
    const text = `Bonjour, c'est ${$('rName').value}. Ma demande : ${requestText()}${$('rBudget').value && $('rKind').value !== 'vendre' ? ` (budget ${$('rBudget').value} F)` : ''}`;
    window.open(`https://wa.me/${shopNumber}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }
  check(await db.rpc('send_request', {
    p_name: $('rName').value,
    p_phone: $('rPhone').value,
    p_kind: $('rKind').value,
    p_body: requestText(),
    p_budget: $('rKind').value === 'vendre' ? null : Number($('rBudget').value) || null
  }));
  event.target.reset();
  $('requestDialog').close();
  await loadRequests();
  notify(user ? 'Demande envoyée. La réponse arrive dans Services.' : 'Demande envoyée. Norel te répond sur WhatsApp.');
});

$('adminBtn').addEventListener('click', loadRequests);
db.channel('requests')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'requests' }, async ({ eventType, new: row }) => {
    await loadRequests();
    if (isAdmin && eventType === 'INSERT') notify(`Nouvelle demande de ${row.name}`);
  })
  .subscribe();

db.channel('threads')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages' }, loadRequests)
  .subscribe();

// Lumière qui suit le doigt ou la souris
document.addEventListener('pointermove', ({ clientX, clientY }) => {
  document.documentElement.style.setProperty('--mx', `${clientX}px`);
  document.documentElement.style.setProperty('--my', `${clientY}px`);
}, { passive: true });