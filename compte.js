// Mes commandes, paiement et compte
const ORDER_GROUPS = [
  ['current', 'En cours', 'bike', (o) => o.status === 'nouvelle'],
  ['due', 'À payer', 'wallet', (o) => owed(o) > 0],
  ['done', 'Terminées', 'circle-check', (o) => o.status !== 'nouvelle' && owed(o) === 0]
];
let orderGroup = '';
let openedOrder = '';
let claiming = null;

const claimText = (o) => (o.claim_sent === false
  ? `Tu paieras par ${METHODS[o.claim_method]}. Préviens-nous quand c'est envoyé.`
  : `Envoi ${METHODS[o.claim_method]} signalé. Norel doit confirmer.`);

function paymentPart(o) {
  const rest = o.total - o.amount_paid;
  if (o.status === 'annulée') return '';
  if (rest <= 0) return '<p class="balance balance-ok">Commande payée<strong>0 F à payer</strong></p>';
  const onDelivery = o.status === 'nouvelle' && o.pay_choice === 'livraison' && !o.claim_method;
  const canChooseDelivery = o.status === 'nouvelle' && !onDelivery && !(o.claim_method && o.claim_sent !== false);
  const pay = (method, label) => `<button type="button" class="btn-light" data-claim="${o.id}" data-method="${method}">${label}</button>`;
  return `<p class="balance ${o.status === 'livrée' ? 'balance-due' : ''}">Reste à payer<strong>${rest} F</strong></p>
    ${o.claim_method ? `<p class="claim">${claimText(o)}</p>` : ''}
    ${onDelivery ? '<p class="claim">Tu paieras à la livraison.</p>' : ''}
    ${!o.claim_method && o.claim_refused_at ? '<p class="claim refused">Norel n\'a pas reçu ton paiement. Vérifie le numéro et le montant, puis signale de nouveau ou écris-lui.</p>' : ''}
    <div class="actions">${o.claim_method && o.claim_sent === false
    ? pay(o.claim_method, "J'ai envoyé maintenant")
    : o.claim_method ? '' : pay('tmoney', 'Payer par TMoney') + pay('flooz', 'Payer par Flooz')}
    ${canChooseDelivery ? `<button type="button" class="btn-light" data-cod="${o.id}">Payer à la livraison</button>` : ''}</div>
    ${promisePart(o)}`;
}

function renderHistory() {
  const count = (test) => myOrders.filter(test).length;
  if (!orderGroup) orderGroup = ORDER_GROUPS.find(([, , , test]) => count(test))?.[0] ?? 'current';
  const [, , , test] = ORDER_GROUPS.find(([key]) => key === orderGroup);
  const debt = sum(myOrders, owed);
  const tiles = ORDER_GROUPS.map(([key, label, icon, match]) => `<button type="button" class="square square-${key}" data-group="${key}" aria-pressed="${key === orderGroup}">
    <i data-lucide="${icon}"></i><strong>${count(match)}</strong><span>${label}</span></button>`).join('');
  const cards = myOrders.filter(test).map((o) => `<details class="card order-fold" data-card="mine-${o.id}" ${String(o.id) === openedOrder ? 'open' : ''}>
    <summary>
      ${thumbOf(o.items.find((i) => i.photo) ?? {})}
      <span class="min-w-0 flex-1"><span class="block font-semibold">${shortDate(o.created_at)} à ${timeText(o.created_at)} - ${o.total} F</span><span class="block text-xs">${esc(itemsText(o))}</span></span>
      <span class="pill pill-${o.status}">${o.status === 'nouvelle' ? 'En attente' : STATUS_LABELS[o.status]}</span>
    </summary>
    <div class="space-y-2 pt-3">
      ${tracking(o)}
      ${o.status === 'nouvelle' && /^Retrait :/.test(o.room) && (settings.my_place || settings.my_gps)
    ? `<p class="text-sm">Où me trouver : ${esc(settings.my_place ?? '')} ${settings.my_gps ? `<a class="map-link" target="_blank" rel="noopener" href="${myMap()}">Voir sur la carte</a>` : ''}</p>` : ''}
      ${orderMap(o) ? `<p class="text-sm">Ta position est jointe. <a class="map-link" target="_blank" rel="noopener" href="${esc(orderMap(o))}">Voir sur la carte</a></p>` : ''}
      <ul class="text-sm">${o.items.map((i) => `<li class="flex justify-between"><span>${i.qty} x ${esc(i.name)}${esc(colorOf(i))}</span><span>${i.qty * i.price} F</span></li>`).join('')}</ul>
      ${paymentPart(o)}
      <button type="button" class="btn-light w-full" data-receipt="${o.id}">Mon reçu</button>
      ${o.status === 'nouvelle' ? `<div class="actions"><button type="button" class="btn" data-nudge="${o.id}">Relancer</button>
      <button type="button" class="btn-light" data-mypos="${o.id}">Envoyer ma position à Norel</button>
      <button type="button" class="btn-light" data-cancel="${o.id}">Annuler</button></div>` : ''}
    </div>
  </details>`).join('');
  $('historyList').innerHTML = `${debt ? `<p class="balance balance-due">Ta dette<strong>${debt} F</strong></p>` : ''}
    <p class="tap-hint">Touche une case pour voir la liste</p>
    <div class="squares">${tiles}</div>
    ${cards || '<p class="text-sm">Rien ici.</p>'}`;
  lucide.createIcons();
}

