import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./db/schema";
import { fillSlugs } from "./slugs";

export type Db = ReturnType<typeof drizzle<typeof schema>>;

const MIGRATIONS = fileURLToPath(new URL("../drizzle", import.meta.url));

/**
 * Where `pnpm dev` keeps its database: the user's local app data, outside the repo, so file-syncing tools (OneDrive,
 * Dropbox) don't lock its files while Postgres is using them.
 */
export function defaultDataDir(): string {
	const home = homedir();
	const base =
		process.platform === "win32"
			? (process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"))
			: process.platform === "darwin"
				? join(home, "Library", "Application Support")
				: (process.env.XDG_DATA_HOME ?? join(home, ".local", "share"));
	return join(base, "Tessera", "dev", "pglite");
}

/**
 * The database, with the migrations in /drizzle applied. In development and tests it's PGlite (Postgres running inside
 * Node): `dataDir` is a folder to keep it in, or "memory://" or nothing for one in memory (tests). In production it
 * will be an ordinary Postgres server.
 */
export async function openDb(dataDir?: string): Promise<{ db: Db; close: () => Promise<void> }> {
	// PGlite creates its own folder, but not the folders above it.
	if (dataDir && !dataDir.startsWith("memory://")) mkdirSync(dirname(dataDir), { recursive: true });
	const client = new PGlite(dataDir);
	// Starting PGlite takes a few seconds; be ready before the first query.
	try {
		await client.waitReady;
	} catch (e) {
		throw new Error(
			`Couldn't open the database in ${dataDir ?? "memory"} (${(e as Error).message}). If another Tessera server is using it, stop that one. ` +
				`Otherwise a file-syncing tool may be locking its files: keep it outside synced folders, or delete the folder to start again.`,
		);
	}
	const db = drizzle(client, { schema });
	await migrate(db, { migrationsFolder: MIGRATIONS });
	// Workspaces, apps and records from before web addresses were readable get their slugs and codes.
	await fillSlugs(db);
	return { db, close: () => client.close() };
}
