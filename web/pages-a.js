/* Dashboard, Deliveries (Today), Counter (POS) */

/* ================= DASHBOARD ================= */
ROUTES.dash = async function () {
  const [d, out] = await Promise.all([api('/api/dashboard'), api('/api/reports/outstanding')]);
  const now = new Date(), h = now.getHours(), day = now.getDate();
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const slot = h < 14 ? 'morning' : 'evening', pg = d.progress[slot];
  const left = pg.total - pg.delivered - pg.skipped;
  const other = slot === 'morning' ? 'evening' : 'morning', po = d.progress[other], leftO = po.total - po.delivered - po.skipped;
  const max = Math.max(1, ...d.week.map(w => w.delivery + w.shop));
  const byName = n => S.customers.find(c => c.name === n);
  const overdue = out.rows.filter(r => r[6] + r[7] > 0.5).slice(0, 4);
  const remind = (c, bal) => waLink(c.phone, `Hello ${c.name}, a gentle reminder from ${S.settings.shop_name}: your balance of ${money(bal)} is pending. Please pay when convenient. Thank you!`);
  const att = [];
  if (left > 0) att.push(`<div class="attn"><div class="e y">${slot === 'morning' ? '☀' : '🌙'}</div><div class="tx"><b>${left} ${slot} deliver${left > 1 ? 'ies' : 'y'} left</b><small>${pg.delivered} done so far</small></div><a class="btn sm primary" href="#/today">Go</a></div>`);
  else if (pg.total) att.push(`<div class="attn"><div class="e g">✓</div><div class="tx"><b>${slot[0].toUpperCase() + slot.slice(1)} deliveries are all done</b><small>Nice work 🎉</small></div></div>`);
  if (leftO > 0 && slot === 'morning') att.push(`<div class="attn"><div class="e b">🌙</div><div class="tx"><b>${leftO} evening deliveries coming up</b></div></div>`);
  overdue.forEach(r => { const c = byName(r[0]); att.push(`<div class="attn"><div class="e r">⏰</div><div class="tx"><b>${esc(r[0])}</b><small>${money(r[6] + r[7])} unpaid for over 60 days · total ${money(r[3])}</small></div>${c && c.phone ? `<a class="btn sm" target="_blank" href="${remind(c, r[3])}">📲 Remind</a>` : ''}${c ? `<a class="btn sm" href="#/c/${c.id}">Open</a>` : ''}</div>`); });
  d.low.slice(0, 3).forEach(p => att.push(`<div class="attn"><div class="e y">📦</div><div class="tx"><b>${esc(p.name)} is running low</b><small>Only ${qf(p.stock)} ${esc(p.unit)} left</small></div><a class="btn sm" href="#/products">Restock</a></div>`));
  if (day >= 26) att.push(`<div class="attn"><div class="e b">📄</div><div class="tx"><b>Month end is near</b><small>Generate and send this month's bills</small></div><a class="btn sm" href="#/bills">Open bills</a></div>`);
  if (day <= 5) att.push(`<div class="attn"><div class="e b">📄</div><div class="tx"><b>Last month's bills are ready</b><small>Review, send and lock them</small></div><a class="btn sm" href="#/bills" onclick="S.b={month:'${addMonths(curMonth(), -1)}'}">Open bills</a></div>`);
  view.innerHTML = `
  <div class="hero"><div><h1>${greet} 👋</h1><p>${now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
    <button class="btn" id="hs">🔍 Find a customer… <kbd>Ctrl K</kbd></button></div>
  ${d.demo ? `<div class="banner"><span>👀 You're looking at <b>demo data</b> so you can try everything. When you're ready, clear it and add your real customers.</span><a class="btn sm" href="#/settings">Clear demo data</a></div>` : ''}
  <div class="act-tiles">
    <a class="act a-del" href="#/today"><div class="ic">🛵</div><div><b>Deliveries</b><span>${left > 0 ? left + ' left this ' + slot : 'All ' + slot + ' stops done'}</span></div></a>
    <a class="act a-bill" href="#/counter"><div class="ic">🧾</div><div><b>New shop bill</b><span>Open the counter</span></div></a>
    <a class="act a-pay" href="#/payments"><div class="ic">💰</div><div><b>Take payment</b><span>${money(d.outstanding)} waiting to be collected</span></div></a>
  </div>
  <div class="card mini"><div><div class="l">Today's sales</div><div class="v" data-count="${d.delivery_sales + d.shop_sales}">0</div><div class="s">Delivery ${money(d.delivery_sales)} · Shop ${money(d.shop_sales)}</div></div>
    <div><div class="l">Collected today</div><div class="v pos" data-count="${d.collected}">0</div><div class="s">From customer Kathas</div></div>
    <div><div class="l">Outstanding</div><div class="v neg" data-count="${d.outstanding}">0</div><div class="s">${out.rows.length} customers owe</div></div>
    <div><div class="l">${slot === 'morning' ? '☀ Morning' : '🌙 Evening'} done</div><div class="v"><span data-count="${pg.delivered + pg.skipped}" data-fmt="n">0</span><span class="muted" style="font-size:18px"> / ${pg.total}</span></div><div class="bar" style="margin-top:8px"><i style="width:${pg.total ? (pg.delivered + pg.skipped) / pg.total * 100 : 0}%"></i></div></div></div>
  <div class="grid g2">
    <div class="card"><h3>Needs your attention</h3>${att.join('') || '<div class="empty" style="padding:24px">All caught up 🎉<br><small>Nothing needs you right now.</small></div>'}</div>
    <div class="card"><h3>Last 7 days</h3>
      <div class="week">${d.week.map((w, i) => {
    const t = w.delivery + w.shop, hh = t / max * 100;
    return `<div class="d ${i === 6 ? 'today' : ''}" title="${fmtDate(w.date)}: ${money(t)}"><small>${t ? '₹' + Math.round(t / 100) / 10 + 'k' : ''}</small><div class="stack"><i style="height:${t ? w.shop / t * hh : 0}%;background:var(--gold)"></i><i style="height:${t ? w.delivery / t * hh : 0}%;background:var(--brand)"></i></div><small>${new Date(w.date + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short' })}</small></div>`;
  }).join('')}</div>
      <div class="legend"><span><i style="background:var(--brand)"></i>Home delivery</span><span><i style="background:var(--gold)"></i>Shop</span></div>
      <h3 style="margin-top:18px">Biggest dues</h3>${d.debtors.slice(0, 4).map(x => `<div class="lrow click" onclick="location.hash='#/c/${x.id}'"><span style="display:flex;gap:10px;align-items:center">${avatar(x.name, 30)}<b>${esc(x.name)}</b></span><b class="neg">${money(x.balance)}</b></div>`).join('') || '<div class="muted">Nobody owes anything 🎉</div>'}</div>
  </div>`;
  $('#hs').onclick = openPalette;
  countUp();
};

/* ================= DELIVERIES ================= */
ROUTES.today = async function () {
  const T = S.t || (S.t = { date: todayISO(), slot: new Date().getHours() < 14 ? 'morning' : 'evening', route: '', q: '' });
  view.innerHTML = `
  <div class="page-h"><div><h1>Deliveries</h1><p>Mark each stop as you go. Skipped days are never billed.</p></div>
    <div class="toolbar"><button class="btn" id="pd">‹</button><input type="date" class="in sm" id="dt" value="${T.date}"><button class="btn" id="nd">›</button><button class="btn ghost" id="td">Today</button>
    <div class="seg" id="seg"><button data-slot="morning">☀ Morning</button><button data-slot="evening">🌙 Evening</button></div></div></div>
  <div id="tb"></div>`;
  const tb = $('#tb');
  const seg = () => $$('#seg button').forEach(b => b.classList.toggle('on', b.dataset.slot === T.slot));
  seg();
  const load = safe(async () => { const y = window.scrollY; T.data = await api(`/api/sheet?date=${T.date}&slot=${T.slot}`); draw(); window.scrollTo(0, y); });
  const setDate = d => { T.date = d; $('#dt').value = d; load(); };
  $('#pd').onclick = () => setDate(addDays(T.date, -1)); $('#nd').onclick = () => setDate(addDays(T.date, 1)); $('#td').onclick = () => setDate(todayISO());
  $('#dt').onchange = e => e.target.value && setDate(e.target.value);
  $('#seg').onclick = e => { const b = e.target.closest('button'); if (b) { T.slot = b.dataset.slot; seg(); load(); } };

  const itemsTxt = r => (r.status === 'delivered' || r.status === 'pending' || r.status === 'paused' ? r.items : r.expected).map(i => `${esc(i.name)} ${qf(i.qty)} ${esc(i.unit)}`).join(' · ') || '<i>nothing standing</i>';
  function draw() {
    const D = T.data, all = D.rows;
    const routes = [...new Set(all.map(r => r.route).filter(Boolean))];
    if (T.route && !routes.includes(T.route)) T.route = '';
    const q = T.q.toLowerCase();
    const rows = all.filter(r => (!T.route || r.route === T.route) && (!q || r.name.toLowerCase().includes(q)));
    const n = all.length, dn = all.filter(r => r.status === 'delivered').length, sk = all.filter(r => r.status === 'skipped').length, pend = all.filter(r => r.status === 'pending');
    const val = all.reduce((s, r) => s + (r.status === 'delivered' ? r.total : 0), 0);
    tb.innerHTML = `
    <div class="card" style="margin-bottom:14px"><div class="dhead"><div class="ring"><svg width="84" height="84"><circle class="bg" cx="42" cy="42" r="34"/><circle class="fg2" cx="42" cy="42" r="34" stroke-dasharray="213.6" stroke-dashoffset="${213.6 * (1 - (n ? (dn + sk) / n : 0))}"/></svg><b>${n ? Math.round((dn + sk) / n * 100) : 0}%</b></div>
      <div style="flex:1"><div class="big">${pend.length ? pend.length + ' left to deliver' : (n ? 'All done! 🎉' : 'Nothing scheduled')}</div><div class="muted">${SLOT[T.slot]} · ${fmtDate(T.date)} · ${dn} delivered${sk ? ', ' + sk + ' skipped' : ''}</div></div>
      <div style="text-align:right"><div class="big">${money(val)}</div><div class="muted">delivered value</div></div></div><div style="height:14px"></div>
      <div class="toolbar" style="justify-content:space-between"><div class="toolbar"><input class="in sm" id="q" placeholder="Search name…" value="${esc(T.q)}" style="width:190px">
        <div class="chips"><span class="chip ${T.route ? '' : 'on'}" data-route="">All routes</span>${routes.map(r => `<span class="chip ${T.route === r ? 'on' : ''}" data-route="${esc(r)}">${esc(r)}</span>`).join('')}</div></div>
      <div class="toolbar"><button class="btn" id="addo">+ Add another customer</button><button class="btn primary" id="all" ${pend.length ? '' : 'disabled'}>✓ Mark ${(T.route || q) ? rows.filter(r => r.status === 'pending').length : pend.length} pending as delivered</button></div></div></div>
    ${rows.map((r, i) => card(r, r.status === 'pending' && rows.findIndex(x => x.status === 'pending') === i)).join('') || '<div class="empty card">No deliveries scheduled for this slot. Add standing orders on a customer, or use “Add another customer”.</div>'}
    ${D.paused.length ? `<h3 style="margin:20px 0 8px" class="muted">Paused (on hold)</h3>${D.paused.map(card).join('')}` : ''}`;
    $('#q').oninput = e => { T.q = e.target.value; const pos = e.target.selectionStart; draw(); const q2 = $('#q'); q2.focus(); q2.setSelectionRange(pos, pos); };
    tb.querySelectorAll('[data-route]').forEach(c => c.onclick = () => { T.route = c.dataset.route; draw(); });
    $('#all').onclick = safe(async () => {
      const ids = (T.route || T.q ? rows : all).filter(r => r.status === 'pending' && r.items.length).map(r => r.customer_id);
      const r = await api('/api/deliveries/bulk', { body: { date: T.date, slot: T.slot, customer_ids: ids } });
      toast(`${r.count} deliveries marked`, 'ok'); await load(); if (r.count) confetti();
    });
    $('#addo').onclick = () => {
      const m = openModal(mhead('Add a delivery for…') + '<div id="pk"></div><p class="muted">Pick any customer to record a one-off delivery in this slot.</p>');
      custPicker($('#pk', m), { onPick: c => { if (c) { m.close(); editDelivery({ customer_id: c.id, name: c.name, items: [], expected: [], status: 'pending' }); } } }).focus();
    };
  }
  function card(r, isNext) {
    const st = r.status;
    const act = st === 'pending' ? `<button class="btn primary sm" data-a="ok" data-id="${r.customer_id}" ${r.items.length ? '' : 'disabled'}>✓ Delivered</button><button class="btn sm" data-a="edit" data-id="${r.customer_id}">Edit</button><button class="btn sm ghost" data-a="skip" data-id="${r.customer_id}">Skip</button>`
      : st === 'delivered' ? `<span class="tag g" style="font-size:13px;padding:5px 12px">✓ Delivered</span><button class="btn sm" data-a="edit" data-id="${r.customer_id}">Edit</button><button class="btn sm ghost" data-a="undo" data-id="${r.customer_id}">Undo</button>`
        : st === 'skipped' ? `<span class="tag">Skipped</span><button class="btn sm ghost" data-a="undo" data-id="${r.customer_id}">Undo</button>`
          : `<span class="tag b">Paused</span><button class="btn sm" data-a="edit" data-id="${r.customer_id}">Deliver anyway</button>`;
    return `<div class="dc ${st} ${isNext ? 'next' : ''}"><div><div class="dc-name"><a href="#/c/${r.customer_id}" style="color:inherit;text-decoration:none">${esc(r.name)}</a> ${r.route ? `<span class="tag">${esc(r.route)}</span>` : ''}</div>
      <div class="dc-items">${itemsTxt(r)}</div>${r.notes ? `<div class="dc-note">📝 ${esc(r.notes)}</div>` : ''}${r.balance > 0.5 ? `<div class="dc-bal">Owes ${money(r.balance)}</div>` : ''}</div>
      <div class="dc-amt">${st === 'skipped' || st === 'paused' ? '' : money(r.total)}</div><div class="dc-act" onclick="">${act}</div></div>`;
  }
  tb.addEventListener('click', safe(async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const r = [...T.data.rows, ...T.data.paused].find(x => x.customer_id == b.dataset.id), a = b.dataset.a;
    if (a === 'edit') return editDelivery(r);
    const body = { customer_id: r.customer_id, date: T.date, slot: T.slot, status: a === 'ok' ? 'delivered' : a === 'skip' ? 'skipped' : 'pending', items: a === 'ok' ? r.items.map(i => ({ product_id: i.product_id, qty: i.qty, price: i.price })) : [] };
    const before = [...T.data.rows].filter(x => x.status === 'pending').length;
    await api('/api/deliveries/set', { body });
    const undo = { label: 'Undo', fn: safe(async () => { await api('/api/deliveries/set', { body: { ...body, status: 'pending', items: [] } }); load(); }) };
    if (a === 'ok') toast('✓ ' + r.name + ' delivered', 'ok', undo); else if (a === 'skip') toast(r.name + ' skipped', '', undo);
    await load();
    if (before === 1 && a !== 'undo') confetti();
  }));
  async function editDelivery(r) {
    const cu = await api('/api/customers/' + r.customer_id);
    const pm = Object.fromEntries(cu.prices.map(p => [p.product_id, p.price]));
    let items = (r.items.length ? r.items : r.expected).map(i => ({ ...i }));
    const m = openModal('');
    const render = () => {
      m.firstChild.innerHTML = mhead(`${esc(r.name)} <span class="muted" style="font-size:14px">· ${SLOT[T.slot]} · ${fmtDate(T.date)}</span>`) + `
      ${items.map((i, k) => `<div class="ci" style="grid-template-columns:1fr auto auto auto"><div class="n">${esc(i.name)}<br><small>${esc(i.unit)}</small></div>
        <div class="qty"><button data-d="-" data-k="${k}">−</button><input type="number" step="any" min="0" value="${i.qty}" data-q="${k}"><button data-d="+" data-k="${k}">+</button></div>
        <div>₹<input class="in sm" type="number" step="any" value="${i.price}" data-p="${k}" style="width:76px"></div><button class="x" data-rm="${k}">✕</button></div>`).join('') || '<div class="muted" style="padding:10px 0">No items yet.</div>'}
      <div style="margin-top:10px"><select class="in" id="addp"><option value="">+ Add an item…</option>${S.products.filter(p => p.active).map(p => `<option value="${p.id}">${esc(p.name)} (${money(pm[p.id] ?? p.price)}/${esc(p.unit)})</option>`).join('')}</select></div>
      <div class="total-box big"><span>Total</span><span>${money(items.reduce((s, i) => s + i.qty * i.price, 0))}</span></div>
      <div class="mf"><button class="btn ghost" id="pz" style="margin-right:auto">⏸ Pause…</button><button class="btn ghost" data-close>Cancel</button><button class="btn" id="sk">Skip this day</button><button class="btn primary" id="sv" ${items.length ? '' : 'disabled'}>Save as delivered</button></div>`;
    };
    render();
    m.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.q !== undefined) { items[t.dataset.q].qty = Math.max(0, +t.value || 0); render(); }
      else if (t.dataset.p !== undefined) { items[t.dataset.p].price = Math.max(0, +t.value || 0); render(); }
      else if (t.id === 'addp' && t.value) { const p = S.products.find(x => x.id == t.value); items.push({ product_id: p.id, name: p.name, unit: p.unit, qty: 1, price: pm[p.id] ?? p.price }); render(); }
    });
    m.addEventListener('click', safe(async e => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.d) { const i = items[t.dataset.k]; i.qty = Math.max(0, +(i.qty + (t.dataset.d === '+' ? 0.5 : -0.5)).toFixed(3)); render(); }
      else if (t.dataset.rm !== undefined) { items.splice(+t.dataset.rm, 1); render(); }
      else if (t.id === 'pz') pauseModal(r.customer_id, r.name, T.date, () => { m.close(); load(); });
      else if (t.id === 'sv' || t.id === 'sk') {
        const body = { customer_id: r.customer_id, date: T.date, slot: T.slot, status: t.id === 'sv' ? 'delivered' : 'skipped', items: items.filter(i => i.qty > 0).map(i => ({ product_id: i.product_id, qty: i.qty, price: i.price })) };
        await api('/api/deliveries/set', { body }); m.close(); toast(t.id === 'sv' ? 'Saved' : 'Skipped', 'ok'); load();
      }
    }));
  }
  load();
};

/* ================= COUNTER (POS) ================= */
ROUTES.counter = async function () {
  const P = S.pos || (S.pos = { cart: [], customer: null, discount: 0, mode: 'cash', cash: '', upi: '', credit: '', cat: 'All', q: '' });
  await refreshProducts();
  const cats = ['All', ...new Set(S.products.filter(p => p.active).map(p => p.category))];
  view.innerHTML = `
  <div class="page-h"><div><h1>Counter</h1><p>Shop billing · <span class="muted">F2 search · Enter adds · F9 charge</span></p></div>
    <div class="toolbar"><button class="btn" id="todayBills">Today's bills</button></div></div>
  <div class="pos-wrap">
    <div><div class="card"><input id="ps" class="in" placeholder="🔍  Search product or scan barcode…" autocomplete="off" value="${esc(P.q)}">
      <div class="chips" style="margin-top:10px" id="pc">${cats.map(c => `<span class="chip ${P.cat === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</span>`).join('')}</div><div id="fav" style="margin-top:12px"></div><div class="tiles" id="tiles"></div></div></div>
    <div class="card cart"><h3>Current bill</h3><div id="cpk" style="margin-bottom:8px"></div><div id="cart"></div></div>
  </div>`;
  const matches = () => { const q = P.q.trim().toLowerCase(); return S.products.filter(p => p.active && (P.cat === 'All' || p.category === P.cat) && (!q || p.name.toLowerCase().includes(q) || (p.barcode && p.barcode === P.q.trim()))); };
  const freq = () => JSON.parse(localStorage.getItem('ms:freq') || '{}');
  const bump = id => { const f = freq(); f[id] = (f[id] || 0) + 1; localStorage.setItem('ms:freq', JSON.stringify(f)); };
  const drawTiles = () => {
    const f = freq(), top = S.products.filter(p => p.active && f[p.id]).sort((a, b) => f[b.id] - f[a.id]).slice(0, 6);
    $('#fav').innerHTML = !P.q && P.cat === 'All' && top.length ? `<small class="muted" style="font-weight:700;text-transform:uppercase;letter-spacing:.5px">⭐ Quick picks</small><div class="chips" style="margin:6px 0 4px">${top.map(p => `<span class="chip" data-f="${p.id}">${emojiFor(p)} ${esc(p.name)}</span>`).join('')}</div>` : '';
    $('#tiles').innerHTML = matches().map(p => {
      const low = p.track && p.stock <= p.low_stock;
      return `<button class="tile ${catClass(p.category)} ${low ? 'low' : ''}" data-id="${p.id}"><span class="em">${emojiFor(p)}</span><b>${esc(p.name)}</b><small>${p.track ? qf(p.stock) + ' ' + esc(p.unit) + ' in stock' : esc(p.unit)}</small><span class="p">${money(p.price)}<small>/${esc(p.unit)}</small></span></button>`;
    }).join('') || '<div class="empty" style="grid-column:1/-1">No products match.</div>';
  };
  const step = u => ['kg', 'L', 'ltr'].includes(u) ? 0.5 : 1;
  const add = p => { bump(p.id); const x = P.cart.find(i => i.product_id === p.id); if (x) x.qty = +(x.qty + step(p.unit)).toFixed(3); else P.cart.push({ product_id: p.id, name: p.name, unit: p.unit, price: p.price, qty: step(p.unit) === 0.5 && p.unit !== 'kg' && p.unit !== 'L' ? 1 : 1, stock: p.stock, track: p.track }); drawCart(); };
  const sub = () => P.cart.reduce((s, i) => s + i.qty * i.price, 0);
  const total = () => Math.max(0, +(sub() - (+P.discount || 0)).toFixed(2));
  const picker = custPicker($('#cpk'), { value: P.customer, placeholder: 'Walk-in customer (optional) — search to add to a Katha', onPick: c => { P.customer = c; if (!c && P.mode === 'credit') P.mode = 'cash'; drawCart(); } });

  function drawCart() {
    const t = total(), c = P.customer;
    const cr = c ? S.customers.find(x => x.id === c.id) : null;
    let payHTML = '';
    if (P.mode === 'cash') {
      const got = +P.cash || 0;
      payHTML = `<label class="f">Cash received</label><input class="in" id="cashin" type="number" step="any" placeholder="${t}" value="${P.cash}"><div class="chips" style="margin-top:8px">${[['Exact', t], [50, 50], [100, 100], [200, 200], [500, 500], [2000, 2000]].filter(([l, v]) => l === 'Exact' || v >= t).slice(0, 5).map(([l, v]) => `<span class="chip" data-cash="${v}">${l === 'Exact' ? 'Exact ' + money(t) : '₹' + v}</span>`).join('')}</div><div class="total-box" id="chgbox"><span>Change to give</span><b class="${got >= t && got ? 'pos' : ''}" style="font-size:20px">${got ? money(Math.max(0, got - t)) : '-'}</b></div>`;
    } else if (P.mode === 'upi') payHTML = `<div class="muted" style="padding:6px 0">Collect <b>${money(t)}</b> on UPI${S.settings.upi_id ? ' → ' + esc(S.settings.upi_id) : ''}, then charge.</div>`;
    else if (P.mode === 'credit') payHTML = cr ? `<div class="banner" style="margin:6px 0 0"><span><b>${esc(cr.name)}</b> owes ${money(cr.balance)} → will be <b>${money(cr.balance + t)}</b>${cr.credit_limit > 0 && cr.balance + t > cr.credit_limit ? ` <span class="tag r">over limit ${money(cr.credit_limit)}</span>` : ''}</span></div>` : '<div class="banner" style="margin:6px 0 0">Pick a customer above to put this on their Katha.</div>';
    else {
      const rem = +(t - (+P.cash || 0) - (+P.upi || 0) - (+P.credit || 0)).toFixed(2);
      payHTML = `<div class="fg" style="grid-template-columns:repeat(3,1fr)"><div><label class="f">Cash</label><input class="in" type="number" step="any" data-s="cash" value="${P.cash}"></div><div><label class="f">UPI</label><input class="in" type="number" step="any" data-s="upi" value="${P.upi}"></div><div><label class="f">Credit</label><input class="in" type="number" step="any" data-s="credit" value="${P.credit}" ${c ? '' : 'disabled'}></div></div>
      <div class="total-box"><span>Remaining</span><b class="${Math.abs(rem) < 0.01 ? 'pos' : 'neg'}">${money(rem)}</b></div>`;
    }
    $('#cart').innerHTML = `
    ${P.cart.map((i, k) => `<div class="ci"><div class="n">${esc(i.name)}<br><small>${money(i.price)}/${esc(i.unit)}${i.track && i.qty > i.stock ? ' · <span class="neg">only ' + qf(i.stock) + ' in stock</span>' : ''}</small></div>
      <div class="qty"><button data-d="-" data-k="${k}">−</button><input type="number" step="any" value="${i.qty}" data-q="${k}"><button data-d="+" data-k="${k}">+</button></div>
      <div style="text-align:right;min-width:62px"><b>${money(i.qty * i.price)}</b><br><a href="#" data-rm="${k}" class="muted" style="font-size:12px">remove</a></div></div>`).join('') || '<div class="empty" style="padding:26px">Tap a product to add it</div>'}
    <div class="total-box"><span>Subtotal</span><span>${money(sub())}</span></div>
    <div class="total-box"><span>Discount ₹</span><input class="in sm" id="disc" type="number" step="any" min="0" value="${P.discount || ''}" style="width:90px;text-align:right" placeholder="0"></div>
    <div class="total-box big"><span>Total</span><span>${money(t)}</span></div>
    <div class="paybtns">${[['cash', '💵 Cash'], ['upi', '📱 UPI'], ['credit', '📒 Credit'], ['split', '✂ Split']].map(([m, l]) => `<button data-m="${m}" class="${P.mode === m ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${payHTML}
    <div class="toolbar" style="margin-top:12px"><button class="btn ghost" id="clr" ${P.cart.length ? '' : 'disabled'}>Clear</button><button class="btn primary lg" id="chg" style="flex:1" ${P.cart.length ? '' : 'disabled'}>Charge ${money(t)}</button></div>`;
  }
  $('#ps').addEventListener('input', e => { P.q = e.target.value; drawTiles(); });
  $('#ps').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return; const q = P.q.trim(); if (!q) return;
    const exact = S.products.find(p => p.active && p.barcode && p.barcode === q);
    const m = exact ? [exact] : matches();
    if (m.length) { add(m[0]); P.q = ''; e.target.value = ''; drawTiles(); }
  });
  $('#pc').onclick = e => { const c = e.target.closest('[data-c]'); if (c) { P.cat = c.dataset.c; $$('#pc .chip').forEach(x => x.classList.toggle('on', x === c)); drawTiles(); } };
  $('#fav').onclick = e => { const c = e.target.closest('[data-f]'); if (c) add(S.products.find(p => p.id == c.dataset.f)); };
  $('#tiles').onclick = e => { const t = e.target.closest('.tile'); if (t) { t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash'); add(S.products.find(p => p.id == t.dataset.id)); } };
  const cartEl = $('#cart');
  cartEl.addEventListener('click', safe(async e => {
    const cc = e.target.closest('[data-cash]'); if (cc) { P.cash = cc.dataset.cash; drawCart(); return; }
    const b = e.target.closest('button,a'); if (!b) return;
    if (b.dataset.d) { const i = P.cart[b.dataset.k]; i.qty = Math.max(0.001, +(i.qty + (b.dataset.d === '+' ? 1 : -1) * (i.unit === 'kg' || i.unit === 'L' ? 0.5 : 1)).toFixed(3)); if (i.qty < (i.unit === 'kg' || i.unit === 'L' ? 0.5 : 1) && b.dataset.d === '-') P.cart.splice(b.dataset.k, 1); drawCart(); }
    else if (b.dataset.rm !== undefined) { e.preventDefault(); P.cart.splice(+b.dataset.rm, 1); drawCart(); }
    else if (b.dataset.m) { P.mode = b.dataset.m; if (P.mode === 'credit' && !P.customer) toast('Pick a customer for credit'); drawCart(); }
    else if (b.id === 'clr') { Object.assign(P, { cart: [], discount: 0, cash: '', upi: '', credit: '' }); drawCart(); }
    else if (b.id === 'chg') await charge();
  }));
  cartEl.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.q !== undefined) { const q = +t.value; if (q > 0) P.cart[t.dataset.q].qty = q; else P.cart.splice(t.dataset.q, 1); drawCart(); }
    else if (t.id === 'disc') { P.discount = Math.max(0, +t.value || 0); drawCart(); }
    else if (t.id === 'cashin') { P.cash = t.value; drawCart(); }
    else if (t.dataset.s) { P[t.dataset.s] = t.value; drawCart(); }
  });
  cartEl.addEventListener('input', e => { if (e.target.id === 'cashin') { P.cash = e.target.value; const got = +P.cash || 0, t = total(); const tb = $('#chgbox'); if (tb) tb.innerHTML = `<span>Change to give</span><b class="${got >= t && got ? 'pos' : ''}">${got ? money(Math.max(0, got - t)) : '-'}</b>`; } });

  const charge = safe(async () => {
    const t = total(); let cash = 0, upi = 0, credit = 0;
    if (P.mode === 'cash') { if ((+P.cash || 0) && +P.cash < t) throw new Error('Cash received is less than the total'); cash = t; }
    else if (P.mode === 'upi') upi = t;
    else if (P.mode === 'credit') { if (!P.customer) throw new Error('Pick a customer for credit'); credit = t; }
    else { cash = +P.cash || 0; upi = +P.upi || 0; credit = +P.credit || 0; if (Math.abs(cash + upi + credit - t) > 0.01) throw new Error('Split amounts must add up to ' + money(t)); }
    const sale = await api('/api/sales', { body: { items: P.cart.map(i => ({ product_id: i.product_id, qty: i.qty, price: i.price })), discount: +P.discount || 0, customer_id: P.customer ? P.customer.id : null, cash, upi, credit } });
    Object.assign(P, { cart: [], discount: 0, cash: '', upi: '', credit: '', mode: 'cash' });
    await Promise.all([refreshProducts(), refreshCustomers()]);
    if (sale.customer_id) sale.balance_after = (S.customers.find(c => c.id === sale.customer_id) || {}).balance;
    showBill(sale); drawCart(); drawTiles();
  });
  function showBill(s) {
    const m = openModal(`<div class="okmark">✓</div><h2 class="center" style="text-align:center;margin-bottom:14px">Bill #${s.id} saved · ${money(s.total)}</h2><div class="rc-box">${receiptHTML(s)}</div>
    <div class="mf"><button class="btn" data-close>New bill</button>${s.customer_phone ? `<a class="btn" target="_blank" href="${waLink(s.customer_phone, `${S.settings.shop_name} bill #${s.id}: ${money(s.total)}${s.credit > 0 ? ' (added to your Katha)' : ' paid'}. Thank you!`)}">WhatsApp</a>` : ''}<button class="btn" id="pa">Print A4</button><button class="btn primary" id="pr">🖨 Print receipt</button></div>`);
    $('#pr', m).onclick = () => printHTML(receiptHTML(s), true); $('#pa', m).onclick = () => printHTML(`<div class="doc">${receiptHTML(s)}</div>`);
    setTimeout(() => $('#ps') && $('#ps').focus(), 50);
  }
  $('#todayBills').onclick = safe(async () => {
    const m = openModal(''), draw = async () => {
      const list = await api('/api/sales');
      m.firstChild.innerHTML = mhead(`Today's bills <span class="muted" style="font-size:14px">${list.filter(s => !s.voided).length} · ${money(list.filter(s => !s.voided).reduce((a, s) => a + s.total, 0))}</span>`) +
        `<div class="tw" style="max-height:60vh"><table class="t"><thead><tr><th>#</th><th>Time</th><th>Customer</th><th>Paid by</th><th class="r">Total</th><th></th></tr></thead><tbody>${list.map(s => `<tr style="${s.voided ? 'opacity:.45;text-decoration:line-through' : ''}"><td>${s.id}</td><td>${esc(s.time)}</td><td>${esc(s.customer_name || '-')}</td><td>${[s.cash > 0 ? 'Cash' : '', s.upi > 0 ? 'UPI' : '', s.credit > 0 ? 'Credit' : ''].filter(Boolean).join(' + ')}</td><td class="r">${money(s.total)}</td><td class="r nowrap"><button class="btn sm" data-v="${s.id}">View</button> ${s.voided ? '' : `<button class="btn sm danger" data-x="${s.id}">Void</button>`}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No bills yet today</td></tr>'}</tbody></table></div>`;
    };
    await draw();
    m.addEventListener('click', safe(async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.v) { const s = await api('/api/sales/' + b.dataset.v); const mm = openModal(mhead('Bill #' + s.id) + `<div style="padding:8px">${receiptHTML(s)}</div><div class="mf"><button class="btn primary" id="rp">🖨 Print</button></div>`); $('#rp', mm).onclick = () => printHTML(receiptHTML(s), true); }
      if (b.dataset.x && confirm('Void bill #' + b.dataset.x + '? Stock and any Katha credit will be reversed.')) { await api(`/api/sales/${b.dataset.x}/void`, { method: 'POST', body: {} }); toast('Bill voided', 'ok'); await Promise.all([refreshProducts(), refreshCustomers()]); await draw(); drawTiles(); }
    }));
  });
  drawTiles(); drawCart();
  if (!window._posKeys) {
    window._posKeys = true;
    document.addEventListener('keydown', e => {
      if (!location.hash.startsWith('#/counter')) return;
      if (e.key === 'F2') { e.preventDefault(); const s = $('#ps'); s && (s.focus(), s.select()); }
      if (e.key === 'F9') { e.preventDefault(); const b = $('#chg'); b && b.click(); }
    });
  }
  setTimeout(() => $('#ps') && $('#ps').focus(), 50);
};