function openClaim(id, method) {
  claiming = { order: myOrders.find((o) => String(o.id) === id), method };
  const number = method === 'tmoney' ? settings.momo : settings.flooz;
  $('claimTitle').textContent = `Payer par ${METHODS[method]}`;
  $('claimInfo').innerHTML = `<p class="balance">À envoyer<strong>${claiming.order.total - claiming.order.amount_paid} F</strong></p>
    ${number ? `<p class="balance">${METHODS[method]}<button type="button" class="btn-light" data-copy="${esc(number)}">${esc(number)} - copier</button></p>` : '<p class="text-sm">Demande le numéro à Norel dans la discussion.</p>'}`;
  $('claimForm').reset();
  if (claiming.order.claim_method) $('claimForm').elements.sent.value = 'yes';
  $('claimDialog').showModal();
}

$('claimForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const sent = $('claimForm').elements.sent.value === 'yes';
  check(await db.rpc('notify_payment', {
    p_id: String(claiming.order.id), p_method: claiming.method, p_ref: $('claimRef').value, p_sent: sent
  }));
  $('claimDialog').close();
  await loadDebt();
  notify(sent ? 'Merci. Norel va vérifier.' : 'Noté. Reviens ici quand tu as envoyé.');
});

$('accountBtn').addEventListener('click', async (event) => {
  if (!user) return;
  event.preventDefault();
  const profile = check(await db.from('profiles').select('*').eq('id', user.id).maybeSingle()) ?? user.user_metadata ?? {};
  $('accountRoom').innerHTML = '<option value="">Aucune salle</option>' + rooms.map((r) => `<option>${esc(r)}</option>`).join('');
  if (profile.room && !rooms.includes(profile.room)) $('accountRoom').add(new Option(profile.room));
  $('accountMessage').classList.add('hidden');
  $('accountName').value = profile.first_name ?? '';
  $('accountRoom').value = profile.room ?? '';
  $('accountAddress').value = profile.address ?? '';
  $('accountPhone').value = profile.phone ?? '';
  $('accountEmail').value = user.email ?? '';
  $('accountPassword').value = '';
  $('accountCurrent').value = '';
  $('accountConfirm').value = '';
  $('accountDialog').showModal();
});

const accountError = (text) => {
  $('accountMessage').textContent = text;
  $('accountMessage').classList.remove('hidden');
  $('accountMessage').scrollIntoView({ block: 'nearest' });
};

