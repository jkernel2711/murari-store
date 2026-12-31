"""Murari Store - one local ledger for home delivery + walk-in sales.
FastAPI + SQLite. Everything stays on this computer.
Run:  python server.py   (or double-click OPEN.command)
"""
import csv, io, os, random, secrets, socket, sqlite3, sys
import datetime as dt
from contextlib import contextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BASE = Path(__file__).resolve().parent
DATA = BASE / "data"
BACKUPS = BASE / "backups"
WEB = BASE / "web"
DATA.mkdir(exist_ok=True)
BACKUPS.mkdir(exist_ok=True)
DB = Path(os.environ.get("MURARI_DB", DATA / "murari.db"))
PORT = int(os.environ.get("MURARI_PORT", "7550"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS customers(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT DEFAULT '',
  address TEXT DEFAULT '', route TEXT DEFAULT '', seq INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1, notes TEXT DEFAULT '', pause_from TEXT, pause_to TEXT,
  credit_limit REAL DEFAULT 0, created TEXT);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT DEFAULT 'Groceries',
  unit TEXT DEFAULT 'pc', price REAL DEFAULT 0, cost REAL DEFAULT 0, low_stock REAL DEFAULT 0,
  barcode TEXT DEFAULT '', track INTEGER DEFAULT 1, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS standing(
  id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
  slot TEXT NOT NULL, qty REAL NOT NULL, days TEXT DEFAULT '0123456', every INTEGER DEFAULT 1,
  start TEXT DEFAULT '2000-01-01');
CREATE TABLE IF NOT EXISTS cust_prices(
  customer_id INTEGER, product_id INTEGER, price REAL, PRIMARY KEY(customer_id, product_id));
CREATE TABLE IF NOT EXISTS sales(
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, time TEXT, customer_id INTEGER,
  subtotal REAL, discount REAL DEFAULT 0, total REAL, cash REAL DEFAULT 0, upi REAL DEFAULT 0,
  credit REAL DEFAULT 0, voided INTEGER DEFAULT 0, created TEXT);
CREATE TABLE IF NOT EXISTS sale_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER, product_id INTEGER, item TEXT, unit TEXT,
  qty REAL, price REAL, amount REAL);
CREATE TABLE IF NOT EXISTS ledger(
  id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, date TEXT NOT NULL,
  kind TEXT NOT NULL, slot TEXT, status TEXT, product_id INTEGER, item TEXT, unit TEXT,
  qty REAL, price REAL, amount REAL NOT NULL DEFAULT 0, mode TEXT, note TEXT DEFAULT '',
  sale_id INTEGER, voided INTEGER DEFAULT 0, created TEXT);
CREATE INDEX IF NOT EXISTS ix_ledger_c ON ledger(customer_id, date);
CREATE INDEX IF NOT EXISTS ix_ledger_d ON ledger(date, kind);
CREATE TABLE IF NOT EXISTS stock_moves(
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER, date TEXT, qty REAL, reason TEXT,
  note TEXT DEFAULT '', ledger_id INTEGER, sale_id INTEGER, voided INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_stock_p ON stock_moves(product_id);
CREATE TABLE IF NOT EXISTS day_close(
  date TEXT PRIMARY KEY, opening REAL, cash_sales REAL, cash_coll REAL, upi_total REAL, paid_out REAL,
  expected REAL, counted REAL, withdrawn REAL, note TEXT, saved_at TEXT);
CREATE TABLE IF NOT EXISTS locks(month TEXT PRIMARY KEY, locked_at TEXT);
CREATE TABLE IF NOT EXISTS bills(
  customer_id INTEGER, month TEXT, generated_at TEXT, PRIMARY KEY(customer_id, month));
"""

DEFAULTS = {
    "shop_name": "Murari Store", "shop_address": "", "shop_phone": "", "upi_id": "",
    "bill_footer": "Thank you! Please pay by the 10th of the month.",
    "pin_enabled": "1", "pin": "1234", "demo": "0", "seeded": "0",
}


# --------------------------------------------------------------------------- db
@contextmanager
def conn():
    c = sqlite3.connect(DB, timeout=30)
    c.row_factory = sqlite3.Row
    try:
        yield c
        c.commit()
    except BaseException:
        c.rollback()
        raise
    finally:
        c.close()


def rows(c, sql, a=()):
    return [dict(r) for r in c.execute(sql, a).fetchall()]


def one(c, sql, a=()):
    r = c.execute(sql, a).fetchone()
    return dict(r) if r else None


def scalar(c, sql, a=(), default=0):
    r = c.execute(sql, a).fetchone()
    return r[0] if r and r[0] is not None else default


def now_iso():
    return dt.datetime.now().isoformat(timespec="seconds")


def today():
    return dt.date.today().isoformat()


def r2(x):
    return round(float(x) + 1e-9, 2)


def init_db():
    with conn() as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.executescript(SCHEMA)
        for k, v in DEFAULTS.items():
            c.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, v))


def get_settings(c):
    s = {r["key"]: r["value"] for r in c.execute("SELECT key,value FROM settings")}
    for k, v in DEFAULTS.items():
        s.setdefault(k, v)
    return s


def month_range(month):
    try:
        y, m = int(month[:4]), int(month[5:7])
        start = dt.date(y, m, 1)
    except Exception:
        raise HTTPException(400, "Bad month, use YYYY-MM")
    end = dt.date(y + (m == 12), 1 if m == 12 else m + 1, 1)
    return start.isoformat(), end.isoformat()


def check_open(c, date):
    m = date[:7]
    if c.execute("SELECT 1 FROM locks WHERE month=?", (m,)).fetchone():
        raise HTTPException(409, f"{m} is locked (bills issued). Post an adjustment dated in an open month instead, or unlock the month in Bills.")


# --------------------------------------------------------------- ledger helpers
def stock_sql():
    return "COALESCE((SELECT SUM(qty) FROM stock_moves m WHERE m.product_id=p.id AND m.voided=0),0)"


def void_ledger_where(c, where, args):
    ids = [r["id"] for r in c.execute(f"SELECT id FROM ledger WHERE voided=0 AND {where}", args)]
    for i in ids:
        c.execute("UPDATE ledger SET voided=1 WHERE id=?", (i,))
        c.execute("UPDATE stock_moves SET voided=1 WHERE ledger_id=?", (i,))
    return len(ids)


def price_for(c, cid, pid):
    r = c.execute("SELECT price FROM cust_prices WHERE customer_id=? AND product_id=?", (cid, pid)).fetchone()
    if r:
        return r[0]
    return scalar(c, "SELECT price FROM products WHERE id=?", (pid,))


def set_delivery(c, cid, date, slot, status, items):
    """Replace this customer's delivery for a date+slot. status: delivered|skipped|pending."""
    void_ledger_where(c, "customer_id=? AND date=? AND slot=? AND kind='delivery'", (cid, date, slot))
    if status == "skipped":
        c.execute("INSERT INTO ledger(customer_id,date,kind,slot,status,amount,created) VALUES(?,?,?,?,?,0,?)",
                  (cid, date, "delivery", slot, "skipped", now_iso()))
    elif status == "delivered":
        for it in items:
            qty = float(it["qty"])
            if qty <= 0:
                continue
            p = one(c, "SELECT * FROM products WHERE id=?", (it["product_id"],))
            if not p:
                raise HTTPException(400, "Unknown product")
            price = it.get("price")
            price = price_for(c, cid, p["id"]) if price is None else float(price)
            cur = c.execute(
                "INSERT INTO ledger(customer_id,date,kind,slot,status,product_id,item,unit,qty,price,amount,created)"
                " VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                (cid, date, "delivery", slot, "delivered", p["id"], p["name"], p["unit"], qty, price,
                 r2(qty * price), now_iso()))
            if p["track"]:
                c.execute("INSERT INTO stock_moves(product_id,date,qty,reason,ledger_id) VALUES(?,?,?,?,?)",
                          (p["id"], date, -qty, "delivery", cur.lastrowid))


def create_sale(c, d, date=None, time=None):
    items = d["items"]
    if not items:
        raise HTTPException(400, "Cart is empty")
    cid = d.get("customer_id") or None
    lines, subtotal = [], 0.0
    for it in items:
        p = one(c, "SELECT * FROM products WHERE id=?", (it["product_id"],))
        if not p:
            raise HTTPException(400, "Unknown product")
        qty = float(it["qty"])
        price = float(it["price"]) if it.get("price") is not None else p["price"]
        if qty <= 0:
            continue
        amt = r2(qty * price)
        subtotal += amt
        lines.append((p, qty, price, amt))
    if not lines:
        raise HTTPException(400, "Cart is empty")
    subtotal = r2(subtotal)
    discount = r2(d.get("discount") or 0)
    if discount < 0 or discount > subtotal:
        raise HTTPException(400, "Bad discount")
    total = r2(subtotal - discount)
    cash, upi, credit = r2(d.get("cash") or 0), r2(d.get("upi") or 0), r2(d.get("credit") or 0)
    if abs(cash + upi + credit - total) > 0.011:
        raise HTTPException(400, f"Payments ({cash + upi + credit}) must add up to the total ({total})")
    if credit > 0:
        if not cid:
            raise HTTPException(400, "Pick a customer to put the credit on their Katha")
        check_open(c, date or today())
    date = date or today()
    time = time or dt.datetime.now().strftime("%H:%M")
    cur = c.execute("INSERT INTO sales(date,time,customer_id,subtotal,discount,total,cash,upi,credit,created)"
                    " VALUES(?,?,?,?,?,?,?,?,?,?)", (date, time, cid, subtotal, discount, total, cash, upi, credit, now_iso()))
    sid = cur.lastrowid
    for p, qty, price, amt in lines:
        c.execute("INSERT INTO sale_items(sale_id,product_id,item,unit,qty,price,amount) VALUES(?,?,?,?,?,?,?)",
                  (sid, p["id"], p["name"], p["unit"], qty, price, amt))
        if p["track"]:
            c.execute("INSERT INTO stock_moves(product_id,date,qty,reason,sale_id) VALUES(?,?,?,?,?)",
                      (p["id"], date, -qty, "sale", sid))
    if credit > 0:
        c.execute("INSERT INTO ledger(customer_id,date,kind,amount,note,sale_id,created) VALUES(?,?,?,?,?,?,?)",
                  (cid, date, "sale", credit, f"Shop bill #{sid}", sid, now_iso()))
    return sid


def get_sale(c, sid):
    s = one(c, "SELECT s.*, c.name AS customer_name, c.phone AS customer_phone FROM sales s "
               "LEFT JOIN customers c ON c.id=s.customer_id WHERE s.id=?", (sid,))
    if not s:
        raise HTTPException(404, "Bill not found")
    s["items"] = rows(c, "SELECT * FROM sale_items WHERE sale_id=? ORDER BY id", (sid,))
    s["bill_no"] = sid
    return s


def balances(c, cid=None):
    if cid:
        return round(scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND customer_id=?", (cid,)), 2)
    return {r["customer_id"]: round(r["b"], 2) for r in
            c.execute("SELECT customer_id, SUM(amount) b FROM ledger WHERE voided=0 GROUP BY customer_id")}


# ----------------------------------------------------------------------- models
class CustomerIn(BaseModel):
    name: str
    phone: str = ""
    address: str = ""
    route: str = ""
    seq: int = 0
    active: int = 1
    notes: str = ""
    pause_from: Optional[str] = None
    pause_to: Optional[str] = None
    credit_limit: float = 0


class StandingIn(BaseModel):
    product_id: int
    slot: str
    qty: float
    days: str = "0123456"
    every: int = 1
    start: str = "2000-01-01"


class PriceIn(BaseModel):
    product_id: int
    price: float


class ProductIn(BaseModel):
    name: str
    category: str = "Groceries"
    unit: str = "pc"
    price: float = 0
    cost: float = 0
    low_stock: float = 0
    barcode: str = ""
    track: int = 1
    active: int = 1


class StockIn(BaseModel):
    mode: str = "add"  # add | set
    qty: float
    cost: Optional[float] = None
    note: str = ""


class ItemIn(BaseModel):
    product_id: int
    qty: float
    price: Optional[float] = None


class DeliveryIn(BaseModel):
    customer_id: int
    date: str
    slot: str
    status: str
    items: list[ItemIn] = []


class BulkIn(BaseModel):
    date: str
    slot: str
    customer_ids: list[int]


class SaleIn(BaseModel):
    items: list[ItemIn]
    discount: float = 0
    customer_id: Optional[int] = None
    cash: float = 0
    upi: float = 0
    credit: float = 0


class PaymentIn(BaseModel):
    customer_id: int
    amount: float
    mode: str = "cash"
    date: Optional[str] = None
    note: str = ""


class AdjustIn(BaseModel):
    customer_id: int
    amount: float  # + adds to what they owe, - reduces
    date: Optional[str] = None
    note: str = ""


class MonthIn(BaseModel):
    month: str


# -------------------------------------------------------------------------- app
app = FastAPI(title="Murari Store")
TOKENS = set()
OPEN_PATHS = {"/api/login", "/api/auth", "/api/health"}


@app.middleware("http")
async def guard(request: Request, call_next):
    p = request.url.path
    if p.startswith("/api/") and p not in OPEN_PATHS:
        with conn() as c:
            need = get_settings(c)["pin_enabled"] == "1"
        if need and request.headers.get("x-token") not in TOKENS:
            return JSONResponse({"detail": "locked"}, status_code=401)
    return await call_next(request)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/auth")
def auth_status(request: Request):
    with conn() as c:
        s = get_settings(c)
    need = s["pin_enabled"] == "1"
    return {"pin_required": need, "ok": (not need) or request.headers.get("x-token") in TOKENS,
            "shop_name": s["shop_name"]}


@app.post("/api/login")
def login(d: dict):
    with conn() as c:
        s = get_settings(c)
    if s["pin_enabled"] != "1" or str(d.get("pin", "")) == s["pin"]:
        t = secrets.token_hex(16)
        TOKENS.add(t)
        return {"token": t}
    raise HTTPException(403, "Wrong PIN")


# --- settings
@app.get("/api/settings")
def settings_get():
    with conn() as c:
        s = get_settings(c)
    s.pop("pin", None)
    s["lan"] = lan_urls()
    return s


@app.put("/api/settings")
def settings_put(d: dict):
    ok = {"shop_name", "shop_address", "shop_phone", "upi_id", "bill_footer", "pin_enabled", "pin"}
    with conn() as c:
        for k, v in d.items():
            if k in ok:
                if k == "pin" and (not str(v).strip()):
                    continue
                c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)", (k, str(v)))
    return {"ok": True}


def lan_urls():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        return f"http://{ip}:{PORT}"
    except Exception:
        return ""


# --- customers
@app.get("/api/customers")
def customers_list():
    with conn() as c:
        bal = balances(c)
        last = {r["customer_id"]: r["d"] for r in c.execute(
            "SELECT customer_id, MAX(date) d FROM ledger WHERE voided=0 AND kind='payment' GROUP BY customer_id")}
        n_st = {r["customer_id"]: r["n"] for r in c.execute("SELECT customer_id, COUNT(*) n FROM standing GROUP BY customer_id")}
        out = rows(c, "SELECT * FROM customers ORDER BY active DESC, route, seq, name")
        for x in out:
            x["balance"] = bal.get(x["id"], 0)
            x["last_payment"] = last.get(x["id"])
            x["standing_count"] = n_st.get(x["id"], 0)
        return out


@app.post("/api/customers")
def customers_add(d: CustomerIn):
    if not d.name.strip():
        raise HTTPException(400, "Name needed")
    with conn() as c:
        cur = c.execute("INSERT INTO customers(name,phone,address,route,seq,active,notes,pause_from,pause_to,credit_limit,created)"
                        " VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                        (d.name.strip(), d.phone, d.address, d.route, d.seq, d.active, d.notes,
                         d.pause_from or None, d.pause_to or None, d.credit_limit, now_iso()))
        return {"id": cur.lastrowid}


