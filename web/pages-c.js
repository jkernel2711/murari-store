/* Products & stock, Reports, Settings */

/* ================= PRODUCTS ================= */
const CATS = ['Farm Milk', 'Packaged Milk', 'Water Tins', 'Groceries', 'Other'];
ROUTES.products = async function () {
  await refreshProducts();
  const F = S.pf || (S.pf = { q: '', cat: 'All', low: false });
  view.innerHTML = `<div class="page-h"><div><h1>Products & stock</h1><p id="pinfo"></p></div><div class="toolbar"><button class="btn primary" id="newp">+ New product</button></div></div>
  <div class="card" style="margin-bottom:14px"><div class="toolbar"><input class="in sm" id="pq" placeholder="Search…" style="width:220px" value="${esc(F.q)}"><div class="chips" id="pcats">${['All', ...CATS].map(c => `<span class="chip ${F.cat === c ? 'on' : ''}" data-c="${c}">${c}</span>`).join('')}</div><span class="chip ${F.low ? 'on' : ''}" id="plow">Low stock only</span></div></div>
  <div class="tw"><table class="t"><thead><tr><th>Product</th><th>Category</th><th class="r">Price</th><th class="r">Cost</th><th class="r">In stock</th><th></th></tr></thead><tbody id="pb"></tbody></table></div>`;
  const low = p => p.track && p.stock <= p.low_stock;
  const draw = () => {
    const q = F.q.toLowerCase();
    const l = S.products.filter(p => (F.cat === 'All' || p.category === F.cat) && (!F.low || low(p)) && (!q || p.name.toLowerCase().includes(q) || p.barcode === F.q));
    $('#pinfo').textContent = `${l.length} products · ${S.products.filter(low).length} low on stock`;
    $('#pb').innerHTML = l.map(p => `<tr style="${p.active ? '' : 'opacity:.5'}"><td><b>${esc(p.name)}</b>${p.active ? '' : ' <span class="tag">hidden</span>'}${p.barcode ? `<br><small class="muted">▮ ${esc(p.barcode)}</small>` : ''}</td><td>${esc(p.category)}</td><td class="r">${money(p.price)}<small class="muted">/${esc(p.unit)}</small></td><td class="r muted">${p.cost ? money(p.cost) : '-'}</td>
      <td class="r">${p.track ? `<b class="${low(p) ? 'neg' : ''}">${qf(p.stock)} ${esc(p.unit)}</b>${low(p) ? ' <span class="tag r">LOW</span>' : ''}` : '<span class="muted">not tracked</span>'}</td>
      <td class="r nowrap">${p.track ? `<button class="btn sm" data-s="${p.id}">+ Stock</button> ` : ''}<button class="btn sm" data-e="${p.id}">Edit</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No products</td></tr>';
  };
  $('#pq').oninput = e => { F.q = e.target.value; draw(); };
  $('#pcats').onclick = e => { const c = e.target.closest('[data-c]'); if (c) { F.cat = c.dataset.c; $$('#pcats .chip').forEach(x => x.classList.toggle('on', x === c)); draw(); } };
  $('#plow').onclick = e => { F.low = !F.low; e.currentTarget.classList.toggle('on', F.low); draw(); };
  $('#newp').onclick = () => productForm(null);
  $('#pb').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.e) productForm(S.products.find(p => p.id == b.dataset.e)); if (b.dataset.s) stockForm(S.products.find(p => p.id == b.dataset.s)); };
  draw();
};
function productForm(p) {
  p = p || { name: '', category: 'Groceries', unit: 'pc', price: '', cost: '', low_stock: 0, barcode: '', track: 1, active: 1 };
  const m = openModal(mhead(p.id ? 'Edit product' : 'New product') + `<form id="pf"><div class="fg">
    <div class="full"><label class="f">Name *</label><input class="in" name="name" required value="${esc(p.name)}"></div>
    <div><label class="f">Category</label><select class="in" name="category">${CATS.map(c => `<option ${p.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
    <div><label class="f">Unit (L, kg, pkt, tin…)</label><input class="in" name="unit" value="${esc(p.unit)}" required></div>
    <div><label class="f">Selling price ₹</label><input class="in" type="number" step="any" name="price" required value="${p.price}"></div>
    <div><label class="f">Cost price ₹</label><input class="in" type="number" step="any" name="cost" value="${p.cost || ''}"></div>
    <div><label class="f">Low-stock alert at</label><input class="in" type="number" step="any" name="low_stock" value="${p.low_stock || 0}"></div>
    <div><label class="f">Barcode (optional)</label><input class="in" name="barcode" value="${esc(p.barcode)}"></div>
    <div class="full"><label><input type="checkbox" name="track" ${p.track ? 'checked' : ''}> Track stock (untick for farm milk you don't count)</label><br><label><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Show in billing</label></div></div>
    ${p.id ? '<p class="muted">Changing the price affects future deliveries and bills only. Past bills keep the price they were billed at.</p>' : ''}
    <div class="mf"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`);
  $('#pf', m).onsubmit = safe(async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const body = { name: f.get('name'), category: f.get('category'), unit: f.get('unit'), price: +f.get('price') || 0, cost: +f.get('cost') || 0, low_stock: +f.get('low_stock') || 0, barcode: f.get('barcode'), track: f.get('track') ? 1 : 0, active: f.get('active') ? 1 : 0 };
    if (p.id) await api('/api/products/' + p.id, { method: 'PUT', body }); else await api('/api/products', { body });
    m.close(); toast('Saved', 'ok'); ROUTES.products();
  });
}
function stockForm(p) {
  const m = openModal(mhead('Stock — ' + esc(p.name)) + `<p class="muted" style="margin-top:0">Now in stock: <b>${qf(p.stock)} ${esc(p.unit)}</b></p>
    <div class="seg" id="sm"><button type="button" data-m="add" class="on">Received more</button><button type="button" data-m="set">Set exact count</button></div>
    <div class="fg" style="margin-top:12px"><div><label class="f" id="ql">Quantity received (${esc(p.unit)})</label><input class="in" id="sq" type="number" step="any"></div><div><label class="f">New cost price ₹ (optional)</label><input class="in" id="sc" type="number" step="any"></div><div class="full"><label class="f">Note</label><input class="in" id="sn" placeholder="e.g. Supplier invoice 1042"></div></div>
    <div class="mf"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="ssv">Save</button></div>`);
  let mode = 'add';
  $('#sm', m).onclick = e => { const b = e.target.closest('button'); if (!b) return; mode = b.dataset.m; $$('#sm button', m).forEach(x => x.classList.toggle('on', x === b)); $('#ql', m).textContent = mode === 'add' ? `Quantity received (${p.unit})` : `Counted quantity (${p.unit})`; };
  $('#ssv', m).onclick = safe(async () => {
    const q = $('#sq', m).value; if (q === '') throw new Error('Enter a quantity');
    await api(`/api/products/${p.id}/stock`, { body: { mode, qty: +q, cost: $('#sc', m).value ? +$('#sc', m).value : null, note: $('#sn', m).value } });
    m.close(); toast('Stock updated', 'ok'); ROUTES.products();
  });
}

/* ================= REPORTS ================= */
const REPORTS = [
  ['daily', '📅 Daily sales', ['date']], ['monthly', '🗓 Monthly sales', ['month']], ['outstanding', '📒 Outstanding', []], ['collections', '💰 Collections', ['range']],
  ['products', '📦 Product sales', ['range']], ['profit', '💹 Profit', ['range']], ['stock', '🏷 Stock', []], ['skipped', '⏭ Skipped deliveries', ['month']]];
ROUTES.reports = async function () {
  const R = S.r || (S.r = { name: 'daily', date: todayISO(), month: curMonth(), frm: curMonth() + '-01', to: todayISO() });
  view.innerHTML = `<div class="page-h"><div><h1>Reports</h1></div><div class="toolbar" id="rp"></div></div>
  <div class="tabs" id="rt">${REPORTS.map(([k, l]) => `<button data-k="${k}" class="${R.name === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="rb"></div>`;
  $('#rt').onclick = e => { const b = e.target.closest('button'); if (b) { R.name = b.dataset.k; $$('#rt button').forEach(x => x.classList.toggle('on', x === b)); load(); } };
  async function load() {
    const [, , params] = REPORTS.find(r => r[0] === R.name);
    const p = params[0];
    $('#rp').innerHTML = (p === 'date' ? `<input class="in sm" type="date" id="rd" value="${R.date}">` : p === 'month' ? `<button class="btn" id="rpm">‹</button><b style="min-width:130px;text-align:center">${monthLabel(R.month)}</b><button class="btn" id="rnm">›</button>` : p === 'range' ? `<input class="in sm" type="date" id="rf" value="${R.frm}"> to <input class="in sm" type="date" id="rt2" value="${R.to}">` : '');
    const rd = $('#rd'); if (rd) rd.onchange = e => { R.date = e.target.value; load(); };
    if ($('#rpm')) { $('#rpm').onclick = () => { R.month = addMonths(R.month, -1); load(); }; $('#rnm').onclick = () => { R.month = addMonths(R.month, 1); load(); }; }
    if ($('#rf')) { $('#rf').onchange = e => { R.frm = e.target.value; load(); }; $('#rt2').onchange = e => { R.to = e.target.value; load(); }; }
    const qs = `date=${R.date}&month=${R.month}&frm=${R.frm}&to=${R.to}`;
    const d = await api(`/api/reports/${R.name}?${qs}`);
    const fmt = (v, i) => typeof v === 'number' ? (d.money_cols.includes(i) ? money(v) : qf(v)) : esc(v);
    const html = `<div class="doc-report"><div class="sum-cards">${d.summary.map(s => `<div class="card"><div class="l">${esc(s.label)}</div><div class="v">${s.money ? money(s.value) : qf(s.value)}</div></div>`).join('')}</div>
      <div class="tw"><table class="t"><thead><tr>${d.columns.map((c, i) => `<th class="${d.money_cols.includes(i) ? 'r' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr>${r.map((v, i) => `<td class="${d.money_cols.includes(i) ? 'r' : ''}">${fmt(v, i)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${d.columns.length}" class="empty">No data for this period</td></tr>`}</tbody></table></div></div>`;
    $('#rb').innerHTML = `<div class="toolbar" style="justify-content:space-between;margin-bottom:12px"><h3>${esc(d.title)}</h3><div class="toolbar"><button class="btn" id="csv">⬇ Export CSV</button><button class="btn" id="prt">🖨 Print</button></div></div>${html}`;
    $('#csv').onclick = () => {
      const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [d.columns.map(q).join(','), ...d.rows.map(r => r.map(q).join(','))].join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines], { type: 'text/csv' }));
      a.download = `${R.name}-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    };
    $('#prt').onclick = () => printHTML(`<div class="doc"><div class="hd"><div><h2>${esc(S.settings.shop_name)}</h2></div><div style="text-align:right"><b>${esc(d.title)}</b><br>Printed ${fmtDateY(todayISO())}</div></div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:8px">${d.summary.map(s => `<div><small>${esc(s.label)}</small><br><b style="font-size:16px">${s.money ? money(s.value) : qf(s.value)}</b></div>`).join('')}</div>
      <table><thead><tr>${d.columns.map((c, i) => `<th class="${d.money_cols.includes(i) ? 'r' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr>${r.map((v, i) => `<td class="${d.money_cols.includes(i) ? 'r' : ''}">${fmt(v, i)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
  }
  await load().catch(e => toast(e.message, 'err'));
};

/* ================= SETTINGS ================= */
ROUTES.settings = async function () {
  await refreshSettings();
  const s = S.settings, bk = await api('/api/backups');
  view.innerHTML = `<div class="page-h"><div><h1>Settings</h1></div></div>
  <div class="grid g2">
    <div class="card"><h3>Shop details <small class="muted">(printed on bills)</small></h3><form id="sf"><div class="fg">
      <div class="full"><label class="f">Shop name</label><input class="in" name="shop_name" value="${esc(s.shop_name)}"></div>
      <div class="full"><label class="f">Address</label><input class="in" name="shop_address" value="${esc(s.shop_address)}"></div>
      <div><label class="f">Phone</label><input class="in" name="shop_phone" value="${esc(s.shop_phone)}"></div><div><label class="f">UPI ID (shown on bills)</label><input class="in" name="upi_id" value="${esc(s.upi_id)}" placeholder="name@bank"></div>
      <div class="full"><label class="f">Bill footer message</label><input class="in" name="bill_footer" value="${esc(s.bill_footer)}"></div></div>
      <div class="mf"><button class="btn primary">Save shop details</button></div></form></div>
    <div class="card"><h3>🔒 Security</h3><form id="pf2"><label><input type="checkbox" name="pin_enabled" ${s.pin_enabled === '1' ? 'checked' : ''}> Ask for a PIN when opening the app</label>
      <div class="fg" style="margin-top:10px"><div><label class="f">New PIN (leave blank to keep)</label><input class="in" name="pin" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password"></div></div>
      <p class="muted">The default PIN is <b>1234</b> — please change it.</p><div class="mf"><button class="btn primary">Save</button></div></form>
      <hr style="border:0;border-top:1px solid var(--line);margin:16px 0"><h3>📱 Use on a phone</h3><p class="muted" style="margin:0">On the same Wi-Fi, open this address on a phone to mark deliveries on the road:</p><p style="font-size:18px"><b>${esc(s.lan || 'not available')}</b></p></div>
    <div class="card"><h3>💾 Backups</h3><p class="muted" style="margin-top:0">A backup is taken automatically once a day when the app starts. Files live in:<br><code>${esc(bk.folder)}</code></p>
      <button class="btn primary" id="bnow">Back up now</button>
      <div style="margin-top:12px">${bk.files.map(f => `<div class="lrow"><span>${esc(f.name)}</span><span class="muted">${f.kb} KB</span></div>`).join('') || '<div class="muted">No backups yet</div>'}</div>
      <p class="muted" style="font-size:13px">To restore: close the app, copy a backup over <code>data\\murari.db</code>, and start again.</p></div>
    <div class="card"><h3>🧪 Demo data</h3><p class="muted" style="margin-top:0">${s.demo === '1' ? 'The app currently has <b>sample customers, products and two months of history</b>, so you can try everything.' : 'Demo data is off. Your real data is in use.'}</p>
      ${s.demo === '1' ? '<button class="btn danger" id="clr">Clear demo data & start fresh</button>' : '<button class="btn" id="load">Load demo data</button> <span class="muted">(only when the app is empty)</span>'}
      <p class="muted" style="font-size:13px">Clearing saves a backup first and removes all customers, products, bills and Kathas.</p></div>
  </div>`;
  $('#sf').onsubmit = safe(async e => { e.preventDefault(); await api('/api/settings', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); await refreshSettings(); toast('Saved', 'ok'); });
  $('#pf2').onsubmit = safe(async e => { e.preventDefault(); const f = new FormData(e.target); await api('/api/settings', { method: 'PUT', body: { pin_enabled: f.get('pin_enabled') ? '1' : '0', pin: f.get('pin') || '' } }); toast('Security saved', 'ok'); });
  $('#bnow').onclick = safe(async () => { await api('/api/backup', { body: {} }); toast('Backup saved', 'ok'); ROUTES.settings(); });
  const clr = $('#clr'), ld = $('#load');
  if (clr) clr.onclick = safe(async () => { if (!confirm('This deletes ALL customers, products, deliveries, bills and payments (a backup is saved first). Continue?')) return; if (!confirm('Really start fresh?')) return; await api('/api/demo/clear', { body: {} }); await Promise.all([refreshCustomers(), refreshProducts()]); S.pos = null; toast('Cleared. Add your products first, then customers.', 'ok'); ROUTES.settings(); });
  if (ld) ld.onclick = safe(async () => { await api('/api/demo/load', { body: {} }); await Promise.all([refreshCustomers(), refreshProducts()]); toast('Demo data loaded', 'ok'); ROUTES.settings(); });
};
