# OrderLens

[![Verify OrderLens](https://github.com/mohamedouvall/OrderLens/actions/workflows/ci.yml/badge.svg)](https://github.com/mohamedouvall/OrderLens/actions/workflows/ci.yml)

**Every order. Every marketplace. One dashboard.**

OrderLens is a local, open-source operations dashboard for sellers who receive order spreadsheets from several marketplaces. It merges multi-line orders, keeps source statuses distinct from internal fulfillment, and tracks local stock movements without marketplace credentials or cloud services.

## What works

![OrderLens overview with fictional practice orders](docs/screenshots/overview-en.png)

- CSV and XLSX import with configurable column mapping, preview, duplicate detection, rejected-row report and import history.
- Unified order search, filters, pagination, detail view, notes and manual shipping fields.
- Fulfillment board and deadline warnings based on supplied deadlines.
- Order-drawer actions to reserve stock, cancel, ship and record a partial return. Inventory shows balances and movement history.
- Multi-order picking, item check-off and printable packing sheets.
- Order-based value summaries by currency, operational alerts, CSV/XLSX order and inventory export, shipment filters and SKU picking list API.
- English and Turkish navigation, actions, validation messages, alerts, dates and monetary amounts. The selected language persists across restarts in the same browser.

Marketplace profiles are labels for imports; no marketplace format is claimed as official. Marketplace status updates are **not** synchronized externally. Tracking numbers and deadlines are manually maintained. Inventory accuracy depends on recording all stock and sales movements.

## Architecture

```mermaid
flowchart LR
  CSV[CSV / XLSX] --> Import[Mapping and validation]
  Import --> API[FastAPI /api/v1]
  UI[React + Vite] <--> API
  API <--> DB[(Local SQLite)]
  API --> Exports[CSV / XLSX exports]
```

## Local setup

Clone the project and open the folder in VS Code:

```powershell
git clone https://github.com/mohamedouvall/OrderLens.git
code OrderLens
```

On Windows, double-click **Start OrderLens.cmd** to install the project dependencies and open the dashboard. Leave the launcher window open while using OrderLens.

A new **My workspace** starts empty. Import your own orders here. To try OrderLens with sample data, choose **Open practice workspace → Practice scenarios (100)**. Search by scenario number, order reference or task. The exercises use 100 fictional orders and 24 stock cards in a separate workspace.

| Task | English | Türkçe |
| --- | --- | --- |
| Open the guided scenarios | Open practice workspace → Practice scenarios (100) | Deneme alanını aç → Deneme senaryoları (100) |
| Hide practice and keep your progress | Close practice workspace | Deneme alanını kapat |
| Reopen practice in the same browser | Settings → Reopen practice workspace | Ayarlar → Deneme alanını yeniden aç |

[English and Turkish walkthrough](docs/user-guide.md)

Python 3.10+ and Node 20+ are required. From the repository root in PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r backend\requirements.txt
cd frontend
npm install
cd ..
```

Linux shell:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
cd frontend && npm install && cd ..
```

Start two terminals from the repository root:

```powershell
cd backend
..\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

```powershell
cd frontend
npm run dev
```

Open `http://127.0.0.1:5173`. API docs are at `http://127.0.0.1:8000/docs`; ReDoc is at `/redoc`, and the generated schema is at `/openapi.json`. The local database is created under `backend/data/` by default. Set `ORDERLENS_DB` to override its path.

## Import files

The generic template is downloadable from the Import / Export page or `/api/v1/imports/template`. Required mapping fields: `order_id`, `order_date`, `order_item_id`, `sku`, `quantity`, and `unit_price`. A stable order item ID is required to prevent unsafe line merging. Dates accept ISO `YYYY-MM-DD` or unambiguous day-first formats such as `DD.MM.YYYY`. CSV files must be UTF-8. Unknown source statuses remain `UNKNOWN`.

Reimports skip unchanged orders. Select “Update changed marketplace data” to apply source changes while preserving internal notes and fulfillment. Imports commit as one transaction. Rejected rows are reported and excluded; review the report before relying on totals.

## Inventory lifecycle

Create SKU stock, then use `POST /api/v1/orders/{id}/reserve` for a confirmed order. Reservation lowers available stock without changing on-hand. Shipment lowers on-hand and releases reservation. Cancelling an unshipped reserved order releases it. A partial return adds on-hand only after inspection and an explicit resalable restock. Ledger references make each event idempotent. See [inventory lifecycle](docs/inventory-lifecycle.md).

For a discontinued SKU, choose **Inventory → Archive item** (**Stok → Ürünü arşivle**). Archiving removes the item from active stock and low-stock alerts while preserving its balance and history. To sell it again, choose **Archived items → Restore item** (**Arşivlenen ürünler → Ürünü geri yükle**).

## Tests

```powershell
cd backend
..\.venv\Scripts\python -m pytest tests -q
cd ..\frontend
npm run lint
npm test
npm run build
npm run test:browser
```

## Privacy and limits

The server binds to localhost in the documented command. Customer data stays in local SQLite. Exports exclude customer names and addresses unless `include_personal=true` is explicitly set. Spreadsheet cells beginning with formula characters are escaped. Keep the database backed up and private. This single-user release has no authentication and must not be exposed publicly without a security review. No live marketplace or carrier integrations are present. No exchange rates are used, so currencies are reported separately.

The browser test uses a temporary database and a local Chrome or Chromium installation. Set `ORDERLENS_CHROME` to the browser executable if needed. Set `ORDERLENS_TEST_PYTHON` to override the project virtual environment.

See the [workflow audit](docs/workflow-audit.md) for verified behavior and remaining release work. [English dashboard](docs/screenshots/overview-en.png) · [Turkish dashboard](docs/screenshots/overview-tr.png)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). MIT licensed.