@app.get("/api/customers/{cid}")
def customer_get(cid: int):
    with conn() as c:
        cu = one(c, "SELECT * FROM customers WHERE id=?", (cid,))
        if not cu:
            raise HTTPException(404, "No such customer")
        cu["balance"] = balances(c, cid)
        cu["standing"] = rows(c, "SELECT s.*, p.name AS item, p.unit, p.price AS list_price FROM standing s "
                                 "JOIN products p ON p.id=s.product_id WHERE s.customer_id=? ORDER BY s.slot, p.name", (cid,))
        cu["prices"] = rows(c, "SELECT cp.product_id, cp.price, p.name, p.unit, p.price AS list_price FROM cust_prices cp "
                               "JOIN products p ON p.id=cp.product_id WHERE cp.customer_id=?", (cid,))
        return cu


@app.put("/api/customers/{cid}")
def customer_put(cid: int, d: CustomerIn):
    with conn() as c:
        c.execute("UPDATE customers SET name=?,phone=?,address=?,route=?,seq=?,active=?,notes=?,pause_from=?,pause_to=?,credit_limit=? WHERE id=?",
                  (d.name.strip(), d.phone, d.address, d.route, d.seq, d.active, d.notes,
                   d.pause_from or None, d.pause_to or None, d.credit_limit, cid))
    return {"ok": True}


