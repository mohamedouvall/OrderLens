# API reference

The live OpenAPI document is at `/openapi.json`, with interactive Swagger UI at `/docs` and ReDoc at `/redoc`. A generated snapshot is in `openapi/orderlens.json`. All operational endpoints use `/api/v1`. Key routes include `/imports/preview`, `/imports/confirm`, `/orders`, `/orders/{id}/fulfillment`, `/inventory`, `/orders/{id}/reserve`, `/shipments`, `/returns`, `/analytics/summary`, `/assistant`, `/exports/orders`, `/exports/inventory`, and `/exports/picking-list`.

Use `/api/practice/v1` as the base for the same operations on fictional records. The practice database is created on first use beside the configured database, with `.practice.sqlite3` appended to its filename. Download sample imports with `GET /api/practice/v1/practice/sample?format=csv` or `format=xlsx`. Restore the starter dataset with `POST /api/practice/v1/practice/reset`. Both routes require the practice workspace.
