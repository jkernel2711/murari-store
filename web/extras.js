/* Murari Store - extra operations: day close, import/export, route sheet, reminders, pause, stock log, sortable tables */
const ICO = n => `<svg class="ico"><use href="#i-${n}"/></svg>`;
const downloadCSV = (name, head, rows) => {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + [head, ...rows].map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' }));
  a.download = name; a.click();
};

/* ---------- sortable tables (click a column heading) ---------- */
view.addEventListener('click', e => {
  const th = e.target.closest('table.t th'); if (!th) return;
  const tb = th.closest('table'); if (tb.hasAttribute('data-nosort') || !tb.tBodies[0]) return;
  const idx = [...th.parentNode.children].indexOf(th), body = tb.tBodies[0];
  const rows = [...body.rows].filter(r => r.cells.length > idx && !r.querySelector('.empty'));
  const dir = th.classList.contains('asc') ? -1 : 1;
  tb.querySelectorAll('th').forEach(x => x.classList.remove('asc', 'desc')); th.classList.add(dir === 1 ? 'asc' : 'desc');
  const val = r => { const t = r.cells[idx].innerText.trim(), n = parseFloat(t.replace(/[₹,\s]/g, '')); return { t, n: /\d/.test(t) && !isNaN(n) && /^[-₹\d]/.test(t.replace(/\s/g, '')) ? n : null }; };
  rows.sort((a, b) => { const x = val(a), y = val(b); return x.n !== null && y.n !== null ? (x.n - y.n) * dir : x.t.localeCompare(y.t, undefined, { numeric: true }) * dir; });
  rows.forEach(r => body.appendChild(r));
});

/* ---------- route sheet (print) ---------- */
function printRouteSheet() {
  const T = S.t; if (!T || !T.data || !T.data.rows.length) return toast('Nothing to print for this slot', 'err');
  const rows = T.data.rows, load = {};
  rows.forEach(r => r.items.forEach(i => { const k = i.name + '|' + i.unit; load[k] = (load[k] || 0) + i.qty; }));
  const groups = {}; rows.forEach(r => (groups[r.route || 'Other'] ||= []).push(r));
  printHTML(`<div class="doc"><div class="hd"><div><h2>${esc(S.settings.shop_name)}</h2><div>Delivery route sheet</div></div><div style="text-align:right"><b>${SLOT[T.slot]}</b><br>${fmtDateY(T.date)}<br>${rows.length} stops</div></div>
    <h4>🚚 Load the van</h4><div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 12px">${Object.entries(load).map(([k, q]) => { const [n, u] = k.split('|'); return `<span style="border:1px solid #bbb;border-radius:8px;padding:4px 10px"><b>${qf(q)} ${esc(u)}</b> ${esc(n)}</span>`; }).join('')}</div>
    ${Object.entries(groups).map(([g, rs]) => `<h4>${esc(g)} · ${rs.length} stops</h4><table><thead><tr><th style="width:24px">✓</th><th style="width:24px">#</th><th>Customer</th><th>Address / notes</th><th>Items</th><th class="r">Owes</th></tr></thead><tbody>${rs.map((r, i) => `<tr><td style="font-size:18px">☐</td><td>${i + 1}</td><td><b>${esc(r.name)}</b>${r.phone ? '<br>' + esc(r.phone) : ''}</td><td>${esc(r.address || '')}${r.notes ? '<br><i>' + esc(r.notes) + '</i>' : ''}</td><td>${r.items.map(it => `${esc(it.name)} ${qf(it.qty)}${esc(it.unit)}`).join(', ')}</td><td class="r">${r.balance > 0.5 ? money(r.balance) : ''}</td></tr>`).join('')}</tbody></table>`).join('')}</div>`);
}

/* ---------- reorder list (print) ---------- */
function printReorder() {
  const low = S.products.filter(p => p.active && p.track && p.stock <= p.low_stock);
  if (!low.length) return toast('Nothing is low on stock 👍', 'ok');
  printHTML(`<div class="doc"><div class="hd"><div><h2>${esc(S.settings.shop_name)}</h2><div>Reorder list</div></div><div style="text-align:right">${fmtDateY(todayISO())}</div></div>
    <table><thead><tr><th>Product</th><th class="r">In stock</th><th class="r">Alert at</th><th class="r">Suggested order</th><th>Ordered ✓</th></tr></thead><tbody>${low.map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="r">${qf(p.stock)} ${esc(p.unit)}</td><td class="r">${qf(p.low_stock)}</td><td class="r"><b>${Math.max(Math.ceil(p.low_stock * 3 - p.stock), Math.ceil(p.low_stock))} ${esc(p.unit)}</b></td><td style="font-size:18px">☐</td></tr>`).join('')}</tbody></table></div>`);
}

/* ---------- stock history (added to the stock modal) ---------- */
const _stockForm = stockForm;
stockForm = function (p) {
  _stockForm(p);
  const m = MODALS[MODALS.length - 1], mf = $('.mf', m);
  mf.insertAdjacentHTML('afterbegin', '<button class="btn ghost" id="slog" style="margin-right:auto">📜 History</button>');
  $('#slog', m).onclick = safe(async () => {
    const mv = await api(`/api/products/${p.id}/moves`);
    openModal(mhead('Stock history — ' + esc(p.name)) + `<div class="tw" style="max-height:55vh"><table class="t" data-nosort><thead><tr><th>Date</th><th class="r">Change</th><th>Why</th><th>Note</th></tr></thead><tbody>${mv.map(x => `<tr><td>${fmtDate(x.date)}</td><td class="r"><b class="${x.qty < 0 ? 'neg' : 'pos'}">${x.qty > 0 ? '+' : ''}${qf(x.qty)}</b></td><td><span class="tag ${x.reason === 'purchase' ? 'g' : x.reason === 'wastage' ? 'r' : ''}">${esc(x.reason)}</span></td><td>${esc(x.note || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No movements</td></tr>'}</tbody></table></div>`);
  });
};

