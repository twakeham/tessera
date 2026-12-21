import { designIssues, type AppDefinition, type AppDesign } from "@tessera/core/appDesign";
import { readAppViews, readTweaks, readViewDef, type AppView } from "@tessera/core/appViews";
import { readClipObject, type LayoutClip } from "@tessera/core/layoutClipboard";
import { installPack, type TypePack } from "@tessera/core/packs";
import { GALLERY } from "@tessera/core/gallery";
import { retiredSlugs, slugProblem } from "@tessera/core/urls";
import { statusesFor, storedFields, type EntityTypeDef } from "@tessera/core/types";
import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import type { Auth } from "./auth";
import type { Db } from "./db";
import { app as appTable, appVersion, layoutComponent, member, oldSlug, personalView, record, user as userTable, viewTweaks, workspace } from "./db/schema";
import { exampleRecords, resolveRefs } from "./examples";
import { newId } from "./ids";
import { appSlug, newRecordCode, recordCodes, slugFree } from "./slugs";
import { valuesProblem } from "./validate";

export type { AppDefinition } from "@tessera/core/appDesign";

/** Workspace roles that can change apps' designs (until apps have roles of their own). */
const BUILDER_ROLES = new Set(["owner", "admin"]);

/** Sent by the browser while a builder is in Edit app: records are checked against the draft, not what's published. */
export const DRAFT_HEADER = "x-tessera-draft";

const isList = (v: unknown) => Array.isArray(v);
const isObjOf = (v: unknown, keys: string[]) => !!v && typeof v === "object" && !Array.isArray(v) && keys.every((k) => k in (v as object));

/** A design as sent by the browser, checked for its shape (what it says is checked by `designIssues`), or null. */
function readDesign(raw: unknown): AppDesign | null {
	if (!isObjOf(raw, ["name", "icon", "definition"])) return null;
	const d = raw as Record<string, unknown>;
	if (typeof d.name !== "string" || typeof d.icon !== "string" || !(d.color === null || d.color === undefined || typeof d.color === "string")) return null;
	const def = d.definition as Record<string, unknown>;
	if (!def || typeof def !== "object" || !["groups", "types", "workflows", "layoutComponents", "views", "dashboards"].every((k) => isList(def[k]))) return null;
	if (!(def.groups as unknown[]).every((g) => isObjOf(g, ["key", "name", "statuses"]) && isList((g as { statuses: unknown }).statuses))) return null;
	if (!(def.types as unknown[]).every((t) => isObjOf(t, ["key", "name", "group", "fields"]) && isList((t as { fields: unknown }).fields))) return null;
	if (!(def.views as unknown[]).every((v) => isObjOf(v, ["id", "name", "def"]) && readViewDef((v as { def: unknown }).def))) return null;
	return { name: d.name, icon: d.icon, color: (d.color as string | null | undefined) ?? null, definition: withViewIds(def as unknown as AppDefinition) };
}

/** A definition whose views all have ids (apps installed before views had them get theirs from their names). */
const withViewIds = (def: AppDefinition): AppDefinition => ({ ...def, views: readAppViews(def.views) });

type User = { id: string; name: string; email: string };
type Env = { Variables: { user: User } };
type RecordRow = typeof record.$inferSelect;

/** A record as the API sends it. */
const recordOut = (r: RecordRow) => ({
	id: r.id,
	code: r.code ?? r.id.slice(4),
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
		views: readAppViews(res.views.map((v) => ({ name: v.name, def: v.def }))),
		dashboards: res.dashboards.map((d) => ({ name: d.name, def: d.def })),
	};
	const id = newId("app");
	const name = pack.name ?? "New app";
	const icon = pack.icon ?? "box";
	await db.insert(appTable).values({ id, workspaceId, name, slug: await appSlug(db, workspaceId, name), icon, pack: pack.id ?? null, definition });
	const examples = exampleRecords(pack.id ?? "").filter((e) => definition.types.some((t) => t.key === e.type));
	const ids = new Map(examples.map((e) => [e.ref, newId("rec")]));
	const codes = recordCodes([...ids.values()]);
	if (examples.length)
		await db.insert(record).values(
			examples.map((e) => ({ id: ids.get(e.ref)!, code: codes.get(ids.get(e.ref)!)!, workspaceId, appId: id, type: e.type, name: e.name, status: e.status ?? null, fields: resolveRefs(e.fields ?? {}, ids), createdBy: userId, updatedBy: userId })),
		);
	return { id, name, icon, records: examples.length };
}

