import { installPack, type TypePack } from "@tessera/core/packs";
import { GALLERY } from "@tessera/core/gallery";
import type { SavedComponent } from "@tessera/core/layoutClipboard";
import { statusesFor, storedFields, type EntityTypeDef, type GroupDef } from "@tessera/core/types";
import type { WorkflowDef } from "@tessera/core/workflows";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import type { Auth } from "./auth";
import type { Db } from "./db";
import { app as appTable, member, record, workspace } from "./db/schema";
import { exampleRecords, resolveRefs } from "./examples";
import { newId } from "./ids";
import { valuesProblem } from "./validate";

/** An app's definition, stored as one JSON document. */
export interface AppDefinition {
	groups: GroupDef[];
	types: EntityTypeDef[];
	workflows: WorkflowDef[];
	layoutComponents: SavedComponent[];
	/** saved views and dashboards (from its pack), not used yet */
	views: { name: string; def: unknown }[];
	dashboards: { name: string; def: unknown }[];
}

type User = { id: string; name: string; email: string };
type Env = { Variables: { user: User } };
type RecordRow = typeof record.$inferSelect;

/** A record as the API sends it. */
const recordOut = (r: RecordRow) => ({
	id: r.id,
	type: r.type,
	name: r.name,
	status: r.status,
	tags: r.tags,
	order: r.order,
	fields: r.fields,
	createdAt: r.createdAt.toISOString(),
	updatedAt: r.updatedAt.toISOString(),
});

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Install a pack as a new app in a workspace: its groups, types, workflows (off) and views, and its example records. */
export async function installPackApp(db: Db, workspaceId: string, userId: string, pack: TypePack): Promise<{ id: string; name: string; icon: string; records: number }> {
	const res = installPack(pack, [], [], [], { keepOn: false });
	const definition: AppDefinition = {
		groups: res.groups,
		types: res.types,
		workflows: res.workflows,
		layoutComponents: pack.components ?? [],
		views: res.views.map((v) => ({ name: v.name, def: v.def })),
		dashboards: res.dashboards.map((d) => ({ name: d.name, def: d.def })),
	};
	const id = newId("app");
	const name = pack.name ?? "New app";
	const icon = pack.icon ?? "box";
	await db.insert(appTable).values({ id, workspaceId, name, icon, pack: pack.id ?? null, definition });
	const examples = exampleRecords(pack.id ?? "").filter((e) => definition.types.some((t) => t.key === e.type));
	const ids = new Map(examples.map((e) => [e.ref, newId("rec")]));
	if (examples.length)
		await db.insert(record).values(
			examples.map((e) => ({ id: ids.get(e.ref)!, workspaceId, appId: id, type: e.type, name: e.name, status: e.status ?? null, fields: resolveRefs(e.fields ?? {}, ids), createdBy: userId, updatedBy: userId })),
		);
	return { id, name, icon, records: examples.length };
}

