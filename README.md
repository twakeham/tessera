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

The development database is [PGlite](https://pglite.dev): Postgres running inside Node, so there's nothing else to install. It's kept outside the repo, in your local app data (on Windows `%LOCALAPPDATA%\Tessera\dev\pglite`; on macOS `~/Library/Application Support/Tessera/dev/pglite`; on Linux `~/.local/share/Tessera/dev/pglite`), so file-syncing tools such as OneDrive can't lock its files while it's in use. Delete that folder to start again, or set `TESSERA_DATA` to keep it somewhere else.

## Checks

```sh
pnpm check        # everything below, in order: run it after every change
pnpm typecheck    # TypeScript in every package
pnpm test         # vitest across every package (tests use an in-memory database)
pnpm build        # production build of the web app
pnpm e2e          # Playwright end-to-end tests against the build (run `pnpm build` first)
```

The end-to-end tests start their own server on a fresh in-memory database (port 3100) and the built web app (`vite preview` on port 4173), so they can run alongside `pnpm dev`. They use the installed Microsoft Edge, so no browser download is needed; set `PW_CHANNEL` to use another (for example `chrome`).
