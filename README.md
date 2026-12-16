# Tessera

Build your own business apps without code: define types of records and how they relate, then build views, forms, dashboards and workflows over them, and publish them as apps for your team.

See [docs/DESIGN.md](docs/DESIGN.md) for what's decided so far.

## Layout

| Folder | What it is |
|---|---|
| `packages/core` | The logic: types, fields, validation, formulas, views and workflows. No UI; used by both the browser and the server. |
| `apps/server` | The API (Hono) and the database (Postgres through Drizzle; PGlite in development). |
| `apps/web` | The browser app (React and Vite). |

## Getting started

You need Node 24 or later and pnpm (`npm install -g pnpm`).

```sh
pnpm install
pnpm dev          # the server on :3000 and the web app on http://localhost:5173
```

The development database is [PGlite](https://pglite.dev): Postgres running inside Node, so there's nothing else to install. It's kept in `apps/server/.data/pglite`; delete that folder to start again. Set `TESSERA_DATA` to keep it somewhere else.

## Checks

```sh
pnpm typecheck    # TypeScript in every package
pnpm test         # vitest across every package (tests use an in-memory database)
pnpm build        # production build of the web app
```