/** The API, over a database and sign-in (so tests can give it an in-memory database). */
export function createApp({ db, auth }: { db: Db; auth: Auth }): Hono<Env> {
	const api = new Hono<Env>();
	const bad = (c: Context, message: string, status: 400 | 401 | 403 | 404 = 400) => c.json({ error: message }, status);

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

	/** An app the user can see (in one of their workspaces), with its definition, draft and whether they can build. */
	const appFor = async (appId: string, userId: string) => {
		const a = (await db.select().from(appTable).where(eq(appTable.id, appId)))[0];
		const role = a ? await roleIn(a.workspaceId, userId) : null;
		if (!a || !role) return null;
		const draft = a.draft as AppDesign | null;
		return { ...a, definition: withViewIds(a.definition as AppDefinition), draft: draft ? { ...draft, definition: withViewIds(draft.definition) } : null, canBuild: BUILDER_ROLES.has(role) };
	};

	/** The definition records are checked against: a builder in Edit app works with the draft. */
	const workingDef = (c: Context, a: { definition: AppDefinition; draft: AppDesign | null; canBuild: boolean }) => (c.req.header(DRAFT_HEADER) === "1" && a.canBuild && a.draft ? a.draft.definition : a.definition);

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
			.select({ id: workspace.id, name: workspace.name, slug: workspace.slug, role: member.role })
			.from(member)
			.innerJoin(workspace, eq(member.workspaceId, workspace.id))
			.where(eq(member.userId, user.id))
			.orderBy(asc(workspace.createdAt));
		return c.json({ user, workspaces: rows });
	});

	// A person's saved layout components: parts of layouts they reuse in any type of any app.
	const componentOut = (r: typeof layoutComponent.$inferSelect) => ({ id: r.id, name: r.name, icon: r.icon, clip: r.clip as LayoutClip });
	const readComponent = (body: Record<string, unknown>, partial: boolean) => {
		const out: { name?: string; icon?: string; clip?: LayoutClip } = {};
		if (body.name !== undefined || !partial) {
			if (typeof body.name !== "string" || !body.name.trim()) return { error: "Give it a name." };
			out.name = body.name.trim().slice(0, 120);
		}
		if (body.icon !== undefined || !partial) {
			if (typeof body.icon !== "string" || !body.icon.trim()) return { error: "Choose an icon." };
			out.icon = body.icon.trim().slice(0, 80);
		}
		if (body.clip !== undefined || !partial) {
			const clip = readClipObject(body.clip);
			if (!clip) return { error: "That isn't a part of a layout." };
			out.clip = clip;
		}
		return out;
	};

	api.get("/api/me/components", async (c) => {
		const rows = await db.select().from(layoutComponent).where(eq(layoutComponent.userId, c.get("user").id)).orderBy(asc(layoutComponent.createdAt));
		return c.json(rows.map(componentOut));
	});

	api.post("/api/me/components", async (c) => {
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const v = readComponent(body, false);
		if ("error" in v) return bad(c, v.error!);
		const [row] = await db
			.insert(layoutComponent)
			.values({ id: newId("cmp"), userId: c.get("user").id, name: v.name!, icon: v.icon!, clip: v.clip! })
			.returning();
		return c.json(componentOut(row), 201);
	});

	api.patch("/api/me/components/:id", async (c) => {
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const v = readComponent(body, true);
		if ("error" in v) return bad(c, v.error!);
		if (!Object.keys(v).length) return bad(c, "Nothing to change.");
		const [row] = await db
			.update(layoutComponent)
			.set(v)
			.where(and(eq(layoutComponent.id, c.req.param("id")), eq(layoutComponent.userId, c.get("user").id)))
			.returning();
		return row ? c.json(componentOut(row)) : bad(c, "No such component.", 404);
	});

	api.delete("/api/me/components/:id", async (c) => {
		const [row] = await db
			.delete(layoutComponent)
			.where(and(eq(layoutComponent.id, c.req.param("id")), eq(layoutComponent.userId, c.get("user").id)))
			.returning({ id: layoutComponent.id });
		return row ? c.body(null, 204) : bad(c, "No such component.", 404);
	});

	// Someone's own views of an app, and their tweaks to its views.
	const viewOut = (r: typeof personalView.$inferSelect): AppView => ({ id: r.id, name: r.name, ...(r.icon ? { icon: r.icon } : {}), def: readViewDef(r.def)! });
	const readPersonalView = (body: Record<string, unknown>, partial: boolean) => {
		const out: { name?: string; icon?: string | null; def?: AppView["def"] } = {};
		if (body.name !== undefined || !partial) {
			if (typeof body.name !== "string" || !body.name.trim()) return { error: "Give the view a name." };
			out.name = body.name.trim().slice(0, 120);
		}
		if (body.icon !== undefined) {
			if (body.icon !== null && typeof body.icon !== "string") return { error: "Choose an icon." };
			out.icon = typeof body.icon === "string" && body.icon.trim() ? body.icon.trim().slice(0, 80) : null;
		}
		if (body.def !== undefined || !partial) {
			const def = readViewDef(body.def);
			if (!def) return { error: "That isn't a view." };
			out.def = def;
		}
		return out;
	};

	api.get("/api/apps/:app/my-views", async (c) => {
		const user = c.get("user");
		const a = await appFor(c.req.param("app"), user.id);
		if (!a) return bad(c, "No such app.", 404);
		const views = await db.select().from(personalView).where(and(eq(personalView.appId, a.id), eq(personalView.userId, user.id))).orderBy(asc(personalView.createdAt));
		const tweaks = await db.select().from(viewTweaks).where(and(eq(viewTweaks.appId, a.id), eq(viewTweaks.userId, user.id)));
		return c.json({ views: views.map(viewOut), tweaks: Object.fromEntries(tweaks.map((t) => [t.view, t.tweaks])) });
	});

	api.post("/api/apps/:app/my-views", async (c) => {
		const user = c.get("user");
		const a = await appFor(c.req.param("app"), user.id);
		if (!a) return bad(c, "No such app.", 404);
		const v = readPersonalView((await c.req.json().catch(() => ({}))) as Record<string, unknown>, false);
		if ("error" in v) return bad(c, v.error!);
		const [row] = await db
			.insert(personalView)
			.values({ id: newId("pv"), userId: user.id, appId: a.id, name: v.name!, icon: v.icon ?? null, def: v.def! })
			.returning();
		return c.json(viewOut(row), 201);
	});

	api.patch("/api/apps/:app/my-views/:id", async (c) => {
		const v = readPersonalView((await c.req.json().catch(() => ({}))) as Record<string, unknown>, true);
		if ("error" in v) return bad(c, v.error!);
		if (!Object.keys(v).length) return bad(c, "Nothing to change.");
		const [row] = await db
			.update(personalView)
			.set(v)
			.where(and(eq(personalView.id, c.req.param("id")), eq(personalView.appId, c.req.param("app")), eq(personalView.userId, c.get("user").id)))
			.returning();
		return row ? c.json(viewOut(row)) : bad(c, "No such view.", 404);
	});

	api.delete("/api/apps/:app/my-views/:id", async (c) => {
		const [row] = await db
			.delete(personalView)
			.where(and(eq(personalView.id, c.req.param("id")), eq(personalView.appId, c.req.param("app")), eq(personalView.userId, c.get("user").id)))
			.returning({ id: personalView.id });
		return row ? c.body(null, 204) : bad(c, "No such view.", 404);
	});

	// Someone's tweaks to one of the app's views; none (an empty object) is Reset.
	api.put("/api/apps/:app/my-views/tweaks/:view", async (c) => {
		const user = c.get("user");
		const a = await appFor(c.req.param("app"), user.id);
		if (!a) return bad(c, "No such app.", 404);
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const tweaks = readTweaks(body.tweaks);
		if (!tweaks) return bad(c, "Those aren't changes to a view.");
		const view = c.req.param("view").slice(0, 200);
		if (!Object.keys(tweaks).length) {
			await db.delete(viewTweaks).where(and(eq(viewTweaks.userId, user.id), eq(viewTweaks.appId, a.id), eq(viewTweaks.view, view)));
			return c.body(null, 204);
		}
		await db
			.insert(viewTweaks)
			.values({ userId: user.id, appId: a.id, view, tweaks })
			.onConflictDoUpdate({ target: [viewTweaks.userId, viewTweaks.appId, viewTweaks.view], set: { tweaks, updatedAt: new Date() } });
		return c.body(null, 204);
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
		const apps = await db.select({ id: appTable.id, name: appTable.name, slug: appTable.slug, icon: appTable.icon, color: appTable.color, pack: appTable.pack }).from(appTable).where(eq(appTable.workspaceId, ws)).orderBy(asc(appTable.createdAt));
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

	/** An app as the API sends it: what's published, and for builders the draft (with who last changed it). */
	const appOut = async (a: NonNullable<Awaited<ReturnType<typeof appFor>>>) => {
		const by = a.canBuild && a.draft && a.draftUpdatedBy ? (await db.select({ name: userTable.name }).from(userTable).where(eq(userTable.id, a.draftUpdatedBy)))[0]?.name : undefined;
		const ws = (await db.select({ slug: workspace.slug }).from(workspace).where(eq(workspace.id, a.workspaceId)))[0];
		// Its types' and views' old slugs, so addresses from before they were renamed still lead to them.
		const old = await db.select({ kind: oldSlug.kind, slug: oldSlug.slug, target: oldSlug.target }).from(oldSlug).where(and(eq(oldSlug.scope, a.id), inArray(oldSlug.kind, ["type", "view"])));
		const aliases = { types: {} as Record<string, string>, views: {} as Record<string, string> };
		for (const o of old) (o.kind === "type" ? aliases.types : aliases.views)[o.slug] = o.target;
		return {
			id: a.id,
			workspaceId: a.workspaceId,
			workspaceSlug: ws?.slug ?? a.workspaceId,
			name: a.name,
			slug: a.slug ?? a.id,
			icon: a.icon,
			color: a.color,
			definition: a.definition,
			version: a.version,
			canBuild: a.canBuild,
			aliases,
			...(a.canBuild ? { draft: a.draft ? { design: a.draft, revision: a.draftRevision, updatedAt: a.draftUpdatedAt?.toISOString() ?? null, updatedBy: by ?? null } : null, draftRevision: a.draftRevision } : {}),
		};
	};

	// Which workspace (and app) a web address names, by their slugs now or before (`ws`, and `app` if given).
	api.get("/api/resolve", async (c) => {
		const user = c.get("user");
		const wsSlug = c.req.query("ws") ?? "";
		const appSlugQ = c.req.query("app");
		const byOld = async (kind: string, scope: string, slug: string) => (await db.select({ t: oldSlug.target }).from(oldSlug).where(and(eq(oldSlug.kind, kind), eq(oldSlug.scope, scope), eq(oldSlug.slug, slug))))[0]?.t;
		const ws = (await db.select({ id: workspace.id, slug: workspace.slug }).from(workspace).where(eq(workspace.slug, wsSlug)))[0] ?? (await (async () => {
			const id = await byOld("workspace", "", wsSlug);
			return id ? (await db.select({ id: workspace.id, slug: workspace.slug }).from(workspace).where(eq(workspace.id, id)))[0] : undefined;
		})());
		if (!ws || !(await roleIn(ws.id, user.id))) return bad(c, "No such workspace.", 404);
		if (appSlugQ === undefined) return c.json({ workspace: ws });
		const a = (await db.select({ id: appTable.id, slug: appTable.slug }).from(appTable).where(and(eq(appTable.workspaceId, ws.id), eq(appTable.slug, appSlugQ))))[0] ?? (await (async () => {
			const id = await byOld("app", ws.id, appSlugQ);
			return id ? (await db.select({ id: appTable.id, slug: appTable.slug }).from(appTable).where(eq(appTable.id, id)))[0] : undefined;
		})());
		if (!a) return bad(c, "No such app.", 404);
		return c.json({ workspace: ws, app: a });
	});

	// Change a workspace's or an app's web address; the old one keeps leading to it.
	const setSlug = async (c: Context<Env>, kind: "workspace" | "app", scope: string, id: string, current: string | null) => {
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const slug = typeof body.slug === "string" ? body.slug.trim() : "";
		const problem = slugProblem(slug, kind === "workspace");
		if (problem) return bad(c, problem);
		if (slug === current) return c.json({ slug });
		if (!(await slugFree(db, kind, scope, slug, id))) return bad(c, `“${slug}” is taken: choose another.`);
		await db.transaction(async (tx) => {
			if (current) await tx.insert(oldSlug).values({ kind, scope, slug: current, target: id }).onConflictDoUpdate({ target: [oldSlug.kind, oldSlug.scope, oldSlug.slug], set: { target: id } });
			await tx.delete(oldSlug).where(and(eq(oldSlug.kind, kind), eq(oldSlug.scope, scope), eq(oldSlug.slug, slug)));
			if (kind === "workspace") await tx.update(workspace).set({ slug }).where(eq(workspace.id, id));
			else await tx.update(appTable).set({ slug }).where(eq(appTable.id, id));
		});
		return c.json({ slug });
	};
	api.patch("/api/apps/:app/slug", async (c) => {
		const found = await builderApp(c);
		if (found.error) return found.error;
		return setSlug(c, "app", found.app.workspaceId, found.app.id, found.app.slug);
	});
	api.patch("/api/workspaces/:ws/slug", async (c) => {
		const ws = (await db.select().from(workspace).where(eq(workspace.id, c.req.param("ws"))))[0];
		const role = ws ? await roleIn(ws.id, c.get("user").id) : null;
		if (!ws || !role) return bad(c, "No such workspace.", 404);
		if (!BUILDER_ROLES.has(role)) return bad(c, "Only the workspace's owners and admins can change its web address.", 403);
		return setSlug(c, "workspace", "", ws.id, ws.slug);
	});

	api.get("/api/apps/:app", async (c) => {
		const a = await appFor(c.req.param("app"), c.get("user").id);
		if (!a) return bad(c, "No such app.", 404);
		return c.json(await appOut(a));
	});

	/** A builder's app, or the response to send instead. */
	const builderApp = async (c: Context<Env>) => {
		const a = await appFor(c.req.param("app")!, c.get("user").id);
		if (!a) return { error: bad(c, "No such app.", 404) };
		if (!a.canBuild) return { error: bad(c, "Only the workspace's owners and admins can change this app.", 403) };
		return { app: a };
	};
	const staleDraft = (c: Context) => c.json({ error: "Someone else changed this app's draft. Showing theirs." }, 409);

	// Save the draft: the whole design, as of the revision the editor started from (refused if it's moved on).
	api.put("/api/apps/:app/draft", async (c) => {
		const found = await builderApp(c);
		if (found.error) return found.error;
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const design = readDesign(body.design);
		if (!design) return bad(c, "That isn't an app design.");
		if (body.revision !== found.app.draftRevision) return staleDraft(c);
		const [row] = await db
			.update(appTable)
			.set({ draft: design, draftRevision: sql`${appTable.draftRevision} + 1`, draftUpdatedAt: new Date(), draftUpdatedBy: c.get("user").id })
			.where(and(eq(appTable.id, found.app.id), eq(appTable.draftRevision, found.app.draftRevision)))
			.returning({ revision: appTable.draftRevision });
		if (!row) return staleDraft(c);
		return c.json({ revision: row.revision });
	});

	// Throw the draft away: everyone's back on what's published.
	api.delete("/api/apps/:app/draft", async (c) => {
		const found = await builderApp(c);
		if (found.error) return found.error;
		const [row] = await db
			.update(appTable)
			.set({ draft: null, draftRevision: sql`${appTable.draftRevision} + 1`, draftUpdatedAt: new Date(), draftUpdatedBy: c.get("user").id })
			.where(eq(appTable.id, found.app.id))
			.returning({ revision: appTable.draftRevision });
		return c.json({ revision: row.revision });
	});

	// Publish the draft: it becomes the app, the version it replaces is kept, and deleted types' records are deleted.
	api.post("/api/apps/:app/publish", async (c) => {
		const found = await builderApp(c);
		if (found.error) return found.error;
		const a = found.app;
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		if (body.revision !== a.draftRevision) return staleDraft(c);
		if (!a.draft) return bad(c, "There's no draft to publish.");
		const issue = designIssues(a.draft)[0];
		if (issue) return bad(c, `Fix the draft's problems first. ${issue.message}`);
		const user = c.get("user");
		const design = a.draft;
		const removed = a.definition.types.filter((t) => !design.definition.types.some((x) => x.key === t.key)).map((t) => t.key);
		const published = await db.transaction(async (tx) => {
			const [row] = await tx
				.update(appTable)
				.set({ name: design.name.trim(), icon: design.icon, color: design.color, definition: design.definition, version: a.version + 1, draft: null, draftRevision: sql`${appTable.draftRevision} + 1`, draftUpdatedAt: new Date(), draftUpdatedBy: user.id })
				.where(and(eq(appTable.id, a.id), eq(appTable.draftRevision, a.draftRevision)))
				.returning();
			if (!row) return null;
			await tx.insert(appVersion).values({ appId: a.id, version: a.version, name: a.name, icon: a.icon, color: a.color, definition: a.definition, replacedBy: user.id });
			if (removed.length) await tx.update(record).set({ deletedAt: new Date(), updatedBy: user.id }).where(and(eq(record.appId, a.id), inArray(record.type, removed), isNull(record.deletedAt)));
			// Renamed types and views: their old addresses keep leading to them.
			const retired = retiredSlugs(a.definition, design.definition);
			const olds = [...Object.entries(retired.types).map(([slug, target]) => ({ kind: "type", slug, target })), ...Object.entries(retired.views).map(([slug, target]) => ({ kind: "view", slug, target }))];
			for (const o of olds) await tx.insert(oldSlug).values({ ...o, scope: a.id }).onConflictDoUpdate({ target: [oldSlug.kind, oldSlug.scope, oldSlug.slug], set: { target: o.target } });
			return row;
		});
		if (!published) return staleDraft(c);
		return c.json(await appOut({ ...published, definition: published.definition as AppDefinition, draft: null, canBuild: true }));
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
		const def = workingDef(c, a);
		const type = def.types.find((t) => t.key === body.type);
		if (!type) return bad(c, `“${String(body.type)}” isn't one of this app's types.`);
		const v = readValues(body, type, def, false);
		if ("error" in v) return bad(c, v.error!);
		const status = v.status !== undefined ? v.status : (statusesFor(type, def.groups)[0] ?? null);
		const problem = await checkValues(def, a.id, type, { status: null, tags: [], fields: {} }, { ...v, status });
		if (problem) return bad(c, problem);
		const id = newId("rec");
		const [row] = await db
			.insert(record)
			.values({
				id,
				code: await newRecordCode(db, a.id, id),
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
		const def = workingDef(c, found.app);
		const type = def.types.find((t) => t.key === found.record.type);
		if (!type) return bad(c, "This record's type is no longer in its app.");
		const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
		const v = readValues(body, type, def, true);
		if ("error" in v) return bad(c, v.error!);
		const problem = await checkValues(def, found.app.id, type, found.record, v, found.record.id);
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