/* ---------- pause a customer ---------- */
function pauseModal(cid, name, from, done) {
  const m = openModal(mhead('Pause deliveries — ' + esc(name)) + `<p class="muted" style="margin-top:0">While paused, this customer drops off the delivery sheet and nothing is billed.</p>
    <div class="chips" id="pz">${[1, 2, 3, 5, 7, 14, 30].map(n => `<span class="chip" data-n="${n}">${n} day${n > 1 ? 's' : ''}</span>`).join('')}</div>
    <div class="fg" style="margin-top:14px"><div><label class="f">From</label><input class="in" type="date" id="pf" value="${from}"></div><div><label class="f">Until (inclusive)</label><input class="in" type="date" id="pt" value="${addDays(from, 2)}"></div></div>
    <div class="mf" style="justify-content:space-between"><button class="btn danger" id="pr">▶ Resume deliveries</button><span style="display:flex;gap:8px"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="ps">⏸ Pause</button></span></div>`);
  $('#pz', m).onclick = e => { const c = e.target.closest('[data-n]'); if (c) $('#pt', m).value = addDays($('#pf', m).value, +c.dataset.n - 1); };
  const save = safe(async (pf, pt) => {
    const cu = await api('/api/customers/' + cid);
    await api('/api/customers/' + cid, { method: 'PUT', body: { name: cu.name, phone: cu.phone, address: cu.address, route: cu.route, seq: cu.seq, active: cu.active, notes: cu.notes, credit_limit: cu.credit_limit, pause_from: pf, pause_to: pt } });
    await refreshCustomers(); m.close(); toast(pf ? name + ' paused' : name + ' resumed', 'ok'); done && done();
  });
  $('#ps', m).onclick = () => { const a = $('#pf', m).value, b = $('#pt', m).value; if (!a || !b || b < a) return toast('Pick a valid date range', 'err'); save(a, b); };
  $('#pr', m).onclick = () => save(null, null);
}