@app.put("/api/customers/{cid}/standing")
def standing_put(cid: int, items: list[StandingIn]):
    with conn() as c:
        c.execute("DELETE FROM standing WHERE customer_id=?", (cid,))
        for s in items:
            if s.qty > 0 and s.slot in ("morning", "evening"):
                c.execute("INSERT INTO standing(customer_id,product_id,slot,qty,days,every,start) VALUES(?,?,?,?,?,?,?)",
                          (cid, s.product_id, s.slot, s.qty, s.days or "0123456", max(1, s.every), s.start or "2000-01-01"))
    return {"ok": True}


@app.put("/api/customers/{cid}/prices")
def prices_put(cid: int, items: list[PriceIn]):
    with conn() as c:
        c.execute("DELETE FROM cust_prices WHERE customer_id=?", (cid,))
        for p in items:
            c.execute("INSERT OR REPLACE INTO cust_prices(customer_id,product_id,price) VALUES(?,?,?)", (cid, p.product_id, p.price))
    return {"ok": True}


@app.get("/api/customers/{cid}/ledger")
def customer_ledger(cid: int, month: Optional[str] = None):
    with conn() as c:
        allrows = rows(c, "SELECT * FROM ledger WHERE customer_id=? AND voided=0 ORDER BY date, id", (cid,))
        run = 0.0
        for r in allrows:
            run = round(run + r["amount"], 2)
            r["balance"] = run
        if month:
            s, e = month_range(month)
            opening = round(sum(r["amount"] for r in allrows if r["date"] < s), 2)
            allrows = [r for r in allrows if s <= r["date"] < e]
            return {"opening": opening, "rows": allrows}
        return {"opening": 0, "rows": allrows}


# --- products
@app.get("/api/products")
def products_list():
    with conn() as c:
        return rows(c, f"SELECT p.*, {stock_sql()} AS stock FROM products p ORDER BY p.active DESC, p.category, p.name")


@app.post("/api/products")
def products_add(d: ProductIn):
    if not d.name.strip():
        raise HTTPException(400, "Name needed")
    with conn() as c:
        cur = c.execute("INSERT INTO products(name,category,unit,price,cost,low_stock,barcode,track,active) VALUES(?,?,?,?,?,?,?,?,?)",
                        (d.name.strip(), d.category, d.unit, d.price, d.cost, d.low_stock, d.barcode.strip(), d.track, d.active))
        return {"id": cur.lastrowid}


@app.put("/api/products/{pid}")
def products_put(pid: int, d: ProductIn):
    with conn() as c:
        c.execute("UPDATE products SET name=?,category=?,unit=?,price=?,cost=?,low_stock=?,barcode=?,track=?,active=? WHERE id=?",
                  (d.name.strip(), d.category, d.unit, d.price, d.cost, d.low_stock, d.barcode.strip(), d.track, d.active, pid))
    return {"ok": True}


@app.post("/api/products/{pid}/stock")
def product_stock(pid: int, d: StockIn):
    with conn() as c:
        cur_stock = scalar(c, "SELECT SUM(qty) FROM stock_moves WHERE product_id=? AND voided=0", (pid,))
        delta = d.qty if d.mode == "add" else d.qty - cur_stock
        reason = "purchase" if d.mode == "add" and d.qty > 0 else "adjust"
        if d.mode == "add" and d.qty < 0:
            reason = "wastage"
        c.execute("INSERT INTO stock_moves(product_id,date,qty,reason,note) VALUES(?,?,?,?,?)", (pid, today(), delta, reason, d.note))
        if d.cost is not None and d.cost > 0:
            c.execute("UPDATE products SET cost=? WHERE id=?", (d.cost, pid))
    return {"ok": True}


# --- delivery sheet
def applicable(so, date):
    d = dt.date.fromisoformat(date)
    if str(d.weekday()) not in (so["days"] or "0123456"):
        return False
    st = dt.date.fromisoformat(so["start"] or "2000-01-01")
    if d < st:
        return False
    return (d - st).days % max(1, so["every"] or 1) == 0


@app.get("/api/sheet")
def sheet(date: str, slot: str):
    with conn() as c:
        cust = {x["id"]: x for x in rows(c, "SELECT * FROM customers WHERE active=1")}
        bal = balances(c)
        expected = {}
        for so in rows(c, "SELECT s.*, p.name AS item, p.unit, p.price AS list_price FROM standing s JOIN products p ON p.id=s.product_id WHERE s.slot=?", (slot,)):
            if so["customer_id"] in cust and applicable(so, date):
                pr = c.execute("SELECT price FROM cust_prices WHERE customer_id=? AND product_id=?", (so["customer_id"], so["product_id"])).fetchone()
                expected.setdefault(so["customer_id"], []).append(
                    {"product_id": so["product_id"], "name": so["item"], "unit": so["unit"], "qty": so["qty"],
                     "price": pr[0] if pr else so["list_price"]})
        done = {}
        for r in rows(c, "SELECT * FROM ledger WHERE voided=0 AND kind='delivery' AND date=? AND slot=?", (date, slot)):
            done.setdefault(r["customer_id"], []).append(r)
        out, paused = [], []
        for cid in set(expected) | set(done):
            cu = cust.get(cid)
            if not cu:
                continue
            is_paused = bool(cu["pause_from"] and cu["pause_to"] and cu["pause_from"] <= date <= cu["pause_to"])
            ex = expected.get(cid, [])
            dn = done.get(cid)
            if dn:
                skipped = any(r["status"] == "skipped" for r in dn)
                status = "skipped" if skipped else "delivered"
                items = [] if skipped else [{"product_id": r["product_id"], "name": r["item"], "unit": r["unit"], "qty": r["qty"], "price": r["price"]} for r in dn]
            else:
                status, items = "pending", ex
            row = {"customer_id": cid, "name": cu["name"], "route": cu["route"], "seq": cu["seq"], "phone": cu["phone"],
                   "address": cu["address"], "notes": cu["notes"], "status": status, "items": items, "expected": ex,
                   "total": r2(sum(i["qty"] * i["price"] for i in items)), "balance": bal.get(cid, 0)}
            if is_paused and not dn:
                row["status"] = "paused"
                paused.append(row)
            else:
                out.append(row)
        out.sort(key=lambda r: (r["route"], r["seq"], r["name"]))
        paused.sort(key=lambda r: r["name"])
        return {"rows": out, "paused": paused}


@app.post("/api/deliveries/set")
def deliveries_set(d: DeliveryIn):
    if d.slot not in ("morning", "evening") or d.status not in ("delivered", "skipped", "pending"):
        raise HTTPException(400, "Bad slot/status")
    with conn() as c:
        check_open(c, d.date)
        set_delivery(c, d.customer_id, d.date, d.slot, d.status, [i.model_dump() for i in d.items])
    return {"ok": True}


