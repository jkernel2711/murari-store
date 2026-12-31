/* Customers, Katha (customer detail), Payments, Monthly Bills */

/* ================= CUSTOMERS ================= */
ROUTES.customers = async function () {
  await refreshCustomers();
  const F = S.cf || (S.cf = { q: '', route: '', dues: false, inactive: false });
  view.innerHTML = `
  <div class="page-h"><div><h1>Customers</h1><p id="cinfo"></p></div><div class="toolbar"><button class="btn primary" id="newc">+ New customer</button></div></div>
  <div class="card" style="margin-bottom:14px"><div class="toolbar"><input class="in sm" id="cq" placeholder="Search name, phone, address…" style="width:260px" value="${esc(F.q)}">
    <select class="in sm" id="cr"><option value="">All routes</option>${[...new Set(S.customers.map(c => c.route).filter(Boolean))].map(r => `<option ${F.route === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
    <label class="chip ${F.dues ? 'on' : ''}" id="cd"><input type="checkbox" hidden>With dues only</label><label class="chip ${F.inactive ? 'on' : ''}" id="ci">Show inactive</label></div></div>
  <div class="tw"><table class="t"><thead><tr><th>Customer</th><th>Route</th><th>Standing orders</th><th class="r">Balance</th><th>Last payment</th><th></th></tr></thead><tbody id="cb"></tbody></table></div>`;
  const draw = () => {
    const q = F.q.toLowerCase();
    const l = S.customers.filter(c => (F.inactive || c.active) && (!F.route || c.route === F.route) && (!F.dues || c.balance > 0.5) && (!q || (c.name + ' ' + c.phone + ' ' + c.address).toLowerCase().includes(q)));
    $('#cinfo').textContent = `${l.length} customers · ${money(l.reduce((s, c) => s + Math.max(0, c.balance), 0))} outstanding`;
    $('#cb').innerHTML = l.map(c => `<tr class="click" data-id="${c.id}"><td><div style="display:flex;gap:12px;align-items:center">${avatar(c.name)}<div><b>${esc(c.name)}</b>${c.active ? '' : ' <span class="tag">inactive</span>'}${c.pause_to && c.pause_to >= todayISO() ? ' <span class="tag b">paused</span>' : ''}<br><small class="muted">${esc(c.phone || '')}</small></div></div></td><td>${esc(c.route || '-')}</td><td>${c.standing_count ? c.standing_count + ' item' + (c.standing_count > 1 ? 's' : '') : '<span class="muted">none</span>'}</td>
      <td class="r"><b class="${c.balance > 0.5 ? 'neg' : c.balance < -0.5 ? 'pos' : ''}">${money(c.balance)}</b></td><td>${c.last_payment ? fmtDate(c.last_payment) : '<span class="muted">-</span>'}</td><td class="r"><span class="btn sm">Open Katha</span></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No customers found</td></tr>';
  };
  $('#cq').oninput = e => { F.q = e.target.value; draw(); };
  $('#cr').onchange = e => { F.route = e.target.value; draw(); };
  $('#cd').onclick = e => { e.preventDefault(); F.dues = !F.dues; e.currentTarget.classList.toggle('on', F.dues); draw(); };
  $('#ci').onclick = e => { F.inactive = !F.inactive; e.currentTarget.classList.toggle('on', F.inactive); draw(); };
  $('#cb').onclick = e => { const r = e.target.closest('tr[data-id]'); if (r) location.hash = '#/c/' + r.dataset.id; };
  $('#newc').onclick = () => customerForm(null, id => { location.hash = '#/c/' + id; });
  draw();
};