/* ---------- send reminders to everyone with dues ---------- */
const remindModal = safe(async () => {
  const month = (S.b && S.b.month) || curMonth();
  const d = await api('/api/bills?month=' + month);
  const owing = d.rows.filter(r => r.due > 0.5).sort((a, b) => b.due - a.due), ok = owing.filter(r => r.phone), nophone = owing.length - ok.length;
  const m = openModal(mhead('Send bill reminders') + `<p class="muted" style="margin-top:0">${ok.length} customers owe <b>${money(ok.reduce((s, r) => s + r.due, 0))}</b>. Tap each to open WhatsApp with the bill message ready — you just press send.${nophone ? ` <span class="tag y">${nophone} have no phone number</span>` : ''}</p>
    <div style="max-height:52vh;overflow:auto">${ok.map(r => `<div class="attn"><div>${avatar(r.name, 36)}</div><div class="tx"><b>${esc(r.name)}</b><small>${esc(r.route || '')}</small></div><b class="neg">${money(r.due)}</b><a class="btn sm primary" target="_blank" href="${waLink(r.phone, billMessage(r.name, month, r))}" data-s>📲 Send</a></div>`).join('') || '<div class="empty">Nobody to remind 🎉</div>'}</div>`);
  m.addEventListener('click', e => { const a = e.target.closest('[data-s]'); if (a) { a.closest('.attn').classList.add('sent'); a.textContent = '✓ Opened'; } });
});

/* ---------- import / export customers ---------- */
function splitLine(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim()); return out;
}
function parseCustomers(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : ',';
  let cells = lines.map(l => splitLine(l, sep));
  if (/^(name|customer)/i.test(cells[0][0])) cells.shift();
  return cells.map(c => ({ name: c[0], phone: c[1] || '', address: c[2] || '', route: c[3] || '', balance: c[4] || '' })).filter(r => r.name);
}
function importModal() {
  const m = openModal(mhead('Import customers from your notebook / Excel') + `<p class="muted" style="margin-top:0">One customer per line, columns: <b>name, phone, address, route, balance</b>. Balance is what they owe you right now — it becomes their opening Katha balance. Copy straight from Excel or paste a CSV.</p>
    <textarea class="in" id="ta" rows="8" placeholder="Lakshmi Devi, 9876543210, 12-3 Main Road, Gandhi Nagar, 1450&#10;Ramesh Reddy, 9812345678, Temple Street, Temple Street, 0"></textarea>
    <div class="toolbar" style="margin-top:10px"><input type="file" id="fl" accept=".csv,.txt,.tsv"><a href="#" id="tpl">⬇ Download template</a></div>
    <div id="pv" class="muted" style="margin-top:10px"></div><div class="mf"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="go" disabled>Import</button></div>`);
  const ta = $('#ta', m), upd = () => { const r = parseCustomers(ta.value); $('#pv', m).innerHTML = r.length ? `Ready to import <b>${r.length}</b> customers${r.some(x => x.balance) ? ` · opening balances total <b>${money(r.reduce((s, x) => s + (parseFloat(String(x.balance).replace(/[₹,]/g, '')) || 0), 0))}</b>` : ''}. Names that already exist are skipped.` : ''; $('#go', m).disabled = !r.length; };
  ta.oninput = upd;
  $('#fl', m).onchange = e => { const f = e.target.files[0]; if (f) f.text().then(t => { ta.value = t; upd(); }); };
  $('#tpl', m).onclick = e => { e.preventDefault(); downloadCSV('customers-template.csv', ['name', 'phone', 'address', 'route', 'balance'], [['Lakshmi Devi', '9876543210', '12-3 Main Road', 'Gandhi Nagar', '1450']]); };
  $('#go', m).onclick = safe(async () => { const r = await api('/api/customers/import', { body: { rows: parseCustomers(ta.value) } }); await refreshCustomers(); m.close(); toast(`${r.added} customers added${r.skipped ? ', ' + r.skipped + ' skipped' : ''}`, 'ok'); ROUTES.customers(); });
}
function exportCustomers() {
  downloadCSV('customers-' + todayISO() + '.csv', ['Name', 'Phone', 'Address', 'Route', 'Balance', 'Last payment'], S.customers.map(c => [c.name, c.phone, c.address, c.route, c.balance, c.last_payment || '']));
}

