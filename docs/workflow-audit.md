# OrderLens workflow audit

Checked on Windows on 3 December 2026 using Python 3.10, Node 24 and desktop Chrome. The browser tests used separate English and Turkish sessions, intentionally setting the browser's default locale to the other language. All test writes went to temporary SQLite databases. The screenshots show fictional test orders.

## What passed

| Area | Evidence |
| --- | --- |
| Windows startup | The project launcher started the backend and frontend. The dashboard HTML, proxied health check, Swagger page, ReDoc page and OpenAPI document returned HTTP 200. |
| English and Turkish interface | Both sessions visited all ten navigation pages, switched language, reloaded and retained the choice. Checks covered translated controls, validation messages, downloaded error reasons, currency display, alert navigation and mobile navigation at a width of 390 pixels. |
| Import | The browser previewed Excel, mapped columns, validated CSV, imported ten orders with twelve lines, and retried the import. The second import recognized the same ten orders. An invalid amount produced a localized row error and disabled confirmation. |
| Import integrity | Backend tests covered Turkish uppercase headers, native Excel dates, numeric zero prices, Turkish and English decimals, ambiguous dates, missing columns, duplicate headers, contradictory order headers, invalid sibling lines, skipped updates and transactional rollback. |
| Order management | The browser searched by order number, edited a note, and downloaded a CSV containing just the two matching lines. API checks covered SKU search, paging through 32 orders, date filtering, sorting, and exported row order. |
| Fulfillment and shipping | Browser checks moved cards after filtering the Orders page. Separate API checks exercised all local fulfillment stages and shipment deadlines. Source status, internal stage and seller notes remain separate. |
| Inventory and returns | The browser created and adjusted a SKU, recorded a partial or full return for a shipped line, received and inspected it, explicitly approved restocking, then closed it. The balance increased by one. Concurrent retries of an adjustment and an import were also tested. |
| Inventory reference scenario | With 20 units on hand, reserving five left 15 available. Shipping left 15 on hand and zero reserved. A repeated import preserved those balances. Restocking two approved units raised on-hand stock to 17. |
| Analytics and exports | Tests checked separate currency totals, excluded personal fields by default, spreadsheet formula escaping, the SKU picking API, CSV and XLSX contents, and an alert linking to unknown orders. |
| Existing demo database | Read-only checks found ten orders, twelve lines and a gross total of TRY 1,800.50. SQLite reported integrity OK and zero foreign-key violations. A copy retained its order totals and both import-history entries after the import-history upgrade ran twice. |

## Practice workspace checks

- **Guided scenarios.** Chrome opened all 100 exercises in English and again in Turkish. It verified 100 distinct titles and instructions per language, the displayed expected results, all 200 launches, topic selection and search. A 390-pixel viewport check covered finding a guide and launching its order in both languages. Two-tab checks confirmed that tracking and carrier changes appear in another open drawer while preserving a locally edited note.

- **Independent cases.** The seed provides 100 orders, 24 SKUs, six marketplace labels, five fulfillment stages and four currencies. Automated checks exercised a stock shortage, a missing SKU, cancellation, overdue shipping, missing tracking, an unknown source status and an unsellable return. Two concurrent reservation requests for the same order produced one reservation.
- **Two-tab workflow.** In both languages, one Chrome tab handled reservation, shipment and a two-unit return. A second tab displayed the updated available and on-hand balances without reloading. The tests also checked the two-line picking sheet and its print layout.
- **Import and reset.** Both generated files produced one new order, one change, one duplicate and one rejected row. The second import preview recognized all three valid orders as duplicates. Reset restored practice balances and preserved the live test orders.
- **Order toolbar.** Browser checks exercised the search, native selects and grid at 1440, 1024, 820 and 390 pixels, including 125% content scaling at 1024. Screenshots show the [English toolbar](screenshots/orders-toolbar-en.png) and [Turkish toolbar](screenshots/orders-toolbar-tr.png).

## Coverage against the original brief

The local import-to-orders MVP is usable in both languages. The larger release still has gaps that matter for warehouse use.

- **Orders and import profiles.** The interface provides search, marketplace and status filters, dates, sorting and an order drawer. Bulk order actions, saved mapping profiles and a batch of multiple files in one upload remain open. The preview lists affected order IDs and changed fields. Source status mappings can be supplied through the API.
- **Warehouse work.** The fulfillment screen supports multi-order selection, picking check-off and printing. The order drawer supports reservations, cancellation and line-specific returns. The local board still lacks a full timestamped audit trail for each stage.
- **Shipping and returns.** Providers, dates and tracking numbers are editable. Returns can be recorded directly from a shipped order. Carrier tracking links, near-deadline reporting, refund accounting and detailed inspection records remain open.
- **Reporting.** Per-currency summaries and order and inventory exports work. The full chart set, category and store analytics filters, and downloadable daily fulfillment, returns and marketplace sales reports remain open.
- **Administration.** Backup and deletion still require local database file management. The import-history schema upgrade is repeatable. Historical batches created before this change cannot distinguish skipped changes from their original duplicate counts.
- **Language boundary.** The user interface translates built-in controls and common validation messages. Uploaded source values, product names and notes retain their original text. Programmatic field names and status codes remain stable in machine-readable exports and API responses.

## Reproduce

From the project folder in PowerShell, with the project dependencies installed:

```powershell
cd backend
..\.venv\Scripts\python -m pytest -q
cd ..\frontend
npm run lint
npm test
npm run test:browser
npm audit
```

The browser command builds the frontend, starts temporary services and exercises all ten pages in both languages. Point `ORDERLENS_CHROME` at a Chrome or Chromium executable to use a specific browser. The run covered desktop Chrome on Windows and a mobile viewport. Linux installation, physical mobile devices, other browsers and hosted deployment were outside this check.

[English dashboard](screenshots/overview-en.png) · [Turkish dashboard](screenshots/overview-tr.png)
