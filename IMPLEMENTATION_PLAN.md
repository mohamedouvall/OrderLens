# OrderLens implementation plan

## MVP acceptance criteria

- Run FastAPI and React locally without cloud services or credentials.
- Preview CSV or XLSX with explicit column mapping and validation.
- Confirm a preview transactionally; merge multi-line orders; prevent duplicate orders and items.
- Search, filter, paginate, inspect and edit orders in a unified interface.
- Display database-derived overview metrics.

## Subsequent modules

1. Internal fulfillment, shipping deadlines, tracking and picking lists.
2. SKU inventory, idempotent reservations, shipments and returns.
3. Import history, profiles, error reports, CSV/XLSX exports.
4. Analytics, operations alerts, bilingual UI, documentation and CI.

## Assumptions and risks

- Marketplace export formats are unverified. Every file uses configurable mapping.
- Source status and internal fulfillment are distinct; no marketplace writes occur.
- Money is stored as integer minor units with two decimal places. Mixed currencies are never summed.
- Ambiguous dates and line identity are rejected for review.
- Local single-user deployment binds to localhost. Public deployment requires a separate security review.
- Python 3.10 and Node 24 are available; package installation may depend on network access.

## Current implementation status

- MVP file import, order table/detail, dashboard, basic fulfillment and stock lifecycle are implemented.
- CSV/XLSX imports, duplicate handling, import history, partial returns, picking list API and safe order exports are implemented.
- English and Turkish browser workflows, database integrity checks, and the stock reference scenario are covered in the [workflow audit](docs/workflow-audit.md).
- OrderLens includes an isolated practice workspace, multi-order picking and printable packing lists. Remaining release work includes saved import profiles, bulk order updates, additional reports and analytics, and in-app backup and deletion controls.