@app.post("/api/deliveries/bulk")
def deliveries_bulk(d: BulkIn):
    with conn() as c:
        check_open(c, d.date)
        n = 0
        for cid in d.customer_ids:
            ex = []
            for so in rows(c, "SELECT * FROM standing WHERE customer_id=? AND slot=?", (cid, d.slot)):
                if applicable(so, d.date):
                    ex.append({"product_id": so["product_id"], "qty": so["qty"], "price": None})
            if ex:
                set_delivery(c, cid, d.date, d.slot, "delivered", ex)
                n += 1
    return {"count": n}


# --- counter sales
@app.post("/api/sales")
def sales_add(d: SaleIn):
    with conn() as c:
        sid = create_sale(c, d.model_dump())
        return get_sale(c, sid)


@app.get("/api/sales")
def sales_list(date: Optional[str] = None):
    date = date or today()
    with conn() as c:
        return rows(c, "SELECT s.*, c.name AS customer_name FROM sales s LEFT JOIN customers c ON c.id=s.customer_id "
                       "WHERE s.date=? ORDER BY s.id DESC", (date,))


@app.get("/api/sales/{sid}")
def sales_get(sid: int):
    with conn() as c:
        return get_sale(c, sid)


@app.post("/api/sales/{sid}/void")
def sales_void(sid: int):
    with conn() as c:
        s = get_sale(c, sid)
        if s["voided"]:
            return {"ok": True}
        if s["credit"] > 0:
            check_open(c, s["date"])
        c.execute("UPDATE sales SET voided=1 WHERE id=?", (sid,))
        c.execute("UPDATE ledger SET voided=1 WHERE sale_id=?", (sid,))
        c.execute("UPDATE stock_moves SET voided=1 WHERE sale_id=?", (sid,))
    return {"ok": True}


# --- payments / adjustments
@app.post("/api/payments")
def payments_add(d: PaymentIn):
    if d.amount <= 0:
        raise HTTPException(400, "Amount must be more than zero")
    date = d.date or today()
    with conn() as c:
        check_open(c, date)
        cur = c.execute("INSERT INTO ledger(customer_id,date,kind,amount,mode,note,created) VALUES(?,?,?,?,?,?,?)",
                        (d.customer_id, date, "payment", -r2(d.amount), d.mode, d.note, now_iso()))
        return {"id": cur.lastrowid, "balance": balances(c, d.customer_id)}


@app.post("/api/adjustments")
def adjust_add(d: AdjustIn):
    if d.amount == 0:
        raise HTTPException(400, "Amount can't be zero")
    date = d.date or today()
    with conn() as c:
        check_open(c, date)
        cur = c.execute("INSERT INTO ledger(customer_id,date,kind,amount,note,created) VALUES(?,?,?,?,?,?)",
                        (d.customer_id, date, "adjust", r2(d.amount), d.note or "Adjustment", now_iso()))
        return {"id": cur.lastrowid, "balance": balances(c, d.customer_id)}


@app.post("/api/ledger/{lid}/void")
def ledger_void(lid: int):
    with conn() as c:
        r = one(c, "SELECT * FROM ledger WHERE id=?", (lid,))
        if not r:
            raise HTTPException(404, "Not found")
        if r["kind"] in ("sale", "delivery"):
            raise HTTPException(400, "Void shop bills from Counter, and change deliveries from Today")
        check_open(c, r["date"])
        c.execute("UPDATE ledger SET voided=1 WHERE id=?", (lid,))
    return {"ok": True}


@app.get("/api/payments")
def payments_recent(limit: int = 40):
    with conn() as c:
        return rows(c, "SELECT l.*, c.name AS customer_name FROM ledger l JOIN customers c ON c.id=l.customer_id "
                       "WHERE l.voided=0 AND l.kind='payment' ORDER BY l.date DESC, l.id DESC LIMIT ?", (limit,))


