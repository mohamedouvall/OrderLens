# Architecture

OrderLens is a local monolith: FastAPI, SQLAlchemy and SQLite in the backend; React and Vite in the frontend. The frontend calls `/api/v1` through Vite's local proxy. Marketplace APIs can later call the same normalization and persistence services, but the current release reads files only. The SQLite schema is initialized on startup. Schema changes require a migration before upgrading an existing database; this is a current release limitation.
