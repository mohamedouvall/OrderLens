# Import methodology

The importer reads UTF-8 CSV or XLSX, suggests exact or deterministic alias matches, applies user selected mapping, validates each row, groups rows by external order ID, then compares order and item identities within marketplace and store. A missing external line ID is rejected. Unknown source statuses map to `UNKNOWN`. Dates use ISO or unambiguous day-first formats. Monetary values use integer minor units with two decimal places. The API returns rejected rows with reasons. Successful rows are committed in one SQLite transaction.

Marketplace profiles describe the source, not an official export adapter. Source updates never overwrite internal notes or fulfillment stage.