/* ---------- DAY CLOSE ---------- */
ROUTES.dayclose = async function () {
  const D = S.dc || (S.dc = { date: todayISO() });
  const d = await api('/api/dayclose?date=' + D.date), sv = d.saved;
  view.innerHTML = `<div class="page-h"><div><h1>Day close</h1><p>Count the drawer at the end of the day — Murari Store tells you what it should hold.</p></div>
    <div class="toolbar"><button class="btn" id="pd">‹</button><input type="date" class="in sm" id="dt" value="${D.date}"><button class="btn" id="nd">›</button></div></div>
  <div class="grid" style="grid-template-columns:minmax(320px,1.15fr) minmax(300px,1fr);align-items:start">
    <div class="card"><h3>💵 Cash in the drawer ${sv ? '<span class="tag g">saved</span>' : ''}</h3>
      <div class="cl"><div>Opening cash<small>${d.opening_from ? 'left over from ' + fmtDate(d.opening_from) : 'no earlier close saved yet'}</small></div><div class="amt">${money(d.opening)}</div></div>
      <div class="cl"><div>+ Cash sales at the shop<small>${d.bills} bills today</small></div><div class="amt pos">${money(d.cash_sales)}</div></div>
      <div class="cl"><div>+ Cash collected on Kathas<small>payments from customers</small></div><div class="amt pos">${money(d.cash_coll)}</div></div>
      <div class="cl"><div>− Cash paid out<small>milk purchase, salary, petty expenses</small></div><input class="in sm" type="number" step="any" id="po" placeholder="0" value="${sv ? sv.paid_out || '' : ''}"></div>
      <div class="cl tot"><div>Should be in the drawer</div><div id="exp"></div></div>
      <div style="margin-top:18px"><label class="f">Cash you counted</label><input class="in big-input" id="cnt" type="number" step="any" placeholder="0" value="${sv ? sv.counted : ''}"></div>
      <div style="text-align:center;margin:14px 0;min-height:36px" id="dif"></div>
      <div class="fg"><div><label class="f">Taken out (bank / home)</label><input class="in" id="wd" type="number" step="any" placeholder="0" value="${sv ? sv.withdrawn || '' : ''}"></div><div><label class="f">Left for tomorrow</label><div class="in" id="left" style="background:var(--soft);font-weight:700">—</div></div><div class="full"><label class="f">Note</label><input class="in" id="nt" placeholder="optional" value="${esc(sv ? sv.note : '')}"></div></div>
      <div class="mf"><button class="btn primary lg" id="sv">${sv ? 'Update day close' : 'Save day close'}</button></div></div>
    <div>
      <div class="card" style="margin-bottom:16px"><h3>Other money today <small class="muted">(not in the drawer)</small></h3>
        <div class="cl info"><div>📱 UPI shop sales</div><div class="amt">${money(d.upi_sales)}</div></div><div class="cl info"><div>📱 UPI collected on Kathas</div><div class="amt">${money(d.upi_coll)}</div></div>
        <div class="cl info"><div>📒 Shop credit given<small>added to customer Kathas</small></div><div class="amt">${money(d.credit_sales)}</div></div><div class="cl info"><div>🛵 Home deliveries billed<small>added to Kathas</small></div><div class="amt">${money(d.delivery_sales)}</div></div></div>
      <div class="card"><h3>Recent closes</h3><div class="tw" style="max-height:300px;box-shadow:none"><table class="t" data-nosort><thead><tr><th>Date</th><th class="r">Expected</th><th class="r">Counted</th><th>Result</th></tr></thead><tbody>${d.history.map(h => { const df = +(h.counted - h.expected).toFixed(2); return `<tr class="click" data-d="${h.date}"><td>${fmtDate(h.date)}</td><td class="r">${money(h.expected)}</td><td class="r">${money(h.counted)}</td><td><span class="diff ${Math.abs(df) < 0.5 ? 'ok' : df > 0 ? 'over' : 'short'}" style="font-size:12px;padding:3px 10px">${Math.abs(df) < 0.5 ? 'Matched' : (df > 0 ? '+' : '') + money(df)}</span></td></tr>`; }).join('') || '<tr><td colspan="4" class="empty">No closes yet</td></tr>'}</tbody></table></div></div>
    </div></div>`;
  const num = id => parseFloat($('#' + id).value) || 0;
  const calc = () => {
    const exp = +(d.opening + d.cash_sales + d.cash_coll - num('po')).toFixed(2); $('#exp').textContent = money(exp);
    const has = $('#cnt').value !== '', df = +(num('cnt') - exp).toFixed(2);
    $('#dif').innerHTML = !has ? '<span class="muted">Enter the cash you counted</span>' : Math.abs(df) < 0.5 ? '<span class="diff ok">✓ Perfect — the drawer matches</span>' : df > 0 ? `<span class="diff over">${money(df)} extra in the drawer</span>` : `<span class="diff short">${money(-df)} short</span>`;
    $('#left').textContent = has ? money(num('cnt') - num('wd')) : '—';
    return { exp, df, has };
  };
  ['po', 'cnt', 'wd'].forEach(i => $('#' + i).addEventListener('input', calc)); calc();
  const go = dt => { D.date = dt; ROUTES.dayclose(); };
  $('#pd').onclick = () => go(addDays(D.date, -1)); $('#nd').onclick = () => go(addDays(D.date, 1)); $('#dt').onchange = e => e.target.value && go(e.target.value);
  $('tbody', view).onclick = e => { const r = e.target.closest('tr[data-d]'); if (r) go(r.dataset.d); };
  $('#sv').onclick = safe(async () => {
    const { has, df } = calc(); if (!has) throw new Error('Enter the cash you counted first');
    await api('/api/dayclose', { body: { date: D.date, paid_out: num('po'), counted: num('cnt'), withdrawn: num('wd'), note: $('#nt').value } });
    toast('Day closed ✓', 'ok'); if (Math.abs(df) < 0.5) confetti(); ROUTES.dayclose();
  });
};

