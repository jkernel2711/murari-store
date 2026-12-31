<div align="center">

# Murari Store

**Home delivery, shop billing and customer accounts for a real corner shop.**

![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white) ![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)

<img src="docs/screenshot.jpg" width="860" alt="Murari Store">

</div>

One local app for **home delivery**, **walk-in shop billing** and **customer Kathas** (accounts).
Everything stays on this computer: Python + SQLite, no internet or accounts needed.

## Quick start
```bash
git clone https://github.com/jkernel2711/murari-store.git
cd murari-store
python3 -m venv .venv && source .venv/bin/activate
pip install fastapi uvicorn
python server.py
```
Open http://localhost:7550. It starts with made-up demo customers. The PIN is **1234**; change it in Settings before real use.

On a Mac you can double-click **`OPEN.command`** instead. Needs Python 3.

On the same Wi-Fi, a phone can open the address shown in Settings to mark deliveries on the road.

## The idea
Every rupee a customer owes lives in ONE ledger (`ledger` table):
- Home deliveries (delivered = debit, skipped = recorded but Rs 0)
- Shop purchases on credit (added automatically to their Katha)
- Payments (cash / UPI) and adjustments
Balance, monthly bill and outstanding report are all calculated from it, never typed in.
Cash/UPI shop sales go into sales reports only (they don't change a Katha).

## Daily use
1. **Deliveries**: pick Morning/Evening, tap *Delivered* / *Skip* per stop, or mark all. Edit quantity for a single day.
2. **Counter**: tap products (or scan barcode), pick Cash / UPI / Credit / Split, Charge, print receipt. F2 search, F9 charge.
3. **Payments**: search customer, enter amount, save.
4. **Monthly Bills**: Generate all, print / WhatsApp, then Lock the month so bills can't change.

## Data & backups
- Database: `data/murari.db`. Auto-backup once a day into `backups/` (last 40 kept). Restore = copy a backup over it.
- Settings has *Clear demo data*: removes the sample customers/products so you can enter the real ones.
- Setting `MURARI_PORT` / `MURARI_DB` environment variables changes port / database file.

## More features
- **Day close** (More > Day close): opening cash + shop cash sales + cash collected - paid out = what the drawer should hold; enter the counted cash to see the difference. Leftover carries to tomorrow.
- **Profit report** and a "This month" strip on Home (uses cost prices from Products).
- **Import customers** from Excel/CSV with opening balances; **Export** customers.
- **Route sheet** (print) with a "load the van" total; **Reorder list** (print) for low stock.
- **Send reminders** to everyone with dues (WhatsApp); bills search + "only with dues".
- **Pause** a customer from the delivery card; **edit a past delivery day** from the Katha (pencil button).
- **Stock history** per product; **click any table heading to sort**.
- Dark mode and Ctrl+K search.
