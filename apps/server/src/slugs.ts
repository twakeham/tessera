/**
 * Web addresses: workspaces' and apps' slugs (made from their names, unique, with the old ones kept when they're
 * changed) and records' codes (from their ids, unique in their app).
 */
import { nameSlug, uniqueSlug } from "@tessera/core/urls";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "./db";
import { app, oldSlug, record, workspace } from "./db/schema";

type Tx = Pick<Db, "select" | "insert" | "update">;

/** Whether a slug is someone's, now or before. */
async function used(db: Tx, kind: "workspace" | "app", scope: string, slug: string): Promise<boolean> {
	const now =
		kind === "workspace"
			? await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.slug, slug))
			: await db.select({ id: app.id }).from(app).where(and(eq(app.workspaceId, scope), eq(app.slug, slug)));
	if (now.length) return true;
	return (await db.select({ t: oldSlug.target }).from(oldSlug).where(and(eq(oldSlug.kind, kind), eq(oldSlug.scope, scope), eq(oldSlug.slug, slug)))).length > 0;
}

/** A free slug for a new workspace, from its name. */
export async function workspaceSlug(db: Tx, name: string): Promise<string> {
	const taken = new Set<string>();
	const base = nameSlug(name, "workspace", true);
	for (let s = base; ; ) {
		if (!(await used(db, "workspace", "", s))) return s;
		taken.add(s);
		s = uniqueSlug(base, (x) => taken.has(x));
	}
}

/** A free slug for a new app in a workspace, from its name. */
export async function appSlug(db: Tx, workspaceId: string, name: string): Promise<string> {
	const taken = new Set<string>();
	const base = nameSlug(name, "app");
	for (let s = base; ; ) {
		if (!(await used(db, "app", workspaceId, s))) return s;
		taken.add(s);
		s = uniqueSlug(base, (x) => taken.has(x));
	}
}

/** Whether a slug can be given to a workspace (`scope` "") or an app (its workspace): free, or `owner`'s own (now or before). */
export async function slugFree(db: Tx, kind: "workspace" | "app", scope: string, slug: string, owner: string): Promise<boolean> {
	const now =
		kind === "workspace"
			? await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.slug, slug))
			: await db.select({ id: app.id }).from(app).where(and(eq(app.workspaceId, scope), eq(app.slug, slug)));
	if (now.some((r) => r.id !== owner)) return false;
	const before = await db.select({ t: oldSlug.target }).from(oldSlug).where(and(eq(oldSlug.kind, kind), eq(oldSlug.scope, scope), eq(oldSlug.slug, slug)));
	return before.every((r) => r.t === owner);
}

/** A record's code from its id ("rec_7k2p…" → "7k2p"), longer when the short one is taken in its app. */
export const recordCode = (id: string, taken: (code: string) => boolean): string => {
	const short = id.slice(4, 8);
	return taken(short) ? id.slice(4) : short;
};

/** Codes for records being made together (an app's examples), unique among them and the app's others. */
export function recordCodes(ids: string[], existing: Iterable<string> = []): Map<string, string> {
	const taken = new Set(existing);
	const out = new Map<string, string>();
	for (const id of ids) {
		const code = recordCode(id, (c) => taken.has(c));
		taken.add(code);
		out.set(id, code);
	}
	return out;
}

/** The code for one new record in an app. */
export async function newRecordCode(db: Tx, appId: string, id: string): Promise<string> {
	const short = id.slice(4, 8);
	const clash = await db.select({ id: record.id }).from(record).where(and(eq(record.appId, appId), eq(record.code, short)));
	return clash.length ? id.slice(4) : short;
}

/** Give workspaces, apps and records made before addresses were readable their slugs and codes. */
export async function fillSlugs(db: Db): Promise<void> {
	for (const w of await db.select({ id: workspace.id, name: workspace.name }).from(workspace).where(isNull(workspace.slug)))
		await db.update(workspace).set({ slug: await workspaceSlug(db, w.name) }).where(eq(workspace.id, w.id));
	for (const a of await db.select({ id: app.id, workspaceId: app.workspaceId, name: app.name }).from(app).where(isNull(app.slug)))
		await db.update(app).set({ slug: await appSlug(db, a.workspaceId, a.name) }).where(eq(app.id, a.id));
	const missing = await db.select({ id: record.id, appId: record.appId }).from(record).where(isNull(record.code));
	const apps = [...new Set(missing.map((r) => r.appId))];
	for (const appId of apps) {
		const have = await db.select({ code: record.code }).from(record).where(eq(record.appId, appId));
		const codes = recordCodes(
			missing.filter((r) => r.appId === appId).map((r) => r.id),
			have.map((r) => r.code).filter((c): c is string => !!c),
		);
		for (const [id, code] of codes) await db.update(record).set({ code }).where(eq(record.id, id));
	}
}
