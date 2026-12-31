/* Murari Store - core helpers, api, modal, router, documents */
const S = { customers: [], products: [], settings: {} };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
function money(n) {
  n = +n || 0; const a = Math.abs(n);
  return (n < -0.004 ? '-' : '') + '₹' + a.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(+a.toFixed(2)) ? 0 : 2, maximumFractionDigits: 2 });
}
const qf = n => String(+(+n).toFixed(3));
const iso = d => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const todayISO = () => iso(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const fmtDate = s => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDateY = s => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const monthLabel = m => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const addMonths = (m, n) => { const d = new Date(m + '-01T00:00:00'); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };
const curMonth = () => todayISO().slice(0, 7);
const SLOT = { morning: '☀ Morning', evening: '🌙 Evening' };

async function api(p, o = {}) {
  const h = { 'x-token': localStorage.getItem('ms:token') || '' };
  let body;
  if (o.body !== undefined) { h['content-type'] = 'application/json'; body = JSON.stringify(o.body); }
  const r = await fetch(p, { method: o.method || (body ? 'POST' : 'GET'), headers: h, body });
  if (r.status === 401) { showLock(); throw new Error('locked'); }
  let j = null; try { j = await r.json(); } catch { }
  if (!r.ok) {
    let d = j && j.detail;
    if (Array.isArray(d)) d = d.map(x => x.msg).join(', ');
    throw new Error(d || 'Something went wrong');
  }
  return j;
}
function toast(msg, kind = '', act = null) {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.innerHTML = `<span>${esc(msg)}</span>`;
  if (act) { const b = document.createElement('button'); b.textContent = act.label; b.onclick = () => { t.remove(); act.fn(); }; t.appendChild(b); }
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), act ? 6000 : kind === 'err' ? 5000 : 2800);
}
// run an async handler; show errors as toasts
const safe = fn => async (...a) => { try { return await fn(...a); } catch (e) { if (e.message !== 'locked') toast(e.message, 'err'); } };

const MODALS = [];
function openModal(html, { wide = false } = {}) {
  const o = document.createElement('div'); o.className = 'overlay';
  o.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog">${html}</div>`;
  document.body.appendChild(o);
  o.close = () => { o.remove(); const i = MODALS.indexOf(o); if (i >= 0) MODALS.splice(i, 1); };
  o.addEventListener('mousedown', e => { if (e.target === o) o.close(); });
  o.addEventListener('click', e => { if (e.target.closest('[data-close]')) o.close(); });
  MODALS.push(o);
  const f = $('input:not([type=hidden]),select', o); if (f && !wide) setTimeout(() => f.focus(), 30);
  return o;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && MODALS.length) MODALS[MODALS.length - 1].close(); });
const mhead = t => `<div class="mh"><h2>${t}</h2><button class="x" data-close>✕</button></div>`;

/* ---------- lock ---------- */
function showLock() { $('#lock').hidden = false; $('#pin').value = ''; setTimeout(() => $('#pin').focus(), 50); }
$('#lockForm').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: $('#pin').value }) });
    if (!r.ok) { $('#pinErr').textContent = 'Wrong PIN'; $('#pin').value = ''; return; }
    localStorage.setItem('ms:token', (await r.json()).token);
    $('#pinErr').textContent = ''; $('#lock').hidden = true; boot();
  } catch { $('#pinErr').textContent = 'Cannot reach the server'; }
});
$('#lockBtn').addEventListener('click', () => { localStorage.removeItem('ms:token'); fetch('/api/auth').then(r => r.json()).then(a => { if (a.pin_required) showLock(); else toast('PIN lock is off. Turn it on in Settings.'); }); });

/* ---------- shared data ---------- */
async function refreshCustomers() { S.customers = await api('/api/customers'); }
async function refreshProducts() { S.products = await api('/api/products'); }
async function refreshSettings() { S.settings = await api('/api/settings'); $('#brandName').textContent = S.settings.shop_name; document.title = S.settings.shop_name; }