/** The API, over a database and sign-in (so tests can give it an in-memory database). */
export function createApp({ db, auth }: { db: Db; auth: Auth }): Hono<Env> {
	const api = new Hono<Env>();
	const bad = (c: Context, message: string, status: 400 | 401 | 404 = 400) => c.json({ error: message }, status);

	// Whether the server is up and can reach its database.
	api.get("/api/health", async (c) => {
		const rows = await db.execute<{ version: string }>(sql`select version()`);
		return c.json({ ok: true, database: rows.rows[0]?.version ?? null });
	});

	api.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

	// Everything else needs someone signed in.
	api.use("/api/*", async (c, next) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return bad(c, "Sign in first.", 401);
		c.set("user", { id: session.user.id, name: session.user.name, email: session.user.email });
		await next();
	});

	const roleIn = async (workspaceId: string, userId: string) =>
		(await db.select({ role: member.role }).from(member).where(and(eq(member.workspaceId, workspaceId), eq(member.userId, userId))))[0]?.role ?? null;

	/** An app the user can see (in one of their workspaces), with its definition. */
	const appFor = async (appId: string, userId: string) => {
		const a = (await db.select().from(appTable).where(eq(appTable.id, appId)))[0];
		if (!a || !(await roleIn(a.workspaceId, userId))) return null;
		return { ...a, definition: a.definition as AppDefinition };
	};

	/** A record the user can see, with its app (deleted records only when `deleted`). */
	const recordFor = async (id: string, userId: string, deleted = false) => {
		const r = (await db.select().from(record).where(eq(record.id, id)))[0];
		if (!r || (!deleted && r.deletedAt)) return null;
		const a = await appFor(r.appId, userId);
		return a ? { record: r, app: a } : null;
	};

	/** Checks a record's values against its type: the name, a status the type has, tags, and fields the type stores. */
	const readValues = (body: Record<string, unknown>, type: EntityTypeDef, def: AppDefinition, partial: boolean) => {
		const out: { name?: string; status?: string | null; tags?: string[]; fields?: Record<string, unknown> } = {};
		if (body.name !== undefined || !partial) {
			if (typeof body.name !== "string" || !body.name.trim()) return { error: "Give it a name." };
			out.name = body.name.trim().slice(0, 300);
		}
		if (body.status !== undefined) {
			if (body.status === null || body.status === "") out.status = null;
			else if (typeof body.status !== "string" || !statusesFor(type, def.groups).includes(body.status)) return { error: `“${String(body.status)}” isn't one of ${type.plural}' statuses.` };
			else out.status = body.status;
		}
		if (body.tags !== undefined) {
			if (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== "string")) return { error: "Tags should be a list of words." };
			out.tags = [...new Set((body.tags as string[]).map((t) => t.trim().replace(/^#/, "")).filter(Boolean))];
		}
		if (body.fields !== undefined) {
			if (!isObj(body.fields)) return { error: "Fields should be an object." };
			const keys = new Set(storedFields(type).map((f) => f.key));
			const unknown = Object.keys(body.fields).find((k) => !keys.has(k));
			if (unknown) return { error: `${type.name} has no “${unknown}” field.` };
			out.fields = body.fields;
		}
		return out;
	};

	/** The app's records, for checking links and "unique" rules. */
	const otherRecords = (appId: string) =>
		db.select({ id: record.id, type: record.type, name: record.name, fields: record.fields }).from(record).where(and(eq(record.appId, appId), isNull(record.deletedAt)));

	/** The core's check of values being changed (see validate.ts), with the record as it will be. */
	const checkValues = async (
		def: AppDefinition,
		appId: string,
		type: EntityTypeDef,
		before: { status: string | null; tags: string[]; fields: Record<string, unknown> },
		v: { status?: string | null; tags?: string[]; fields?: Record<string, unknown> },
		id?: string,
	) => {
		const fields = { ...before.fields, ...v.fields };
		const values = { ...fields, status: v.status !== undefined ? v.status : before.status, tags: v.tags ?? before.tags };
		const changed = [...Object.keys(v.fields ?? {}), ...(v.status !== undefined ? ["status"] : []), ...(v.tags !== undefined ? ["tags"] : [])];
		if (!changed.length) return null;
		const records = (await otherRecords(appId)).filter((r) => r.id !== id);
		return valuesProblem(type, values, before.fields, changed, { types: def.types, groups: def.groups, records, id });
	};

	api.get("/api/me", async (c) => {
		const user = c.get("user");
		const rows = await db
			.select({ id: workspace.id, name: workspace.name, role: member.role })
			.from(member)
			.innerJoin(workspace, eq(member.workspaceId, workspace.id))
			.where(eq(member.userId, user.id))
			.orderBy(asc(workspace.createdAt));
		return c.json({ user, workspaces: rows });
	});

	// The packs a new app can start from.
	api.get("/api/packs", (c) =>
		c.json(
			GALLERY.map((p) => ({
				id: p.id,
				name: p.name,
				description: p.description ?? "",
				icon: p.icon ?? "box",
				types: p.types.map((t) => t.plural || t.name),
				examples: exampleRecords(p.id ?? "").length > 0,
			})),
		),
	);

	api.get("/api/workspaces/:ws/apps", async (c) => {
		const ws = c.req.param("ws");
		if (!(await roleIn(ws, c.get("user").id))) return bad(c, "No such workspace.", 404);
		const apps = await db.select({ id: appTable.id, name: appTable.name, icon: appTable.icon, color: appTable.color, pack: appTable.pack }).from(appTable).where(eq(appTable.workspaceId, ws)).orderBy(asc(appTable.createdAt));
		const counts = await db
			.select({ appId: record.appId, n: count() })
			.from(record)
			.where(and(eq(record.workspaceId, ws), isNull(record.deletedAt)))
			.groupBy(record.appId);
		const n = new Map(counts.map((r) => [r.appId, r.n]));
		return c.json(apps.map((a) => ({ ...a, records: n.get(a.id) ?? 0 })));
	});

	// A new app from a pack: its groups, types, workflows (off) and views, plus its example records.
	api.post("/api/workspaces/:ws/apps", async (c) => {
		const ws = c.req.param("ws");
		const user = c.get("user");
		if (!(await roleIn(ws, user.id))) return bad(c, "No such workspace.", 404);
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const pack = GALLERY.find((p) => p.id === body.pack);
		if (!pack) return bad(c, "Choose a pack to start from.");
		return c.json(await installPackApp(db, ws, user.id, pack), 201);
	});

	api.get("/api/apps/:app", async (c) => {
		const a = await appFor(c.req.param("app"), c.get("user").id);
		if (!a) return bad(c, "No such app.", 404);
		return c.json({ id: a.id, workspaceId: a.workspaceId, name: a.name, icon: a.icon, color: a.color, definition: a.definition });
	});

	// All of an app's records: the browser works out views, links and formulas from them.
	api.get("/api/apps/:app/records", async (c) => {
		const a = await appFor(c.req.param("app"), c.get("user").id);
		if (!a) return bad(c, "No such app.", 404);
		const rows = await db.select().from(record).where(and(eq(record.appId, a.id), isNull(record.deletedAt))).orderBy(asc(record.createdAt));
		return c.json(rows.map(recordOut));
	});

	api.post("/api/apps/:app/records", async (c) => {
		const user = c.get("user");
		const a = await appFor(c.req.param("app"), user.id);
		if (!a) return bad(c, "No such app.", 404);
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const type = a.definition.types.find((t) => t.key === body.type);
		if (!type) return bad(c, `“${String(body.type)}” isn't one of this app's types.`);
		const v = readValues(body, type, a.definition, false);
		if ("error" in v) return bad(c, v.error!);
		const status = v.status !== undefined ? v.status : (statusesFor(type, a.definition.groups)[0] ?? null);
		const problem = await checkValues(a.definition, a.id, type, { status: null, tags: [], fields: {} }, { ...v, status });
		if (problem) return bad(c, problem);
		const [row] = await db
			.insert(record)
			.values({
				id: newId("rec"),
				workspaceId: a.workspaceId,
				appId: a.id,
				type: type.key,
				name: v.name!,
				status,
				tags: v.tags ?? [],
				fields: v.fields ?? {},
				createdBy: user.id,
				updatedBy: user.id,
			})
			.returning();
		return c.json(recordOut(row), 201);
	});

	// Change some of a record's values: `fields` are merged into the ones it has.
	api.patch("/api/records/:id", async (c) => {
		const user = c.get("user");
		const found = await recordFor(c.req.param("id"), user.id);
		if (!found) return bad(c, "No such record.", 404);
		const type = found.app.definition.types.find((t) => t.key === found.record.type);
		if (!type) return bad(c, "This record's type is no longer in its app.");
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const v = readValues(body, type, found.app.definition, true);
		if ("error" in v) return bad(c, v.error!);
		const problem = await checkValues(found.app.definition, found.app.id, type, found.record, v, found.record.id);
		if (problem) return bad(c, problem);
		const [row] = await db
			.update(record)
			.set({ ...v, ...(v.fields ? { fields: { ...found.record.fields, ...v.fields } } : {}), updatedBy: user.id })
			.where(eq(record.id, found.record.id))
			.returning();
		return c.json(recordOut(row));
	});

	// Deleting marks the record deleted; restoring (Undo) brings it back.
	api.delete("/api/records/:id", async (c) => {
		const user = c.get("user");
		const found = await recordFor(c.req.param("id"), user.id);
		if (!found) return bad(c, "No such record.", 404);
		await db.update(record).set({ deletedAt: new Date(), updatedBy: user.id }).where(eq(record.id, found.record.id));
		return c.body(null, 204);
	});

	api.post("/api/records/:id/restore", async (c) => {
		const user = c.get("user");
		const found = await recordFor(c.req.param("id"), user.id, true);
		if (!found) return bad(c, "No such record.", 404);
		const [row] = await db.update(record).set({ deletedAt: null, updatedBy: user.id }).where(eq(record.id, found.record.id)).returning();
		return c.json(recordOut(row));
	});

	return api;
}