function customerForm(c, done) {
  c = c || { name: '', phone: '', address: '', route: '', seq: 0, active: 1, notes: '', pause_from: '', pause_to: '', credit_limit: 0 };
  const routes = [...new Set(S.customers.map(x => x.route).filter(Boolean))];
  const m = openModal(mhead(c.id ? 'Edit customer' : 'New customer') + `<form id="cf"><div class="fg">
    <div class="full"><label class="f">Name *</label><input class="in" name="name" required value="${esc(c.name)}"></div>
    <div><label class="f">Phone / WhatsApp</label><input class="in" name="phone" value="${esc(c.phone)}" inputmode="tel"></div>
    <div><label class="f">Route / area</label><input class="in" name="route" list="rts" value="${esc(c.route)}"><datalist id="rts">${routes.map(r => `<option>${esc(r)}`).join('')}</datalist></div>
    <div class="full"><label class="f">Address</label><input class="in" name="address" value="${esc(c.address)}"></div>
    <div><label class="f">Stop # on route</label><input class="in" type="number" name="seq" value="${c.seq || 0}"></div>
    <div><label class="f">Credit limit ₹ (0 = none)</label><input class="in" type="number" name="credit_limit" value="${c.credit_limit || 0}"></div>
    <div><label class="f">Pause deliveries from</label><input class="in" type="date" name="pause_from" value="${c.pause_from || ''}"></div>
    <div><label class="f">…until</label><input class="in" type="date" name="pause_to" value="${c.pause_to || ''}"></div>
    <div class="full"><label class="f">Delivery notes</label><input class="in" name="notes" value="${esc(c.notes)}" placeholder="e.g. leave at gate, ring twice"></div>
    <div class="full"><label><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Active customer</label></div></div>
    <div class="mf"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`);
  $('#cf', m).onsubmit = safe(async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const body = { name: f.get('name'), phone: f.get('phone'), address: f.get('address'), route: f.get('route'), seq: +f.get('seq') || 0, credit_limit: +f.get('credit_limit') || 0, notes: f.get('notes'), pause_from: f.get('pause_from') || null, pause_to: f.get('pause_to') || null, active: f.get('active') ? 1 : 0 };
    const r = c.id ? await api('/api/customers/' + c.id, { method: 'PUT', body }) : await api('/api/customers', { body });
    await refreshCustomers(); m.close(); toast('Saved', 'ok'); done && done(c.id || r.id);
  });
}

