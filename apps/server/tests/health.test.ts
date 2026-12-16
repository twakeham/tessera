import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { openDb, type Db } from "../src/db";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
	({ db, close } = await openDb());
}, 30_000);
afterAll(() => close());

describe("GET /api/health", () => {
	it("answers from the database", async () => {
		const res = await createApp(db).request("/api/health");
		expect(res.status).toBe(200);
		const body = (await res.json()) as { ok: boolean; database: string };
		expect(body.ok).toBe(true);
		expect(body.database).toMatch(/^PostgreSQL \d+/);
	});
});