/* ---------- decorate pages with the extra buttons (idempotent) ---------- */
const MARK = k => view.querySelector(`[data-dec="${k}"]`);
function addBtn(parent, key, html, fn, first = false) {
  if (!parent || MARK(key)) return;
  const b = document.createElement('button'); b.className = 'btn'; b.dataset.dec = key; b.innerHTML = html; b.onclick = fn;
  first ? parent.prepend(b) : parent.appendChild(b);
}
function decorate() {
  const h = location.hash || '#/';
  if (h === '#/' || h === '#') {
    const mini = $('.mini', view);
    if (mini && !MARK('month')) {
      const box = document.createElement('div'); box.className = 'month-strip'; box.dataset.dec = 'month'; mini.after(box);
      api('/api/dashboard').then(d => { if (!box.isConnected) return; box.innerHTML = [['chart', '', "This month's sales", d.month_sales, ''], ['card', 'b', 'Collected this month', d.month_collected, ''], ['book', 'y', 'Estimated profit', d.month_profit, d.month_profit ? '' : ' (set cost prices)']].map(([i, c, l, v, n]) => `<div class="card hov"><div class="badge ${c}">${ICO(i)}</div><div><div class="l">${l}</div><div class="v" data-count="${v}">0</div></div></div>`).join(''); countUp(box); }).catch(() => { });
    }
  } else if (h.startsWith('#/customers')) {
    const t = $('.page-h .toolbar', view);
    addBtn(t, 'imp', '⬆ Import', importModal, true); addBtn(t, 'exp', '⬇ Export', exportCustomers, true);
  } else if (h.startsWith('#/today')) {
    addBtn($('.page-h .toolbar', view), 'route', '🖨 Route sheet', printRouteSheet);
  } else if (h.startsWith('#/products')) {
    addBtn($('.page-h .toolbar', view), 'reo', '🖨 Reorder list', printReorder, true);
  } else if (h.startsWith('#/bills')) {
    const box = $('.sum-cards .card:last-child', view);
    addBtn(box, 'rem', '📲 Send reminders', () => remindModal());
    const tw = $('.tw', view);
    if (tw && !MARK('bsearch')) {
      const w = document.createElement('div'); w.dataset.dec = 'bsearch'; w.style.margin = '0 0 12px';
      w.innerHTML = '<input class="in sm" placeholder="Search customer…" style="width:260px"> <span class="chip" data-f="due">Only with dues</span>';
      tw.before(w);
      const inp = $('input', w), chip = $('.chip', w), apply = () => { const q = inp.value.toLowerCase(), due = chip.classList.contains('on'); [...$('tbody', tw).rows].forEach(r => { r.style.display = (!q || r.innerText.toLowerCase().includes(q)) && (!due || !r.innerText.includes('Settled')) ? '' : 'none'; }); };
      inp.oninput = apply; chip.onclick = () => { chip.classList.toggle('on'); apply(); };
    }
  }
}
let decQ = false;
new MutationObserver(() => { if (decQ) return; decQ = true; requestAnimationFrame(() => { decQ = false; try { decorate(); } catch (e) { } }); }).observe(view, { childList: true, subtree: true });