# --- statements & bills
def statement(c, cid, month):
    cu = one(c, "SELECT * FROM customers WHERE id=?", (cid,))
    if not cu:
        raise HTTPException(404, "No such customer")
    s, e = month_range(month)
    prev = round(scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND customer_id=? AND date<?", (cid, s)), 2)
    L = rows(c, "SELECT * FROM ledger WHERE voided=0 AND customer_id=? AND date>=? AND date<? ORDER BY date, id", (cid, s, e))
    days, prod, counter, pays, adjs = {}, {}, [], [], []
    delivered_n = skipped_n = 0
    for r in L:
        if r["kind"] == "delivery":
            d = days.setdefault(r["date"], {"date": r["date"], "morning": [], "evening": [], "skipped": [], "amount": 0})
            if r["status"] == "skipped":
                d["skipped"].append(r["slot"])
                skipped_n += 1
            else:
                d[r["slot"]].append({"item": r["item"], "unit": r["unit"], "qty": r["qty"], "price": r["price"], "amount": r["amount"]})
                d["amount"] = r2(d["amount"] + r["amount"])
                k = (r["item"], r["unit"], r["price"])
                pr = prod.setdefault(k, {"item": r["item"], "unit": r["unit"], "price": r["price"], "qty": 0, "amount": 0})
                pr["qty"] = round(pr["qty"] + r["qty"], 3)
                pr["amount"] = r2(pr["amount"] + r["amount"])
                delivered_n += 1
        elif r["kind"] == "sale":
            counter.append({"id": r["id"], "date": r["date"], "note": r["note"], "amount": r["amount"], "sale_id": r["sale_id"]})
        elif r["kind"] == "payment":
            pays.append({"id": r["id"], "date": r["date"], "mode": r["mode"], "amount": -r["amount"], "note": r["note"]})
        else:
            adjs.append({"id": r["id"], "date": r["date"], "amount": r["amount"], "note": r["note"]})
    charges = r2(sum(r["amount"] for r in L if r["amount"] > 0))
    credits = r2(-sum(r["amount"] for r in L if r["amount"] < 0))
    # attach shop-bill items so the bill can show what was bought
    for x in counter:
        x["items"] = rows(c, "SELECT item, unit, qty, price, amount FROM sale_items WHERE sale_id=?", (x["sale_id"],)) if x["sale_id"] else []
    st = get_settings(c)
    return {
        "customer": cu, "month": month, "prev_balance": prev, "charges": charges, "credits": credits,
        "due": r2(prev + charges - credits), "days": [days[k] for k in sorted(days)],
        "products": sorted(prod.values(), key=lambda x: x["item"]), "counter": counter, "payments": pays,
        "adjustments": adjs, "delivered_count": delivered_n, "skipped_count": skipped_n,
        "locked": bool(c.execute("SELECT 1 FROM locks WHERE month=?", (month,)).fetchone()),
        "shop": {k: st[k] for k in ("shop_name", "shop_address", "shop_phone", "upi_id", "bill_footer")},
    }


@app.get("/api/statement/{cid}/{month}")
def statement_get(cid: int, month: str):
    with conn() as c:
        return statement(c, cid, month)


def bills_rows(c, month):
    s, e = month_range(month)
    prev = {r["customer_id"]: r["v"] for r in c.execute("SELECT customer_id, SUM(amount) v FROM ledger WHERE voided=0 AND date<? GROUP BY customer_id", (s,))}
    ch = {r["customer_id"]: r["v"] for r in c.execute("SELECT customer_id, SUM(amount) v FROM ledger WHERE voided=0 AND date>=? AND date<? AND amount>0 GROUP BY customer_id", (s, e))}
    cr = {r["customer_id"]: -r["v"] for r in c.execute("SELECT customer_id, SUM(amount) v FROM ledger WHERE voided=0 AND date>=? AND date<? AND amount<0 GROUP BY customer_id", (s, e))}
    sk = {r["customer_id"]: r["n"] for r in c.execute("SELECT customer_id, COUNT(*) n FROM ledger WHERE voided=0 AND status='skipped' AND date>=? AND date<? GROUP BY customer_id", (s, e))}
    gen = {r["customer_id"]: r["generated_at"] for r in c.execute("SELECT customer_id, generated_at FROM bills WHERE month=?", (month,))}
    out = []
    for cu in rows(c, "SELECT id,name,phone,route,active FROM customers ORDER BY route, seq, name"):
        i = cu["id"]
        p, a, b = round(prev.get(i, 0), 2), round(ch.get(i, 0), 2), round(cr.get(i, 0), 2)
        if not (p or a or b):
            continue
        out.append({**cu, "prev": p, "charges": a, "credits": b, "due": r2(p + a - b),
                    "skipped": sk.get(i, 0), "generated_at": gen.get(i)})
    return out


@app.get("/api/bills")
def bills_list(month: str):
    with conn() as c:
        return {"month": month, "locked": bool(c.execute("SELECT 1 FROM locks WHERE month=?", (month,)).fetchone()),
                "rows": bills_rows(c, month)}


@app.post("/api/bills/generate")
def bills_generate(d: MonthIn):
    with conn() as c:
        rs = bills_rows(c, d.month)
        for r in rs:
            c.execute("INSERT OR REPLACE INTO bills(customer_id,month,generated_at) VALUES(?,?,?)", (r["id"], d.month, now_iso()))
        return {"count": len(rs), "total_due": r2(sum(max(0, r["due"]) for r in rs))}


@app.post("/api/bills/lock")
def bills_lock(d: MonthIn):
    with conn() as c:
        month_range(d.month)
        c.execute("INSERT OR REPLACE INTO locks(month,locked_at) VALUES(?,?)", (d.month, now_iso()))
        for r in bills_rows(c, d.month):
            c.execute("INSERT OR IGNORE INTO bills(customer_id,month,generated_at) VALUES(?,?,?)", (r["id"], d.month, now_iso()))
    return {"ok": True}


@app.post("/api/bills/unlock")
def bills_unlock(d: MonthIn):
    with conn() as c:
        c.execute("DELETE FROM locks WHERE month=?", (d.month,))
    return {"ok": True}


# --- reports
def table(title, columns, data, summary=None, money_cols=()):
    return {"title": title, "columns": columns, "rows": data, "summary": summary or [], "money_cols": list(money_cols)}


@app.get("/api/reports/{name}")
def report(name: str, date: Optional[str] = None, month: Optional[str] = None, frm: Optional[str] = None, to: Optional[str] = None):
    date = date or today()
    with conn() as c:
        if name == "daily":
            dl = scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND kind='delivery' AND date=?", (date,))
            cs = one(c, "SELECT COALESCE(SUM(total),0) t, COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi, COALESCE(SUM(credit),0) cr, COUNT(*) n FROM sales WHERE voided=0 AND date=?", (date,))
            coll = rows(c, "SELECT mode, -SUM(amount) v FROM ledger WHERE voided=0 AND kind='payment' AND date=? GROUP BY mode", (date,))
            coll_t = r2(sum(x["v"] for x in coll))
            nd = scalar(c, "SELECT COUNT(DISTINCT customer_id||slot) FROM ledger WHERE voided=0 AND kind='delivery' AND status='delivered' AND date=?", (date,))
            ns = scalar(c, "SELECT COUNT(*) FROM ledger WHERE voided=0 AND status='skipped' AND date=?", (date,))
            prod = rows(c, """SELECT item, unit, SUM(q) qty, SUM(a) amount FROM (
                SELECT item, unit, qty q, amount a FROM ledger WHERE voided=0 AND kind='delivery' AND status='delivered' AND date=?
                UNION ALL SELECT si.item, si.unit, si.qty, si.amount FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE s.voided=0 AND s.date=?)
                GROUP BY item, unit ORDER BY amount DESC""", (date, date))
            summ = [("Home delivery sales", dl), ("Shop sales", cs["t"]), ("Total sales", r2(dl + cs["t"])),
                    ("Shop cash", cs["cash"]), ("Shop UPI", cs["upi"]), ("Shop credit", cs["cr"]),
                    ("Katha payments received", coll_t), ("Deliveries done", nd), ("Skipped", ns)]
            return table(f"Daily report - {date}", ["Product", "Unit", "Qty sold", "Amount"],
                         [[p["item"], p["unit"], round(p["qty"], 2), r2(p["amount"])] for p in prod],
                         [{"label": a, "value": b, "money": a not in ("Deliveries done", "Skipped")} for a, b in summ], [3])
        if name == "monthly":
            month = month or today()[:7]
            s, e = month_range(month)
            dl = {r["date"]: r["v"] for r in c.execute("SELECT date, SUM(amount) v FROM ledger WHERE voided=0 AND kind='delivery' AND date>=? AND date<? GROUP BY date", (s, e))}
            cs = {r["date"]: (r["t"], r["n"]) for r in c.execute("SELECT date, SUM(total) t, COUNT(*) n FROM sales WHERE voided=0 AND date>=? AND date<? GROUP BY date", (s, e))}
            co = {r["date"]: -r["v"] for r in c.execute("SELECT date, SUM(amount) v FROM ledger WHERE voided=0 AND kind='payment' AND date>=? AND date<? GROUP BY date", (s, e))}
            days = sorted(set(dl) | set(cs) | set(co))
            data = [[d, r2(dl.get(d, 0)), r2(cs.get(d, (0, 0))[0]), cs.get(d, (0, 0))[1], r2(dl.get(d, 0) + cs.get(d, (0, 0))[0]), r2(co.get(d, 0))] for d in days]
            td, tc, tt, tp = (r2(sum(x[i] for x in data)) for i in (1, 2, 4, 5))
            return table(f"Monthly report - {month}", ["Date", "Home delivery", "Shop sales", "Shop bills", "Total sales", "Katha collected"], data,
                         [{"label": "Home delivery", "value": td, "money": True}, {"label": "Shop sales", "value": tc, "money": True},
                          {"label": "Total sales", "value": tt, "money": True}, {"label": "Katha collected", "value": tp, "money": True}], [1, 2, 4, 5])
        if name == "products":
            frm, to = frm or today()[:7] + "-01", to or today()
            prod = rows(c, """SELECT item, unit, SUM(dq) dq, SUM(cq) cq, SUM(a) a FROM (
                SELECT item, unit, qty dq, 0 cq, amount a FROM ledger WHERE voided=0 AND kind='delivery' AND status='delivered' AND date BETWEEN ? AND ?
                UNION ALL SELECT si.item, si.unit, 0, si.qty, si.amount FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE s.voided=0 AND s.date BETWEEN ? AND ?)
                GROUP BY item, unit ORDER BY a DESC""", (frm, to, frm, to))
            data = [[p["item"], p["unit"], round(p["dq"], 2), round(p["cq"], 2), round(p["dq"] + p["cq"], 2), r2(p["a"])] for p in prod]
            return table(f"Product sales - {frm} to {to}", ["Product", "Unit", "Delivered", "At shop", "Total qty", "Revenue"], data,
                         [{"label": "Revenue", "value": r2(sum(x[5] for x in data)), "money": True}], [5])
        if name == "outstanding":
            bal = balances(c)
            td = dt.date.today()
            cust = {x["id"]: x for x in rows(c, "SELECT * FROM customers")}
            last = {r["customer_id"]: r["d"] for r in c.execute("SELECT customer_id, MAX(date) d FROM ledger WHERE voided=0 AND kind='payment' GROUP BY customer_id")}
            data, tot = [], [0, 0, 0, 0, 0]
            for cid, b in sorted(bal.items(), key=lambda kv: -kv[1]):
                if b <= 0.005 or cid not in cust:
                    continue
                rem, bk = b, [0, 0, 0, 0]
                for ch in c.execute("SELECT date, amount FROM ledger WHERE voided=0 AND customer_id=? AND amount>0 ORDER BY date DESC, id DESC", (cid,)):
                    if rem <= 0.005:
                        break
                    take = min(rem, ch["amount"])
                    age = (td - dt.date.fromisoformat(ch["date"])).days
                    bk[0 if age <= 30 else 1 if age <= 60 else 2 if age <= 90 else 3] += take
                    rem -= take
                bk[3] += max(0, rem)
                bk = [r2(x) for x in bk]
                cu = cust[cid]
                data.append([cu["name"], cu["phone"], cu["route"], r2(b), *bk, last.get(cid, "-")])
                tot = [tot[0] + b] + [tot[i + 1] + bk[i] for i in range(4)]
            return table("Customer-wise outstanding", ["Customer", "Phone", "Route", "Outstanding", "0-30 days", "31-60", "61-90", "90+", "Last payment"], data,
                         [{"label": "Total outstanding", "value": r2(tot[0]), "money": True}, {"label": "Customers with dues", "value": len(data)},
                          {"label": "Older than 60 days", "value": r2(tot[3] + tot[4]), "money": True}], [3, 4, 5, 6, 7])
        if name == "collections":
            frm, to = frm or today()[:7] + "-01", to or today()
            pr = rows(c, "SELECT l.date, c.name, l.mode, -l.amount amt, l.note FROM ledger l JOIN customers c ON c.id=l.customer_id WHERE l.voided=0 AND l.kind='payment' AND l.date BETWEEN ? AND ? ORDER BY l.date DESC, l.id DESC", (frm, to))
            data = [[p["date"], p["name"], (p["mode"] or "").upper(), r2(p["amt"]), p["note"]] for p in pr]
            by = {}
            for p in pr:
                by[(p["mode"] or "other").upper()] = by.get((p["mode"] or "other").upper(), 0) + p["amt"]
            summ = [{"label": "Total collected", "value": r2(sum(by.values())), "money": True}] + [{"label": k, "value": r2(v), "money": True} for k, v in by.items()]
            return table(f"Payments collected - {frm} to {to}", ["Date", "Customer", "Mode", "Amount", "Note"], data, summ, [3])
        if name == "profit":
            frm, to = frm or today()[:7] + "-01", to or today()
            prod, disc = profit_rows(c, frm, to)
            data = []
            for p_ in prod:
                pf = p_["rev"] - p_["cost"]
                data.append([p_["item"], p_["unit"], round(p_["qty"], 2), r2(p_["rev"]), r2(p_["cost"]), r2(pf), round(pf / p_["rev"] * 100, 1) if p_["rev"] else 0])
            rev, cost = r2(sum(x[3] for x in data)), r2(sum(x[4] for x in data))
            return table(f"Profit estimate - {frm} to {to}", ["Product", "Unit", "Qty", "Revenue", "Cost", "Profit", "Margin %"], data,
                         [{"label": "Revenue", "value": rev, "money": True}, {"label": "Cost of goods", "value": cost, "money": True},
                          {"label": "Discounts given", "value": disc, "money": True},
                          {"label": "Estimated profit", "value": r2(rev - cost - disc), "money": True}], [3, 4, 5])
        if name == "stock":
            ps = rows(c, f"SELECT p.*, {stock_sql()} stock FROM products p WHERE p.active=1 AND p.track=1 ORDER BY p.category, p.name")
            data = [[p["name"], p["category"], p["unit"], round(p["stock"], 2), p["low_stock"], "LOW" if p["stock"] <= p["low_stock"] else "ok", r2(max(0, p["stock"]) * p["cost"])] for p in ps]
            return table("Stock report", ["Product", "Category", "Unit", "In stock", "Alert at", "Status", "Value (cost)"], data,
                         [{"label": "Items low", "value": sum(1 for x in data if x[5] == "LOW")}, {"label": "Stock value", "value": r2(sum(x[6] for x in data)), "money": True}], [6])
        if name == "skipped":
            month = month or today()[:7]
            s, e = month_range(month)
            rs = rows(c, "SELECT c.name, l.date, l.slot FROM ledger l JOIN customers c ON c.id=l.customer_id WHERE l.voided=0 AND l.status='skipped' AND l.date>=? AND l.date<? ORDER BY c.name, l.date", (s, e))
            g = {}
            for r in rs:
                g.setdefault(r["name"], []).append(r["date"][8:] + ("M" if r["slot"] == "morning" else "E"))
            data = sorted(([k, len(v), ", ".join(v)] for k, v in g.items()), key=lambda x: -x[1])
            return table(f"Skipped deliveries - {month}", ["Customer", "Skipped", "Days (M=morning, E=evening)"], data,
                         [{"label": "Total skipped", "value": len(rs)}])
    raise HTTPException(404, "Unknown report")


@app.get("/api/dashboard")
def dashboard():
    td = today()
    with conn() as c:
        dl = scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND kind='delivery' AND date=?", (td,))
        cs = scalar(c, "SELECT SUM(total) FROM sales WHERE voided=0 AND date=?", (td,))
        coll = -scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND kind='payment' AND date=?", (td,))
        bal = balances(c)
        owed = r2(sum(v for v in bal.values() if v > 0))
        names = {r["id"]: r["name"] for r in c.execute("SELECT id,name FROM customers")}
        top = sorted(((names.get(k, "?"), v, k) for k, v in bal.items() if v > 0), key=lambda x: -x[1])[:6]
        week = []
        for i in range(6, -1, -1):
            d = (dt.date.today() - dt.timedelta(days=i)).isoformat()
            a = scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND kind='delivery' AND date=?", (d,))
            b = scalar(c, "SELECT SUM(total) FROM sales WHERE voided=0 AND date=?", (d,))
            week.append({"date": d, "delivery": r2(a), "shop": r2(b)})
        low = rows(c, f"SELECT * FROM (SELECT p.id,p.name,p.unit,p.low_stock, {stock_sql()} stock FROM products p WHERE p.active=1 AND p.track=1) WHERE stock<=low_stock ORDER BY stock LIMIT 8")
        prog = {}
        for slot in ("morning", "evening"):
            sh = sheet(td, slot)["rows"]
            prog[slot] = {"total": len(sh), "delivered": sum(1 for r in sh if r["status"] == "delivered"),
                          "skipped": sum(1 for r in sh if r["status"] == "skipped")}
        ms = td[:7] + "-01"
        m_del = scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND kind='delivery' AND date>=?", (ms,))
        m_shop = scalar(c, "SELECT SUM(total) FROM sales WHERE voided=0 AND date>=?", (ms,))
        m_col = -scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND kind='payment' AND date>=?", (ms,))
        pr_, dsc_ = profit_rows(c, ms, td)
        m_profit = r2(sum(x["rev"] - x["cost"] for x in pr_) - dsc_)
        st = get_settings(c)
        return {"month_sales": r2(m_del + m_shop), "month_collected": r2(m_col), "month_profit": m_profit, "today": td, "delivery_sales": r2(dl), "shop_sales": r2(cs), "collected": r2(coll), "outstanding": owed,
                "debtors": [{"name": n, "balance": v, "id": k} for n, v, k in top], "week": week, "low": low, "progress": prog,
                "customers": scalar(c, "SELECT COUNT(*) FROM customers WHERE active=1"), "demo": st["demo"] == "1",
                "shop_name": st["shop_name"]}


# --- backup
def make_backup(tag=""):
    name = f"murari-{dt.datetime.now().strftime('%Y-%m-%d_%H%M%S')}{tag}.db"
    dest = BACKUPS / name
    src = sqlite3.connect(DB)
    dst = sqlite3.connect(dest)
    with dst:
        src.backup(dst)
    dst.close()
    src.close()
    files = sorted(BACKUPS.glob("murari-*.db"))
    for f in files[:-40]:
        f.unlink(missing_ok=True)
    return name


@app.post("/api/backup")
def backup_now():
    return {"file": make_backup("-manual"), "folder": str(BACKUPS)}


@app.get("/api/backups")
def backups_list():
    fs = sorted(BACKUPS.glob("murari-*.db"), reverse=True)
    return {"folder": str(BACKUPS), "files": [{"name": f.name, "kb": round(f.stat().st_size / 1024)} for f in fs[:15]]}


def auto_backup():
    t = dt.date.today().isoformat()
    if not any(f.name.startswith(f"murari-{t}") for f in BACKUPS.glob("murari-*.db")) and DB.exists():
        with conn() as c:
            has = scalar(c, "SELECT COUNT(*) FROM customers") + scalar(c, "SELECT COUNT(*) FROM products")
        if has:
            make_backup("-auto")


# --- demo data
def wipe(c):
    for t in ("ledger", "stock_moves", "sale_items", "sales", "standing", "cust_prices", "bills", "locks", "day_close", "customers", "products"):
        c.execute(f"DELETE FROM {t}")
    c.execute("DELETE FROM sqlite_sequence")


@app.post("/api/demo/clear")
def demo_clear():
    make_backup("-before-clear")
    with conn() as c:
        wipe(c)
        c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('demo','0')")
        c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('seeded','1')")
    return {"ok": True}


@app.post("/api/demo/load")
def demo_load():
    with conn() as c:
        if scalar(c, "SELECT COUNT(*) FROM customers") or scalar(c, "SELECT COUNT(*) FROM sales"):
            raise HTTPException(400, "Clear existing data first (a backup is saved automatically)")
        seed_demo(c)
    return {"ok": True}


PRODUCTS = [
    ("Farm Milk", "Farm Milk", "L", 64, 52, 0, 0), ("Farm Milk (Buffalo)", "Farm Milk", "L", 80, 66, 0, 0),
    ("Packaged Milk 500ml", "Packaged Milk", "pkt", 27, 25, 30, 1), ("Packaged Milk 1L", "Packaged Milk", "pkt", 54, 50, 20, 1),
    ("Toned Milk 500ml", "Packaged Milk", "pkt", 25, 23, 30, 1), ("Curd 500g", "Packaged Milk", "pkt", 35, 30, 10, 1),
    ("Water Tin 20L", "Water Tins", "tin", 40, 28, 15, 1), ("Water Bottle 1L", "Water Tins", "btl", 20, 14, 24, 1),
    ("Rice (Sona Masoori)", "Groceries", "kg", 62, 55, 25, 1), ("Toor Dal", "Groceries", "kg", 150, 135, 10, 1),
    ("Sugar", "Groceries", "kg", 46, 41, 20, 1), ("Wheat Flour (Atta)", "Groceries", "kg", 44, 38, 15, 1),
    ("Sunflower Oil 1L", "Groceries", "ltr", 135, 122, 12, 1), ("Salt 1kg", "Groceries", "pkt", 24, 19, 10, 1),
    ("Tea Powder 250g", "Groceries", "pkt", 95, 84, 8, 1), ("Biscuits Pack", "Groceries", "pkt", 10, 8, 30, 1),
    ("Eggs (tray of 30)", "Groceries", "tray", 185, 168, 4, 1), ("Bread", "Groceries", "pkt", 40, 34, 8, 1),
    ("Soap", "Groceries", "pc", 38, 32, 12, 1), ("Detergent 1kg", "Groceries", "pkt", 110, 96, 6, 1),
]
NAMES = ["Lakshmi Devi", "Ramesh Reddy", "Sunitha Rao", "Venkat Naidu", "Padma Kumari", "Srinivas Goud", "Anitha Sharma",
         "Krishna Murthy", "Savitri Bai", "Mahesh Babu", "Radha Krishna", "Vijaya Lakshmi", "Narsimha Rao", "Kavitha Reddy",
         "Prasad Varma", "Jyothi Rani", "Suresh Kumar", "Bhavani Devi", "Raju Yadav", "Swathi Patel", "Gopal Das",
         "Manjula Shetty", "Harish Chandra", "Usha Rani", "Sai Teja"]
ROUTES = ["Gandhi Nagar", "Temple Street", "Market Road", "Lake View"]


def seed_demo(c):
    rnd = random.Random(7)
    td = dt.date.today()
    pid = {}
    for n, cat, u, pr, co, low, tr in PRODUCTS:
        cur = c.execute("INSERT INTO products(name,category,unit,price,cost,low_stock,track) VALUES(?,?,?,?,?,?,?)", (n, cat, u, pr, co, low, tr))
        pid[n] = cur.lastrowid
        if tr:
            c.execute("INSERT INTO stock_moves(product_id,date,qty,reason,note) VALUES(?,?,?,?,?)",
                      (cur.lastrowid, (td - dt.timedelta(days=70)).isoformat(), 5000, "purchase", "Opening stock"))
    cids = []
    for i, n in enumerate(NAMES):
        cur = c.execute("INSERT INTO customers(name,phone,address,route,seq,credit_limit,created) VALUES(?,?,?,?,?,?,?)",
                        (n, f"98{rnd.randint(10000000, 99999999)}", f"{rnd.randint(1, 60)}-{rnd.randint(1, 99)}, {ROUTES[i % 4]}",
                         ROUTES[i % 4], i // 4 + 1, rnd.choice([0, 0, 3000, 5000]), now_iso()))
        cid = cur.lastrowid
        cids.append(cid)
        so = []
        if rnd.random() < 0.8:
            f = "Farm Milk" if rnd.random() < 0.7 else "Farm Milk (Buffalo)"
            so.append((f, "morning", rnd.choice([1, 1.5, 2, 2, 3])))
            if rnd.random() < 0.35:
                so.append((f, "evening", rnd.choice([1, 1.5, 2])))
        else:
            so.append((rnd.choice(["Packaged Milk 500ml", "Packaged Milk 1L", "Toned Milk 500ml"]), "morning", rnd.choice([1, 2, 2, 4])))
        if rnd.random() < 0.35:
            so.append(("Water Tin 20L", "evening", 1))
            if rnd.random() < 0.5:
                c.execute("INSERT OR REPLACE INTO cust_prices VALUES(?,?,?)", (cid, pid["Water Tin 20L"], 35))
        if rnd.random() < 0.2:
            so.append(("Curd 500g", "morning", 1))
        for n2, slot, q in so:
            days, every = "0123456", 1
            if n2 == "Water Tin 20L" and rnd.random() < 0.5:
                days = "0123456"; every = 2
            c.execute("INSERT INTO standing(customer_id,product_id,slot,qty,days,every,start) VALUES(?,?,?,?,?,?,?)",
                      (cid, pid[n2], slot, q, days, every, (td - dt.timedelta(days=80)).isoformat()))
        if rnd.random() < 0.3:
            c.execute("INSERT OR REPLACE INTO cust_prices VALUES(?,?,?)", (cid, pid["Farm Milk"], 60))
    c.execute("UPDATE customers SET pause_from=?, pause_to=? WHERE id=?",
              ((td - dt.timedelta(days=1)).isoformat(), (td + dt.timedelta(days=3)).isoformat(), cids[5]))
    c.execute("UPDATE customers SET notes='Ring the bell twice, leave milk at the gate' WHERE id=?", (cids[2],))
    # history
    sa = [s for s in rows(c, "SELECT * FROM standing")]
    by_c = {}
    for s in sa:
        by_c.setdefault(s["customer_id"], []).append(s)
    for back in range(60, -1, -1):
        d = td - dt.timedelta(days=back)
        ds = d.isoformat()
        for cid in cids:
            for slot in ("morning", "evening"):
                ex = [s for s in by_c.get(cid, []) if s["slot"] == slot and applicable(s, ds)]
                if not ex:
                    continue
                if back == 0:
                    if slot == "evening" or rnd.random() < 0.4:
                        continue
                if cid == cids[5] and back <= 1:
                    continue
                if rnd.random() < 0.04:
                    set_delivery(c, cid, ds, slot, "skipped", [])
                else:
                    items = []
                    for s in ex:
                        q = s["qty"]
                        if rnd.random() < 0.05:
                            q = q + 1
                        items.append({"product_id": s["product_id"], "qty": q, "price": None})
                    set_delivery(c, cid, ds, slot, "delivered", items)
        # weekly grocery top-ups on credit etc. via counter sales
        for _ in range(rnd.randint(7, 15) if back else rnd.randint(2, 5)):
            its = []
            for _k in range(rnd.randint(1, 4)):
                nme, cat, u, pr, co, low, tr = rnd.choice(PRODUCTS[2:] + PRODUCTS[:2])
                q = rnd.choice([1, 1, 2, 3]) if u not in ("kg", "L", "ltr") else rnd.choice([0.5, 1, 1, 2, 5])
                its.append({"product_id": pid[nme], "qty": q, "price": None})
            sub = r2(sum(i["qty"] * [p for p in PRODUCTS if pid[p[0]] == i["product_id"]][0][3] for i in its))
            roll = rnd.random()
            cust = rnd.choice(cids) if roll < 0.35 else None
            pay = {"cash": 0, "upi": 0, "credit": 0}
            if cust and roll < 0.17:
                pay["credit"] = sub
            else:
                pay["cash" if rnd.random() < 0.55 else "upi"] = sub
            create_sale(c, {"items": its, "discount": 0, "customer_id": cust, **pay}, ds, f"{rnd.randint(7, 20):02d}:{rnd.randint(0, 59):02d}")
        # payments
        for cid in cids:
            if rnd.random() < 0.11 and back > 0:
                b = balances(c, cid)
                if b > 150:
                    amt = rnd.choice([500, 1000, b, b, b])
                    amt = min(b, amt)
                    c.execute("INSERT INTO ledger(customer_id,date,kind,amount,mode,note,created) VALUES(?,?,?,?,?,?,?)",
                              (cid, ds, "payment", -r2(amt), rnd.choice(["cash", "upi", "upi"]), "", now_iso()))
    # make a couple of products low on stock, others healthy
    for p in rows(c, f"SELECT p.id, p.name, p.low_stock, {stock_sql()} stock FROM products p WHERE p.track=1"):
        target = rnd.randint(int(p["low_stock"]) + 4, int(p["low_stock"]) * 3 + 20)
        if p["name"] in ("Eggs (tray of 30)", "Detergent 1kg", "Tea Powder 250g"):
            target = max(0, int(p["low_stock"]) - 2)
        c.execute("INSERT INTO stock_moves(product_id,date,qty,reason,note) VALUES(?,?,?,?,?)",
                  (p["id"], td.isoformat(), target - p["stock"], "adjust", "Stock count"))
    c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('demo','1')")
    c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('seeded','1')")
    c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('upi_id','muraristore@upi')")
    c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('shop_phone','98480 00000')")
    c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('shop_address','Main Road, Your Town')")


# --- extras: import, day close, profit, stock log
class ImportIn(BaseModel):
    rows: list[dict]


@app.post("/api/customers/import")
def customers_import(d: ImportIn):
    added = skipped = 0
    opening_date = (dt.date.today().replace(day=1) - dt.timedelta(days=1)).isoformat()
    with conn() as c:
        have = {r["name"].strip().lower() for r in c.execute("SELECT name FROM customers")}
        for r in d.rows:
            name = str(r.get("name") or "").strip()
            if not name or name.lower() in have:
                skipped += 1
                continue
            try:
                ob = float(str(r.get("balance") or 0).replace(",", "").replace("₹", "").strip() or 0)
            except ValueError:
                ob = 0.0
            cur = c.execute("INSERT INTO customers(name,phone,address,route,created) VALUES(?,?,?,?,?)",
                            (name, str(r.get("phone") or "").strip(), str(r.get("address") or "").strip(),
                             str(r.get("route") or "").strip(), now_iso()))
            have.add(name.lower())
            if ob:
                c.execute("INSERT INTO ledger(customer_id,date,kind,amount,note,created) VALUES(?,?,?,?,?,?)",
                          (cur.lastrowid, opening_date, "adjust", r2(ob), "Opening balance (from notebook)", now_iso()))
            added += 1
    return {"added": added, "skipped": skipped}


def day_facts(c, date):
    cs = one(c, "SELECT COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi, COALESCE(SUM(credit),0) cr, COALESCE(SUM(total),0) t, COUNT(*) n "
                "FROM sales WHERE voided=0 AND date=?", (date,))
    pay = {(r["mode"] or "other"): r["v"] for r in c.execute(
        "SELECT mode, -SUM(amount) v FROM ledger WHERE voided=0 AND kind='payment' AND date=? GROUP BY mode", (date,))}
    dl = scalar(c, "SELECT SUM(amount) FROM ledger WHERE voided=0 AND kind='delivery' AND date=?", (date,))
    prev = one(c, "SELECT * FROM day_close WHERE date<? ORDER BY date DESC LIMIT 1", (date,))
    return {
        "date": date, "opening": r2(prev["counted"] - prev["withdrawn"]) if prev else 0.0,
        "opening_from": prev["date"] if prev else None,
        "cash_sales": r2(cs["cash"]), "upi_sales": r2(cs["upi"]), "credit_sales": r2(cs["cr"]), "shop_total": r2(cs["t"]),
        "bills": cs["n"], "cash_coll": r2(pay.get("cash", 0)), "upi_coll": r2(pay.get("upi", 0)),
        "other_coll": r2(sum(v for k, v in pay.items() if k not in ("cash", "upi"))), "delivery_sales": r2(dl),
    }


class CloseIn(BaseModel):
    date: str
    paid_out: float = 0
    counted: float
    withdrawn: float = 0
    note: str = ""


@app.get("/api/dayclose")
def dayclose_get(date: Optional[str] = None):
    date = date or today()
    with conn() as c:
        f = day_facts(c, date)
        saved = one(c, "SELECT * FROM day_close WHERE date=?", (date,))
        if saved:
            f["opening"] = saved["opening"]
        f["saved"] = saved
        f["history"] = rows(c, "SELECT * FROM day_close ORDER BY date DESC LIMIT 10")
        return f


@app.post("/api/dayclose")
def dayclose_save(d: CloseIn):
    with conn() as c:
        f = day_facts(c, d.date)
        expected = r2(f["opening"] + f["cash_sales"] + f["cash_coll"] - d.paid_out)
        c.execute("INSERT OR REPLACE INTO day_close(date,opening,cash_sales,cash_coll,upi_total,paid_out,expected,counted,withdrawn,note,saved_at) "
                  "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                  (d.date, f["opening"], f["cash_sales"], f["cash_coll"], r2(f["upi_sales"] + f["upi_coll"]), r2(d.paid_out),
                   expected, r2(d.counted), r2(d.withdrawn), d.note, now_iso()))
    return {"ok": True, "expected": expected, "difference": r2(d.counted - expected)}


@app.get("/api/products/{pid}/moves")
def product_moves(pid: int):
    with conn() as c:
        return rows(c, "SELECT date, qty, reason, note FROM stock_moves WHERE product_id=? AND voided=0 ORDER BY id DESC LIMIT 60", (pid,))


def profit_rows(c, a, b):
    prod = rows(c, """SELECT item, unit, SUM(q) qty, SUM(rv) rev, SUM(cs) cost FROM (
        SELECT l.item item, l.unit unit, l.qty q, l.amount rv, l.qty*COALESCE(p.cost,0) cs FROM ledger l LEFT JOIN products p ON p.id=l.product_id
          WHERE l.voided=0 AND l.kind='delivery' AND l.status='delivered' AND l.date BETWEEN ? AND ?
        UNION ALL SELECT si.item, si.unit, si.qty, si.amount, si.qty*COALESCE(p.cost,0) FROM sale_items si JOIN sales s ON s.id=si.sale_id
          LEFT JOIN products p ON p.id=si.product_id WHERE s.voided=0 AND s.date BETWEEN ? AND ?)
        GROUP BY item, unit ORDER BY (SUM(rv)-SUM(cs)) DESC""", (a, b, a, b))
    disc = scalar(c, "SELECT SUM(discount) FROM sales WHERE voided=0 AND date BETWEEN ? AND ?", (a, b))
    return prod, r2(disc)


@app.get("/")
def index():
    return FileResponse(WEB / "index.html", headers={"Cache-Control": "no-store"})


app.mount("/", StaticFiles(directory=WEB), name="web")


def startup():
    init_db()
    with conn() as c:
        if get_settings(c)["seeded"] != "1" and not scalar(c, "SELECT COUNT(*) FROM customers"):
            seed_demo(c)
    auto_backup()


startup()

if __name__ == "__main__":
    import uvicorn
    print(f"\n  Murari Store is running.\n  This computer : http://localhost:{PORT}")
    u = lan_urls()
    if u:
        print(f"  Phone / other PC on same Wi-Fi : {u}")
    print("  Close this window to stop.\n")
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="warning")
