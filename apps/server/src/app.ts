import { sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "./db";

/** The API, over a database (so tests can give it one in memory). */
export function createApp(db: Db): Hono {
	const app = new Hono();

	// Whether the server is up and can reach its database.
	app.get("/api/health", async (c) => {
		const rows = await db.execute<{ version: string }>(sql`select version()`);
		return c.json({ ok: true, database: rows.rows[0]?.version ?? null });
	});

	return app;
}