/* customer picker with type-ahead */
function custPicker(host, { onPick, placeholder = 'Search customer by name, phone or route…', value = null }) {
  host.classList.add('picker');
  host.innerHTML = `<input class="in" placeholder="${placeholder}" autocomplete="off"><div class="pk-list" hidden></div>`;
  const inp = $('input', host), list = $('.pk-list', host);
  if (value) inp.value = value.name;
  const draw = () => {
    const q = inp.value.trim().toLowerCase();
    const m = S.customers.filter(c => c.active && (!q || c.name.toLowerCase().includes(q) || (c.phone || '').includes(q) || (c.route || '').toLowerCase().includes(q))).slice(0, 40);
    list.innerHTML = m.map(c => `<div class="pk-i" data-id="${c.id}"><b>${esc(c.name)}</b><span>${esc(c.route || '')}${c.balance > 0.5 ? ' · owes ' + money(c.balance) : ''}</span></div>`).join('') || '<div class="pk-e">No match</div>';
    list.hidden = false;
  };
  inp.addEventListener('focus', () => { inp.select(); draw(); });
  inp.addEventListener('input', () => { draw(); if (!inp.value) onPick(null); });
  inp.addEventListener('blur', () => setTimeout(() => list.hidden = true, 140));
  list.addEventListener('mousedown', e => {
    const i = e.target.closest('.pk-i'); if (!i) return; e.preventDefault();
    const c = S.customers.find(x => x.id == i.dataset.id); inp.value = c.name; list.hidden = true; onPick(c);
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !list.hidden) { const f = $('.pk-i', list); if (f) { e.preventDefault(); f.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); } }
  });
  return { set(c) { inp.value = c ? c.name : ''; }, focus() { inp.focus(); } };
}

/* ---------- documents (print / preview) ---------- */
function printHTML(html, receipt = false) {
  const pa = $('#printArea'); pa.className = receipt ? 'p80' : 'pa4'; pa.innerHTML = html;
  $('#pagestyle').textContent = receipt ? '@page{size:80mm auto;margin:3mm}' : '@page{size:A4;margin:12mm}';
  setTimeout(() => window.print(), 80);
}
window.addEventListener('afterprint', () => { $('#printArea').innerHTML = ''; });

function receiptHTML(s) {
  const st = S.settings;
  const paid = [];
  if (s.cash > 0) paid.push(`<div class="row"><span>Cash</span><span>${money(s.cash)}</span></div>`);
  if (s.upi > 0) paid.push(`<div class="row"><span>UPI</span><span>${money(s.upi)}</span></div>`);
  if (s.credit > 0) paid.push(`<div class="row"><span>On Katha (credit)</span><span>${money(s.credit)}</span></div>`);
  return `<div class="rc">
    <h3>${esc(st.shop_name)}</h3>
    <div class="c">${esc(st.shop_address || '')}${st.shop_phone ? '<br>Ph: ' + esc(st.shop_phone) : ''}</div><hr>
    <div class="row"><span>Bill #${s.id}</span><span>${fmtDateY(s.date)} ${esc(s.time || '')}</span></div>
    ${s.customer_name ? `<div>Customer: ${esc(s.customer_name)}</div>` : ''}<hr>
    <table>${s.items.map(i => `<tr><td colspan="2">${esc(i.item)}</td></tr><tr><td>&nbsp;&nbsp;${qf(i.qty)} ${esc(i.unit)} × ${money(i.price)}</td><td class="r">${money(i.amount)}</td></tr>`).join('')}</table><hr>
    ${s.discount > 0 ? `<div class="row"><span>Subtotal</span><span>${money(s.subtotal)}</span></div><div class="row"><span>Discount</span><span>-${money(s.discount)}</span></div>` : ''}
    <div class="row tot"><span>TOTAL</span><span>${money(s.total)}</span></div><hr>
    ${paid.join('')}
    ${s.balance_after !== undefined && s.credit > 0 ? `<div class="row"><span>Katha balance now</span><span>${money(s.balance_after)}</span></div>` : ''}<hr>
    <div class="c">${esc(st.bill_footer || 'Thank you!')}</div></div>`;
}

function itemsLine(arr) { return arr.map(i => `${esc(i.item)} ${qf(i.qty)}${esc(i.unit)}`).join(', '); }

