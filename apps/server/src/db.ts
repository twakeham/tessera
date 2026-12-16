import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Db = ReturnType<typeof drizzle>;

/**
 * The database. In development and tests it's PGlite (Postgres running inside Node): `dataDir` is a folder to keep it
 * in, or "memory://" or nothing for one in memory (tests). In production it will be an ordinary Postgres server.
 */
export async function openDb(dataDir?: string): Promise<{ db: Db; close: () => Promise<void> }> {
	// PGlite creates its own folder, but not the folders above it.
	if (dataDir && !dataDir.startsWith("memory://")) mkdirSync(dirname(dataDir), { recursive: true });
	const client = new PGlite(dataDir);
	// Starting PGlite takes a few seconds; be ready before the first query.
	await client.waitReady;
	return { db: drizzle(client), close: () => client.close() };
}
