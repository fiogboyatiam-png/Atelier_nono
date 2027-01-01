const METHODS = { especes: 'Espèces', tmoney: 'TMoney', flooz: 'Flooz' };
const REQUEST_KINDS = { acheter: 'Acheter pour moi', chercher: 'Chercher un produit', autre: 'Autre service' };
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
    id: `chat-${m.id}`, go: 'messages', target: m.user_id, tone: 'info',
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

async function loadRequests() {
  const { data, error } = await db.from('requests').select('*').order('created_at', { ascending: false });
  requests = error ? [] : data;
  if (isAdmin) renderPeople();
  const when = (r) => `<p class="text-xs">${shortDate(r.created_at)} - ${REQUEST_KINDS[r.kind]}</p>`;
  $('myRequests').innerHTML = user && !isAdmin ? requests.map((r) => `<article class="card space-y-1" data-card="services-${r.id}">
    <div class="flex justify-between gap-2">${when(r)}<span class="pill pill-nouvelle">${esc(r.status)}</span></div>
    <p>${esc(r.body)}</p>
    ${r.reply ? `<p class="bubble">${esc(r.reply)}</p>` : ''}
  </article>`).join('') : '';
  renderNotifications();
  if (!isAdmin) return;
  const waiting = requests.filter((r) => r.status === 'nouvelle').length;
  $('requestCount').textContent = waiting ? ` (${waiting})` : '';
  $('adminRequests').innerHTML = requests.map((r) => `<article class="card space-y-2" data-card="requests-${r.id}">
    <div class="flex justify-between gap-2"><p class="font-semibold">${esc(r.name)}</p><span class="pill pill-nouvelle">${esc(r.status)}</span></div>
    ${when(r)}
    <p>${esc(r.body)}</p>
    ${r.budget ? `<p class="font-semibold">Budget : ${r.budget} F</p>` : ''}
    ${r.reply ? `<p class="bubble">${esc(r.reply)}</p>` : ''}
    <p class="text-sm">${esc(r.phone)}</p>
    ${contactLinks(r.phone, `Bonjour ${r.name}, c'est L'Atelier de Norel, au sujet de ta demande : ${r.body}`)}
    <div class="actions small">
      <button type="button" class="btn" data-request="${r.id}" data-status="acceptée">Accepter</button>
      <button type="button" class="btn-light" data-reply="${r.id}">Répondre</button>
      <button type="button" class="btn-light" data-request="${r.id}" data-status="terminée">Terminée</button>
      <button type="button" class="btn-light" data-request="${r.id}" data-status="refusée">Refuser</button>
      <button type="button" class="btn-light" data-unrequest="${r.id}">Supprimer</button>
    </div>
  </article>`).join('') || '<p>Aucune demande.</p>';
}

document.addEventListener('click', async (event) => {
  const data = event.target.closest('button')?.dataset;
  if (!data) return;
  if (data.full) openPayment(data.full, true);
  if (data.pay) openPayment(data.pay, false);
  if (data.noclaim && confirm('Tu n\'as rien reçu pour ce paiement ?')) {
    check(await db.from('orders').update({ claim_method: null, claim_ref: null, claim_refused_at: new Date().toISOString() }).eq('id', data.noclaim));
    await loadAdmin();
  }
  if (data.erase && confirm('Supprimer définitivement cette commande ?')) {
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
  if (data.reply) {
    const reply = prompt('Ta réponse (visible si la personne a un compte)');
    if (reply === null) return;
    check(await db.from('requests').update({ reply: reply.trim().slice(0, 300) || null }).eq('id', data.reply));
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

$('requestBtn').addEventListener('click', () => {
  $('rName').value ||= $('firstName').value;
  $('rPhone').value ||= $('clientPhone').value;
  $('requestDialog').showModal();
});

$('requestForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  // La fenêtre WhatsApp doit s'ouvrir tout de suite, sinon l'iPhone la bloque
  if (event.submitter?.value === 'wa') {
    const text = `Bonjour, c'est ${$('rName').value}. Ma demande : ${$('rBody').value}${$('rBudget').value ? ` (budget ${$('rBudget').value} F)` : ''}`;
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }
  check(await db.rpc('send_request', {
    p_name: $('rName').value,
    p_phone: $('rPhone').value,
    p_kind: $('rKind').value,
    p_body: $('rBody').value,
    p_budget: Number($('rBudget').value) || null
  }));
  event.target.reset();
  $('requestDialog').close();
  await loadRequests();
  notify('Demande envoyée. Norel te contacte bientôt.');
});

$('adminBtn').addEventListener('click', loadRequests);
db.channel('requests')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'requests' }, async ({ eventType, new: row }) => {
    await loadRequests();
    if (isAdmin && eventType === 'INSERT') notify(`Nouvelle demande de ${row.name}`);
  })
  .subscribe();

// Lumière qui suit le doigt ou la souris
document.addEventListener('pointermove', ({ clientX, clientY }) => {
  document.documentElement.style.setProperty('--mx', `${clientX}px`);
  document.documentElement.style.setProperty('--my', `${clientY}px`);
}, { passive: true });