/* ================= KATHA (customer detail) ================= */
ROUTES.c = async function (id) {
  id = +id;
  const K = S.k && S.k.id === id ? S.k : (S.k = { id, tab: 'katha', month: curMonth() });
  const cu = await api('/api/customers/' + id);
  view.innerHTML = `
  <div class="cust-h"><div><a href="#/customers" class="muted" style="text-decoration:none">‹ All customers</a><div style="display:flex;gap:14px;align-items:center;margin-top:6px">${avatar(cu.name, 54)}<h1>${esc(cu.name)} ${cu.active ? '' : '<span class="tag">inactive</span>'}</h1>
    </h1></div><p class="muted">${esc(cu.phone || 'no phone')} · ${esc(cu.address || 'no address')}${cu.route ? ' · ' + esc(cu.route) : ''}</p>
    ${cu.pause_from && cu.pause_to ? `<span class="tag b">Deliveries paused ${fmtDate(cu.pause_from)} – ${fmtDate(cu.pause_to)}</span>` : ''}${cu.notes ? ` <span class="tag y">📝 ${esc(cu.notes)}</span>` : ''}
    <div class="toolbar" style="margin-top:12px"><button class="btn primary" id="kpay">💰 Record payment</button><button class="btn" id="kadj">± Adjustment</button><button class="btn" id="kbill">📄 Monthly bill</button><button class="btn" id="kedit">Edit profile</button></div></div>
    <div class="bal-card"><small>${cu.balance < -0.005 ? 'Advance paid' : 'Outstanding balance'}</small><div class="v">${money(Math.abs(cu.balance))}</div><small>${cu.credit_limit > 0 ? 'Credit limit ' + money(cu.credit_limit) : 'No credit limit'}</small></div></div>
  <div class="tabs" id="kt">${[['katha', '📒 Katha'], ['standing', '🔁 Standing orders'], ['prices', '🏷 Special prices']].map(([k, l]) => `<button data-t="${k}" class="${K.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="kb"></div>`;
  $('#kt').onclick = e => { const b = e.target.closest('button'); if (b) { K.tab = b.dataset.t; $$('#kt button').forEach(x => x.classList.toggle('on', x === b)); tab(); } };
  $('#kedit').onclick = () => customerForm(cu, () => route());
  $('#kpay').onclick = () => paymentModal(cu, () => route());
  $('#kbill').onclick = () => showStatement(id, K.month);
  $('#kadj').onclick = () => {
    const m = openModal(mhead('Adjustment') + `<p class="muted">Use for corrections: a refund, a price fix, an old balance carried from the notebook. It stays visible on the Katha.</p>
    <div class="fg"><div><label class="f">Type</label><select class="in" id="at"><option value="1">Add to what they owe (+)</option><option value="-1">Reduce what they owe (−)</option></select></div><div><label class="f">Amount ₹</label><input class="in" type="number" step="any" id="aa"></div>
    <div><label class="f">Date</label><input class="in" type="date" id="ad" value="${todayISO()}"></div><div class="full"><label class="f">Reason</label><input class="in" id="an" placeholder="e.g. Opening balance from notebook"></div></div>
    <div class="mf"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="as">Save</button></div>`);
    $('#as', m).onclick = safe(async () => { const a = +$('#aa', m).value; if (!a) throw new Error('Enter an amount'); await api('/api/adjustments', { body: { customer_id: id, amount: a * +$('#at', m).value, date: $('#ad', m).value, note: $('#an', m).value } }); await refreshCustomers(); m.close(); toast('Adjustment saved', 'ok'); route(); });
  };
  const kb = $('#kb');
  function tab() { ({ katha: tabKatha, standing: tabStanding, prices: tabPrices })[K.tab](); }

  async function tabKatha() {
    const L = await api(`/api/customers/${id}/ledger?month=${K.month}`);
    const byDay = {};
    L.rows.filter(r => r.kind === 'delivery').forEach(r => { (byDay[r.date] ||= {})[r.slot] = byDay[r.date][r.slot] || { amt: 0, sk: false, n: 0 }; const s = byDay[r.date][r.slot]; if (r.status === 'skipped') s.sk = true; else { s.amt += r.amount; s.n++; } });
    const first = new Date(K.month + '-01T00:00'), days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(), off = (first.getDay() + 6) % 7;
    let cal = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="h">${d}</div>`).join('') + '<div class="c out"></div>'.repeat(off);
    for (let d = 1; d <= days; d++) {
      const ds = `${K.month}-${String(d).padStart(2, '0')}`, x = byDay[ds] || {};
      const mk = (s, l) => !s ? '' : s.sk ? `<span class="m sk">${l} skipped</span>` : `<span class="m ok">${l} ${money(s.amt)}</span>`;
      cal += `<div class="c"><b>${d}</b>${mk(x.morning, 'M')}${mk(x.evening, 'E')}</div>`;
    }
    const debit = L.rows.reduce((s, r) => s + Math.max(0, r.amount), 0), credit = L.rows.reduce((s, r) => s - Math.min(0, r.amount), 0);
    const desc = r => r.kind === 'delivery' ? (r.status === 'skipped' ? `${SLOT[r.slot]} · <span class="muted">skipped</span>` : `${SLOT[r.slot]} · ${esc(r.item)} ${qf(r.qty)} ${esc(r.unit)} @ ${money(r.price)}`) : r.kind === 'sale' ? '🏪 ' + esc(r.note) : r.kind === 'payment' ? `💰 Payment (${esc((r.mode || '').toUpperCase())})${r.note ? ' · ' + esc(r.note) : ''}` : '± ' + esc(r.note);
    kb.innerHTML = `
    <div class="toolbar" style="margin-bottom:12px"><button class="btn" id="pm">‹</button><b style="min-width:150px;text-align:center;font-size:17px">${monthLabel(K.month)}</b><button class="btn" id="nm">›</button></div>
    <div class="sum-cards"><div class="card"><div class="l">Opening</div><div class="v">${money(L.opening)}</div></div><div class="card"><div class="l">Purchases</div><div class="v">${money(debit)}</div></div><div class="card"><div class="l">Paid</div><div class="v pos">${money(credit)}</div></div><div class="card"><div class="l">Closing</div><div class="v">${money(L.opening + debit - credit)}</div></div></div>
    <div class="grid g2" style="grid-template-columns:minmax(300px,1fr) minmax(340px,1.5fr);align-items:start"><div class="card"><h3>Delivery calendar</h3><div class="cal">${cal}</div></div>
    <div class="tw" style="max-height:620px"><table class="t" data-nosort><thead><tr><th>Date</th><th>Details</th><th class="r">Debit</th><th class="r">Credit</th><th class="r">Balance</th><th></th></tr></thead><tbody>
      <tr><td colspan="4" class="muted">Opening balance</td><td class="r"><b>${money(L.opening)}</b></td><td></td></tr>
      ${L.rows.filter(r => !(r.kind === 'delivery' && r.status === 'skipped' && false)).map(r => `<tr><td class="nowrap">${fmtDate(r.date)}</td><td>${desc(r)}</td><td class="r">${r.amount > 0 ? money(r.amount) : ''}</td><td class="r pos">${r.amount < 0 ? money(-r.amount) : ''}</td><td class="r"><b>${money(r.balance)}</b></td><td class="nowrap">${r.kind === 'delivery' ? `<button class="btn sm" data-ed="${r.date}|${r.slot}" data-tip="Change this delivery">✎</button>` : ''}${r.kind === 'payment' || r.kind === 'adjust' ? `<button class="btn sm danger" data-v="${r.id}">✕</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Nothing this month</td></tr>'}
    </tbody></table></div></div>`;
    $('#pm').onclick = () => { K.month = addMonths(K.month, -1); tabKatha(); }; $('#nm').onclick = () => { K.month = addMonths(K.month, 1); tabKatha(); };
    kb.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { const [date, slot] = b.dataset.ed.split('|'); S.t = { date, slot, route: '', q: '' }; location.hash = '#/today'; });
    kb.querySelectorAll('[data-v]').forEach(b => b.onclick = safe(async () => { if (!confirm('Remove this entry? It will be marked void.')) return; await api(`/api/ledger/${b.dataset.v}/void`, { body: {} }); await refreshCustomers(); toast('Removed', 'ok'); route(); }));
  }

  function tabStanding() {
    let list = cu.standing.map(s => ({ product_id: s.product_id, slot: s.slot, qty: s.qty, days: s.days, every: s.every, start: s.start }));
    const D = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const draw = () => {
      kb.innerHTML = `<div class="card"><h3>What gets delivered, and when</h3><p class="muted" style="margin-top:0">These pre-fill the Deliveries sheet every day. Change a single day from the Deliveries screen.</p>
      ${list.map((s, k) => `<div class="srow"><select class="in" data-f="product_id" data-k="${k}">${S.products.filter(p => p.active || p.id === s.product_id).map(p => `<option value="${p.id}" ${p.id === s.product_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <select class="in" data-f="slot" data-k="${k}"><option value="morning" ${s.slot === 'morning' ? 'selected' : ''}>☀ Morning</option><option value="evening" ${s.slot === 'evening' ? 'selected' : ''}>🌙 Evening</option></select>
        <input class="in" type="number" step="any" min="0" data-f="qty" data-k="${k}" value="${s.qty}" title="Quantity">
        <div class="days">${D.map((d, i) => `<button type="button" data-day="${i}" data-k="${k}" class="${s.days.includes(i) ? 'on' : ''}">${d}</button>`).join('')}</div>
        <div title="Every N days" style="white-space:nowrap">every <input class="in sm" type="number" min="1" style="width:56px" data-f="every" data-k="${k}" value="${s.every}"> d</div><button class="x" data-rm="${k}">✕</button></div>`).join('') || '<div class="empty">No standing orders yet.</div>'}
      <div class="mf" style="justify-content:space-between"><button class="btn" id="sa">+ Add item</button><button class="btn primary" id="ss">Save standing orders</button></div></div>`;
    };
    draw();
    kb.onchange = e => { const t = e.target, k = t.dataset.k; if (k === undefined) return; const f = t.dataset.f; list[k][f] = ['qty', 'every', 'product_id'].includes(f) ? +t.value : t.value; if (f === 'every') list[k].start = todayISO(); };
    kb.onclick = safe(async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.day !== undefined) { const s = list[b.dataset.k], d = b.dataset.day; s.days = s.days.includes(d) ? s.days.replace(d, '') : (s.days + d).split('').sort().join(''); if (!s.days) s.days = d; draw(); }
      else if (b.dataset.rm !== undefined) { list.splice(+b.dataset.rm, 1); draw(); }
      else if (b.id === 'sa') { const p = S.products.find(x => x.active && x.category === 'Farm Milk') || S.products.find(x => x.active); list.push({ product_id: p.id, slot: 'morning', qty: 1, days: '0123456', every: 1, start: '2000-01-01' }); draw(); }
      else if (b.id === 'ss') { await api(`/api/customers/${id}/standing`, { method: 'PUT', body: list.filter(s => s.qty > 0) }); await refreshCustomers(); toast('Standing orders saved', 'ok'); }
    });
  }

  function tabPrices() {
    let list = cu.prices.map(p => ({ product_id: p.product_id, price: p.price }));
    const draw = () => {
      kb.innerHTML = `<div class="card"><h3>Special prices for ${esc(cu.name)}</h3><p class="muted" style="margin-top:0">Use when this customer gets a different rate than the shop price. Applied to future deliveries and bills (old bills keep their price).</p>
      ${list.map((s, k) => { const p = S.products.find(x => x.id === s.product_id); return `<div class="srow" style="grid-template-columns:2fr 1fr auto"><select class="in" data-f="product_id" data-k="${k}">${S.products.filter(x => x.active).map(x => `<option value="${x.id}" ${x.id === s.product_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><div>₹ <input class="in sm" type="number" step="any" data-f="price" data-k="${k}" value="${s.price}" style="width:90px"> <small class="muted">shop ${money(p ? p.price : 0)}</small></div><button class="x" data-rm="${k}">✕</button></div>`; }).join('') || '<div class="empty">Uses normal shop prices.</div>'}
      <div class="mf" style="justify-content:space-between"><button class="btn" id="pa">+ Add price</button><button class="btn primary" id="ps2">Save prices</button></div></div>`;
    };
    draw();
    kb.onchange = e => { const t = e.target, k = t.dataset.k; if (k === undefined) return; list[k][t.dataset.f] = +t.value; if (t.dataset.f === 'product_id') draw(); };
    kb.onclick = safe(async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.rm !== undefined) { list.splice(+b.dataset.rm, 1); draw(); }
      else if (b.id === 'pa') { const used = new Set(list.map(x => x.product_id)); const p = S.products.find(x => x.active && !used.has(x.id)); if (p) { list.push({ product_id: p.id, price: p.price }); draw(); } }
      else if (b.id === 'ps2') { await api(`/api/customers/${id}/prices`, { method: 'PUT', body: list }); toast('Prices saved', 'ok'); }
    });
  }
  tab();
};

/* ================= PAYMENT MODAL / PAGE ================= */
function paymentModal(cu, done) {
  const bal = cu.balance || 0;
  const m = openModal(mhead('Record payment') + `<div class="banner" style="margin-bottom:12px"><span><b>${esc(cu.name)}</b></span><span>Owes <b>${money(bal)}</b></span></div>
    <div class="fg"><div class="full"><label class="f">Amount received ₹</label><input class="in" id="pa" type="number" step="any" style="font-size:22px;font-weight:700" placeholder="0">
    <div class="chips" style="margin-top:8px">${bal > 0 ? `<span class="chip" data-a="${bal}">Full ${money(bal)}</span>` : ''}${[500, 1000, 2000].map(a => `<span class="chip" data-a="${a}">${money(a)}</span>`).join('')}</div></div>
    <div><label class="f">Mode</label><div class="seg" id="pmode"><button type="button" data-m="cash" class="on">💵 Cash</button><button type="button" data-m="upi">📱 UPI</button><button type="button" data-m="other">Other</button></div></div>
    <div><label class="f">Date</label><input class="in" type="date" id="pd2" value="${todayISO()}"></div><div class="full"><label class="f">Note (optional)</label><input class="in" id="pn" placeholder="e.g. paid for October"></div></div>
    <div class="mf"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="psv">Save payment</button></div>`);
  let mode = 'cash';
  m.addEventListener('click', e => { const c = e.target.closest('[data-a]'); if (c) $('#pa', m).value = c.dataset.a; const b = e.target.closest('#pmode button'); if (b) { mode = b.dataset.m; $$('#pmode button', m).forEach(x => x.classList.toggle('on', x === b)); } });
  $('#psv', m).onclick = safe(async () => {
    const amount = +$('#pa', m).value; if (!(amount > 0)) throw new Error('Enter the amount received');
    const r = await api('/api/payments', { body: { customer_id: cu.id, amount, mode, date: $('#pd2', m).value, note: $('#pn', m).value } });
    await refreshCustomers(); m.close();
    const rc = `<div class="rc"><h3>${esc(S.settings.shop_name)}</h3><div class="c">PAYMENT RECEIPT</div><hr><div class="row"><span>${fmtDateY($('#pd2', m).value)}</span><span>${esc(mode.toUpperCase())}</span></div><div>Received from: <b>${esc(cu.name)}</b></div><div class="row tot"><span>Amount</span><span>${money(amount)}</span></div><hr><div class="row"><span>Balance now</span><span>${money(r.balance)}</span></div><hr><div class="c">${esc(S.settings.bill_footer || 'Thank you!')}</div></div>`;
    const m2 = openModal(`<div class="okmark">✓</div><h2 style="text-align:center;margin-bottom:14px">Payment saved</h2><div class="rc-box">${rc}</div><div class="mf"><button class="btn" data-close>Done</button>${cu.phone ? `<a class="btn" target="_blank" href="${waLink(cu.phone, `Received ${money(amount)} from ${cu.name}. Balance now ${money(r.balance)}. Thank you! - ${S.settings.shop_name}`)}">WhatsApp</a>` : ''}<button class="btn primary" id="rp">🖨 Print</button></div>`);
    $('#rp', m2).onclick = () => printHTML(rc, true); m2.addEventListener('click', e => { if (e.target.closest('[data-close]')) done && done(); });
    toast('Payment saved', 'ok');
  });
}

ROUTES.payments = async function () {
  await refreshCustomers();
  const list = await api('/api/payments?limit=60');
  const tot = list.filter(p => p.date === todayISO()).reduce((s, p) => s - p.amount, 0);
  view.innerHTML = `<div class="page-h"><div><h1>Payments</h1><p>Money received on customer Kathas. Collected today: <b>${money(tot)}</b></p></div></div>
  <div class="grid" style="grid-template-columns:minmax(300px,380px) 1fr;align-items:start">
    <div class="card"><h3>Who paid?</h3><div id="pk"></div><div id="pinfo" class="muted" style="margin-top:12px">Search a customer to see what they owe, then record the payment.</div>
    <div class="mf" style="justify-content:flex-start"><div id="dueList" style="width:100%"></div></div></div>
    <div><h3 style="margin:0 0 8px">Recent payments</h3><div class="tw"><table class="t"><thead><tr><th>Date</th><th>Customer</th><th>Mode</th><th class="r">Amount</th><th></th></tr></thead><tbody>${list.map(p => `<tr><td>${fmtDate(p.date)}</td><td><a href="#/c/${p.customer_id}" style="color:inherit"><b>${esc(p.customer_name)}</b></a>${p.note ? `<br><small class="muted">${esc(p.note)}</small>` : ''}</td><td><span class="tag ${p.mode === 'upi' ? 'b' : 'g'}">${esc((p.mode || '').toUpperCase())}</span></td><td class="r"><b class="pos">${money(-p.amount)}</b></td><td class="r"><button class="btn sm danger" data-v="${p.id}">Void</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No payments yet</td></tr>'}</tbody></table></div></div></div>`;
  custPicker($('#pk'), { onPick: c => { if (!c) return; paymentModal({ ...c }, () => route()); } }).focus();
  const dues = S.customers.filter(c => c.balance > 0.5).sort((a, b) => b.balance - a.balance).slice(0, 8);
  $('#dueList').innerHTML = `<b class="muted" style="font-size:12px;text-transform:uppercase">Biggest dues — tap to collect</b>` + dues.map(c => `<div class="lrow click" data-id="${c.id}"><span>${esc(c.name)}</span><b class="neg">${money(c.balance)}</b></div>`).join('');
  $('#dueList').onclick = e => { const r = e.target.closest('[data-id]'); if (r) paymentModal({ ...S.customers.find(c => c.id == r.dataset.id) }, () => route()); };
  view.querySelectorAll('[data-v]').forEach(b => b.onclick = safe(async () => { if (!confirm('Void this payment? The balance will go back up.')) return; await api(`/api/ledger/${b.dataset.v}/void`, { body: {} }); toast('Payment voided', 'ok'); route(); }));
};

/* ================= MONTHLY BILLS ================= */
async function showStatement(cid, month) {
  const d = await api(`/api/statement/${cid}/${month}`);
  const r = { prev: d.prev_balance, charges: d.charges, credits: d.credits, due: d.due };
  const m = openModal(mhead(`Bill — ${esc(d.customer.name)}`) + `<div class="statement-box">${statementHTML(d)}</div>
    <div class="mf"><button class="btn ghost" data-close>Close</button>${d.customer.phone ? `<a class="btn" target="_blank" href="${waLink(d.customer.phone, billMessage(d.customer.name, month, r))}">📲 WhatsApp</a>` : ''}<button class="btn" id="pyb">💰 Record payment</button><button class="btn primary" id="prb">🖨 Print / Save PDF</button></div>`, { wide: true });
  $('#prb', m).onclick = () => printHTML(statementHTML(d));
  $('#pyb', m).onclick = () => { m.close(); paymentModal({ ...(S.customers.find(c => c.id === cid)) }, () => route()); };
}

ROUTES.bills = async function () {
  const B = S.b || (S.b = { month: addMonths(curMonth(), 0) });
  const load = async () => {
    const d = await api('/api/bills?month=' + B.month);
    const due = d.rows.reduce((s, r) => s + Math.max(0, r.due), 0), ch = d.rows.reduce((s, r) => s + r.charges, 0), cr = d.rows.reduce((s, r) => s + r.credits, 0);
    view.innerHTML = `<div class="page-h"><div><h1>Monthly bills</h1><p>Every delivery, shop credit purchase and payment, rolled into one bill per customer.</p></div>
      <div class="toolbar"><button class="btn" id="pm">‹</button><b style="min-width:140px;text-align:center;font-size:17px">${monthLabel(B.month)}</b><button class="btn" id="nm">›</button></div></div>
    <div class="sum-cards"><div class="card"><div class="l">Bills</div><div class="v">${d.rows.length}</div></div><div class="card"><div class="l">Billed this month</div><div class="v">${money(ch)}</div></div><div class="card"><div class="l">Received</div><div class="v pos">${money(cr)}</div></div><div class="card"><div class="l">Total to collect</div><div class="v neg">${money(due)}</div></div>
      <div class="card" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn primary" id="gen">⚡ Generate all bills</button><button class="btn" id="pall">🖨 Print all</button>${d.locked ? '<button class="btn" id="unl">🔓 Unlock month</button>' : '<button class="btn" id="lck">🔒 Lock month</button>'}</div></div>
    ${d.locked ? '<div class="banner"><span>🔒 <b>' + monthLabel(B.month) + ' is locked.</b> Bills are final: no entries can be added or changed in this month. Fix mistakes with an adjustment in the current month.</span></div>' : ''}
    <div class="tw"><table class="t"><thead><tr><th>Customer</th><th>Route</th><th class="r">Previous</th><th class="r">This month</th><th class="r">Paid</th><th class="r">Amount due</th><th>Status</th><th></th></tr></thead><tbody>
    ${d.rows.map(r => `<tr><td><b>${esc(r.name)}</b>${r.skipped ? ` <span class="tag">${r.skipped} skipped</span>` : ''}</td><td>${esc(r.route || '')}</td><td class="r">${money(r.prev)}</td><td class="r">${money(r.charges)}</td><td class="r pos">${money(r.credits)}</td><td class="r"><b class="${r.due > 0.5 ? 'neg' : ''}">${money(r.due)}</b></td><td>${r.due <= 0.5 ? '<span class="tag g">Settled</span>' : r.generated_at ? '<span class="tag y">Billed</span>' : '<span class="tag">Draft</span>'}</td>
      <td class="r nowrap"><button class="btn sm" data-v="${r.id}">View</button> ${r.phone ? `<a class="btn sm" target="_blank" href="${waLink(r.phone, billMessage(r.name, B.month, r))}">📲</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No activity in this month</td></tr>'}</tbody></table></div>`;
    $('#pm').onclick = () => { B.month = addMonths(B.month, -1); load(); }; $('#nm').onclick = () => { B.month = addMonths(B.month, 1); load(); };
    view.querySelectorAll('[data-v]').forEach(b => b.onclick = safe(() => showStatement(+b.dataset.v, B.month)));
    $('#gen').onclick = safe(async () => { const r = await api('/api/bills/generate', { body: { month: B.month } }); toast(`${r.count} bills generated · ${money(r.total_due)} to collect`, 'ok'); load(); });
    $('#pall').onclick = safe(async () => {
      const ids = d.rows.filter(r => r.charges > 0 || r.due > 0.5).map(r => r.id); if (!ids.length) throw new Error('Nothing to print');
      toast('Preparing ' + ids.length + ' bills…');
      const sts = await Promise.all(ids.map(i => api(`/api/statement/${i}/${B.month}`))); printHTML(sts.map(statementHTML).join(''));
    });
    const l = $('#lck'), u = $('#unl');
    if (l) l.onclick = safe(async () => { if (!confirm(`Lock ${monthLabel(B.month)}? Generates bills and stops any changes to this month.`)) return; await api('/api/bills/lock', { body: { month: B.month } }); toast('Month locked', 'ok'); load(); });
    if (u) u.onclick = safe(async () => { if (!confirm('Unlock this month so entries can be changed?')) return; await api('/api/bills/unlock', { body: { month: B.month } }); toast('Unlocked', 'ok'); load(); });
  };
  await load();
};