function statementHTML(d) {
  const sh = d.shop, c = d.customer;
  const dayRows = d.days.map(x => {
    const cell = (arr, sk) => arr.length ? itemsLine(arr) : (sk ? '<span class="sk">skipped</span>' : '');
    return `<tr><td class="nowrap">${fmtDate(x.date)}</td><td>${cell(x.morning, x.skipped.includes('morning'))}</td><td>${cell(x.evening, x.skipped.includes('evening'))}</td><td class="r">${x.amount ? money(x.amount) : '-'}</td></tr>`;
  }).join('');
  const prodRows = d.products.map(p => `<tr><td>${esc(p.item)}</td><td class="r">${qf(p.qty)} ${esc(p.unit)}</td><td class="r">${money(p.price)}</td><td class="r">${money(p.amount)}</td></tr>`).join('');
  return `<div class="doc pb">
    <div class="hd"><div><h2>${esc(sh.shop_name)}</h2><div>${esc(sh.shop_address || '')}</div><div>${sh.shop_phone ? 'Ph: ' + esc(sh.shop_phone) : ''}</div></div>
    <div style="text-align:right"><h2>Katha statement</h2><div><b>${monthLabel(d.month)}</b></div><div>Date: ${fmtDateY(todayISO())}</div></div></div>
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><b style="font-size:16px">${esc(c.name)}</b><br>${esc(c.address || '')}${c.phone ? '<br>Ph: ' + esc(c.phone) : ''}</div>
    <div class="sumbox"><div><span>Previous balance</span><span>${money(d.prev_balance)}</span></div>
    <div><span>This month's purchases</span><span>${money(d.charges)}</span></div>
    <div><span>Payments / credits</span><span>-${money(d.credits)}</span></div>
    <div class="due"><span>${d.due < 0 ? 'Advance' : 'Amount due'}</span><span>${money(Math.abs(d.due))}</span></div></div></div>
    ${prodRows ? `<h4>Home delivery summary (${d.delivered_count} deliveries${d.skipped_count ? ', ' + d.skipped_count + ' skipped' : ''})</h4>
    <table><thead><tr><th>Item</th><th class="r">Quantity</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>${prodRows}</tbody></table>
    <h4>Day-wise deliveries</h4><table><thead><tr><th>Date</th><th>Morning</th><th>Evening</th><th class="r">Amount</th></tr></thead><tbody>${dayRows}</tbody></table>` : ''}
    ${d.counter.length ? `<h4>Shop purchases on credit</h4><table><thead><tr><th>Date</th><th>Items</th><th class="r">Amount</th></tr></thead><tbody>${d.counter.map(x => `<tr><td class="nowrap">${fmtDate(x.date)}</td><td>${itemsLine(x.items)}</td><td class="r">${money(x.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${d.adjustments.length ? `<h4>Adjustments</h4><table><tbody>${d.adjustments.map(x => `<tr><td>${fmtDate(x.date)}</td><td>${esc(x.note)}</td><td class="r">${money(x.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${d.payments.length ? `<h4>Payments received</h4><table><tbody>${d.payments.map(x => `<tr><td>${fmtDate(x.date)}</td><td>${esc((x.mode || '').toUpperCase())}${x.note ? ' · ' + esc(x.note) : ''}</td><td class="r">${money(x.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
    <p style="margin-top:16px">${d.due > 0 && sh.upi_id ? `Pay by UPI: <b>${esc(sh.upi_id)}</b><br>` : ''}${esc(sh.bill_footer || '')}</p></div>`;
}

function waLink(phone, text) {
  let p = String(phone || '').replace(/\D/g, ''); if (p.length === 10) p = '91' + p;
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
}
function billMessage(name, month, r) {
  const st = S.settings;
  return `Hello ${name}, your ${st.shop_name} bill for ${monthLabel(month)}:\nPrevious balance: ${money(r.prev)}\nThis month: ${money(r.charges)}\nPaid: ${money(r.credits)}\n*Amount due: ${money(r.due)}*` +
    (st.upi_id ? `\nPay by UPI: ${st.upi_id}` : '') + `\nThank you! - ${st.shop_name}`;
}

/* ---------- router ---------- */
const ROUTES = {};
function route() {
  [...MODALS].forEach(m => m.close());
  const h = location.hash.replace(/^#\/?/, '') || '';
  const [name, ...arg] = h.split('/');
  const key = name || 'dash';
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === key || (key === 'c' && a.dataset.r === 'customers')));
  $('#moreBtn').classList.toggle('on', ['payments', 'dayclose', 'products', 'reports', 'settings'].includes(key));
  const fn = ROUTES[key] || ROUTES.dash;
  view.innerHTML = '<div class="skel"></div><div class="skel" style="height:160px"></div><div class="skel"></div>';
  window.scrollTo(0, 0);
  Promise.resolve(fn(...arg)).catch(e => { if (e.message !== 'locked') { view.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message)}</div>`; } });
}
window.addEventListener('hashchange', route);

async function boot() {
  await Promise.all([refreshCustomers(), refreshProducts(), refreshSettings()]);
  route();
}
(async function start() {
  try {
    const a = await fetch('/api/auth', { headers: { 'x-token': localStorage.getItem('ms:token') || '' } }).then(r => r.json());
    $('#lockName').textContent = a.shop_name;
    if (a.pin_required && !a.ok) { showLock(); return; }
    boot();
  } catch { view.innerHTML = '<div class="empty">Cannot reach the Murari Store server. Run OPEN.command again.</div>'; }
})();

/* ================= delight layer ================= */
const AV = ['#2a9d62', '#3b82c4', '#e0872a', '#8a6fd0', '#d0527a', '#14a4b8', '#a0802a', '#5a7d3a'];
function avatar(name, size = 38) {
  let h = 0; for (const ch of name || '?') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const ini = (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return `<span class="avatar" style="background:${AV[h % AV.length]};width:${size}px;height:${size}px;font-size:${Math.round(size * .37)}px">${esc(ini)}</span>`;
}
function emojiFor(p) {
  const n = (p.name || '').toLowerCase();
  const map = [[/curd|yogurt|dahi/, '🥣'], [/milk/, '🥛'], [/water/, '💧'], [/rice/, '🍚'], [/dal|lentil/, '🫘'], [/sugar/, '🍬'], [/atta|flour|wheat/, '🌾'], [/oil/, '🫒'], [/salt/, '🧂'], [/tea/, '🍵'], [/coffee/, '☕'], [/biscuit|cookie/, '🍪'], [/egg/, '🥚'], [/bread/, '🍞'], [/soap/, '🧼'], [/detergent|wash/, '🧴'], [/ghee|butter/, '🧈'], [/paneer|cheese/, '🧀']];
  for (const [r, e] of map) if (r.test(n)) return e;
  return ({ 'Farm Milk': '🥛', 'Packaged Milk': '🥛', 'Water Tins': '💧' })[p.category] || '🛒';
}
const catClass = c => ({ 'Farm Milk': 'c-farm', 'Packaged Milk': 'c-pack', 'Water Tins': 'c-water', 'Groceries': 'c-groc' })[c] || 'c-other';

function countUp(root = view) {
  $$('[data-count]', root).forEach(el => {
    const to = +el.dataset.count, isMoney = el.dataset.fmt !== 'n', t0 = performance.now(), D = 650;
    const fin = () => { el.textContent = isMoney ? money(to) : String(to); };
    if (!to) return fin();
    const f = t => { const k = Math.min(1, (t - t0) / D), v = to * (1 - Math.pow(1 - k, 3)); if (k < 1) { el.textContent = isMoney ? money(Math.round(v)) : Math.round(v); requestAnimationFrame(f); } else fin(); };
    requestAnimationFrame(f);
  });
}

function confetti() {
  const cv = $('#fx'), ctx = cv.getContext('2d'); cv.width = innerWidth; cv.height = innerHeight;
  const cols = ['#1f8a55', '#34a96d', '#f0b429', '#ffd466', '#2b6fb3', '#d0527a'];
  const ps = Array.from({ length: 140 }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * 200, y: innerHeight * .35, vx: (Math.random() - .5) * 16, vy: -Math.random() * 15 - 4, s: 5 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: cols[Math.random() * cols.length | 0] }));
  const t0 = performance.now();
  (function fr(t) {
    const dt = t - t0; ctx.clearRect(0, 0, cv.width, cv.height);
    ps.forEach(p => { p.vy += .45; p.x += p.vx; p.y += p.vy; p.vx *= .99; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.globalAlpha = Math.max(0, 1 - dt / 2200); ctx.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * .6); ctx.restore(); });
    if (dt < 2200) requestAnimationFrame(fr); else ctx.clearRect(0, 0, cv.width, cv.height);
  })(t0);
}

/* theme */
function setTheme(t) { document.documentElement.dataset.theme = t; localStorage.setItem('ms:theme', t); $('#themeBtn').textContent = t === 'dark' ? '☀ Light' : '🌙 Dark'; }
$('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
setTheme(document.documentElement.dataset.theme);

/* mobile "More" sheet */
$('#moreBtn').onclick = () => {
  const m = openModal(mhead('More') + [['#/payments', '💰', 'Payments'], ['#/dayclose', '📖', 'Day close'], ['#/products', '📦', 'Products & stock'], ['#/reports', '📊', 'Reports'], ['#/settings', '⚙️', 'Settings']].map(([h, e, l]) => `<a class="btn" style="width:100%;justify-content:flex-start;margin-bottom:8px;padding:14px" href="${h}">${e} ${l}</a>`).join('') + `<button class="btn" id="mt" style="width:100%;margin-top:4px">Dark / light mode</button>`);
  $('#mt', m).onclick = () => $('#themeBtn').click();
};

/* command palette: Ctrl+K or / */
function openPalette() {
  if ($('#pal')) return;
  const o = document.createElement('div'); o.id = 'pal'; o.className = 'overlay pal';
  o.innerHTML = `<div class="modal pal-box"><input class="in pal-in" placeholder="Type a customer name, or a page…" autocomplete="off"><div class="pal-list"></div><div class="pal-foot"><kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>↵</kbd> open · <kbd>⇧↵</kbd> take payment · <kbd>esc</kbd> close</div></div>`;
  document.body.appendChild(o);
  o.close = () => { o.remove(); const i = MODALS.indexOf(o); if (i >= 0) MODALS.splice(i, 1); };
  MODALS.push(o); o.addEventListener('mousedown', e => { if (e.target === o) o.close(); });
  const inp = $('input', o), list = $('.pal-list', o); let items = [], sel = 0;
  const pages = [['🏠', 'Home', '#/'], ['🛵', 'Deliveries', '#/today'], ['🧾', 'Counter · new shop bill', '#/counter'], ['👥', 'Customers', '#/customers'], ['💰', 'Payments', '#/payments'], ['📖', 'Day close · count the drawer', '#/dayclose'], ['📄', 'Monthly bills', '#/bills'], ['📦', 'Products & stock', '#/products'], ['📊', 'Reports', '#/reports'], ['⚙️', 'Settings', '#/settings']];
  const acts = [['➕', 'New customer', () => customerForm(null, id => { location.hash = '#/c/' + id; })], ['➕', 'New product', () => productForm(null)], ['🌙', 'Toggle dark mode', () => $('#themeBtn').click()]];
  const draw = () => {
    const q = inp.value.trim().toLowerCase(); items = [];
    const cs = S.customers.filter(c => c.active && (!q || (c.name + ' ' + c.phone + ' ' + c.route).toLowerCase().includes(q))).slice(0, q ? 8 : 5);
    cs.forEach(c => items.push({ g: 'Customers', e: avatar(c.name, 30), t: esc(c.name), s: c.balance > 0.5 ? 'owes ' + money(c.balance) : esc(c.route || ''), go: () => { location.hash = '#/c/' + c.id; }, pay: () => paymentModal({ ...c }, () => route()) }));
    pages.filter(p => !q || p[1].toLowerCase().includes(q)).forEach(p => items.push({ g: 'Go to', e: p[0], t: p[1], go: () => { location.hash = p[2]; } }));
    acts.filter(a => !q || a[1].toLowerCase().includes(q)).forEach(a => items.push({ g: 'Actions', e: a[0], t: a[1], go: a[2] }));
    sel = Math.min(sel, Math.max(0, items.length - 1)); let last = '';
    list.innerHTML = items.map((it, i) => (it.g !== last ? `<div class="pal-h">${last = it.g}</div>` : '') + `<div class="pal-i ${i === sel ? 'on' : ''}" data-i="${i}"><span class="e">${it.e}</span><span>${it.t}</span><small>${it.s || ''}</small></div>`).join('') || '<div class="empty" style="padding:24px">Nothing found</div>';
    const on = $('.pal-i.on', list); on && on.scrollIntoView({ block: 'nearest' });
  };
  const run = (i, pay) => { const it = items[i]; if (!it) return; o.close(); (pay && it.pay ? it.pay : it.go)(); };
  inp.oninput = () => { sel = 0; draw(); };
  inp.onkeydown = e => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') run(sel, e.shiftKey);
  };
  list.onclick = e => { const r = e.target.closest('.pal-i'); if (r) run(+r.dataset.i); };
  list.onmousemove = e => { const r = e.target.closest('.pal-i'); if (r && +r.dataset.i !== sel) { sel = +r.dataset.i; $$('.pal-i', list).forEach(x => x.classList.toggle('on', x === r)); } };
  draw(); inp.focus();
}
$('#palBtn').onclick = openPalette;
document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName);
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !MODALS.length)) { e.preventDefault(); if ($('#lock').hidden) openPalette(); }
});