$('accountForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('accountMessage').classList.add('hidden');
  const profile = {
    first_name: $('accountName').value.trim(),
    room: $('accountRoom').value || null,
    address: $('accountAddress').value.trim() || null,
    phone: $('accountPhone').value.trim() || null
  };
  // Le profil est enregistré d'abord : un mot de passe refusé ne fait pas perdre le numéro
  const saved = await db.from('profiles').upsert({ id: user.id, ...profile });
  if (saved.error) return accountError(`Profil non enregistré : ${saved.error.message}`);
  if (!isAdmin) {
    $('clientPhone').value = profile.phone ?? '';
    $('address').value = profile.address ?? '';
    setRoom(profile.room);
  }
  const email = $('accountEmail').value.trim();
  const password = $('accountPassword').value;
  if (password) {
    const current = $('accountCurrent').value;
    if (!current) return accountError('Profil enregistré. Pour le mot de passe, écris d\'abord l\'actuel.');
    if (password !== $('accountConfirm').value) return accountError('Les deux nouveaux mots de passe sont différents.');
    const { error } = await db.auth.signInWithPassword({ email: user.email, password: current });
    if (error) return accountError('Profil enregistré, mais le mot de passe actuel est incorrect.');
    if (await needsCode()) {
      const { data } = await db.auth.mfa.listFactors();
      const code = prompt('Code de ton application de sécurité');
      const verified = await db.auth.mfa.challengeAndVerify({ factorId: data.totp[0].id, code: String(code ?? '').trim() });
      if (verified.error) return accountError('Code refusé, mot de passe inchangé.');
    }
  }
  const changes = { ...(email !== user.email ? { email } : {}), ...(password ? { password } : {}) };
  if (Object.keys(changes).length) {
    const { error } = await db.auth.updateUser(changes, { emailRedirectTo: new URL('index.html', location.href).href });
    if (error) return accountError(`Profil enregistré, mais : ${error.message}`);
  }
  $('accountDialog').close();
  if (!isAdmin) await refreshSession();
  notify(changes.email ? 'Ouvre ta boîte mail pour confirmer le nouvel email.' : 'Compte mis à jour.');
});

$('logoutBtn').addEventListener('click', async () => {
  await db.auth.signOut();
  location.reload();
});

// Notifications : lu ou non lu, et ouverture du détail
function flash(selector) {
  const element = document.querySelector(selector);
  if (!element) return;
  if (element.tagName === 'DETAILS') element.open = true;
  element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  animate(element, 'flash');
}

function markRead(ids) {
  ids.forEach((id) => seen.add(id));
  localStorage.setItem('seen', JSON.stringify([...seen].slice(-300)));
  showNotices();
}

async function openNotice(notice) {
  markRead([notice.id]);
  $('bellDialog').close();
  const { go, target } = notice;
  if (isAdmin) {
    showAdmin(true);
    document.querySelector(`[data-view="${go}"]`).click();
    if (go === 'orders') {
      section = orders.find((o) => String(o.id) === target)?.section ?? section;
      filter = 'all';
      document.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.filter === filter));
      renderAdmin();
    }
    if (go === 'requests') await loadRequests();
    flash(`[data-card="${go}-${target}"]`);
  } else if (go === 'mine') {
    openedOrder = target;
    const order = myOrders.find((o) => String(o.id) === target);
    orderGroup = ORDER_GROUPS.find(([, , , test]) => test(order))[0];
    renderHistory();
    $('ordersDialog').showModal();
    flash(`[data-card="mine-${target}"]`);
  } else if (go === 'product') {
    const product = products.find((p) => String(p.id) === target);
    showTab(product.category);
    flash(`#list-catalog [data-id="${target}"]`);
    await db.from('stock_alerts').delete().eq('product_id', target);
  } else if (go === 'chat') {
    $('chat').classList.remove('hidden');
    $('chatLog').scrollTop = $('chatLog').scrollHeight;
  } else if (go === 'services') {
    showTab('services');
    await loadRequests();
    flash(`[data-card="services-${target}"]`);
  }
}

document.addEventListener('click', async (event) => {
  const data = event.target.closest('button')?.dataset;
  if (!data) return;
  if (data.group) {
    orderGroup = data.group;
    openedOrder = '';
    renderHistory();
  }
  if (data.claim) openClaim(data.claim, data.method);
  if (data.read) markRead([data.read]);
  if ('readall' in data) markRead(notices.map((n) => n.id));
  if (data.open) await openNotice(notices.find((n) => n.id === data.open));
  if (data.debtRemind) {
    const list = orders.filter((o) => o.user_id === data.debtRemind && owed(o) > 0);
    check(await db.from('announcements').insert({
      body: `Rappel : il te reste ${sum(list, owed)} F à payer. Merci.`, user_id: data.debtRemind, tone: 'bad', section: list[0].section
    }));
    notify('Rappel envoyé.');
  }
  if (data.choosePayment === '') {
    $('doneDialog').close();
    orderGroup = 'current';
    renderHistory();
    $('ordersDialog').showModal();
  }
});

document.addEventListener('change', (event) => {
  if (!('reveal' in event.target.dataset)) return;
  const type = event.target.checked ? 'text' : 'password';
  event.target.closest('form').querySelectorAll('[autocomplete$="password"]').forEach((input) => { input.type = type; });
});