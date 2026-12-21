/**
 * Readable web addresses: `/acme/project-delivery/tasks/write-the-launch-faq-7k2p` for what the app's routes call
 * `/a/<app id>/r/<record id>`. Workspaces and apps have slugs of their own (kept by the server, with the old ones they
 * had); types go by their plural, views by their name (under the type they're listed with), records by their name
 * and a short code fixed when they're made. `prettyPath` turns an app route into its address and `internalPath` back.
 */
import type { AppDefinition } from "./appDesign";
import { readAppViews, viewPlace, type AppView } from "./appViews";
import type { EntityTypeDef } from "./types";

/** Words a workspace can't be called: the app's own pages and old-style addresses. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set(["a", "w", "r", "t", "v", "go", "api", "app", "apps", "sign-in", "sign-up", "sign-out", "login", "logout", "settings", "account", "admin", "help", "new", "edit", "views", "static", "assets"]);

/** Inside an app, words a type's address can't be (they're the app's own pages). */
const APP_WORDS = new Set(["edit", "views"]);

/** Text as an address part: lowercase ASCII letters, digits and single hyphens; accents folded ("Café" → "cafe"). */
export function slugify(text: string, max = 60): string {
	const folded = text
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/ß/g, "ss")
		.replace(/æ/gi, "ae")
		.replace(/ø/gi, "o")
		.replace(/['’]/g, "")
		.toLowerCase();
	return folded
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, max)
		.replace(/-+$/, "");
}

/** `base`, or `base-2`, `base-3`… whichever isn't taken. */
export function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
	if (!taken(base)) return base;
	for (let n = 2; ; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
}

/** A new workspace's or app's slug from its name (`fallback` when the name has no usable letters). */
export const nameSlug = (name: string, fallback: string, reserved = false) => {
	const s = slugify(name) || fallback;
	return reserved && RESERVED_SLUGS.has(s) ? `${s}-1` : s;
};

/** Whether a slug someone typed can be used: letters, digits and hyphens, not reserved. */
export function slugProblem(slug: string, workspace = false): string | null {
	if (!slug) return "Give it a web address.";
	if (slug.length > 60) return "That's too long: 60 characters at most.";
	if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return "Use lowercase letters, digits and single hyphens.";
	if (workspace && RESERVED_SLUGS.has(slug)) return `“${slug}” is used by Tessera itself.`;
	return null;
}

/** A type's address: its plural ("tasks"), or its key when that's empty or one of the app's own pages. */
export function typeSlug(t: Pick<EntityTypeDef, "key" | "name" | "plural">): string {
	const s = slugify(t.plural || t.name);
	return !s || APP_WORDS.has(s) ? t.key : s;
}

/** A record's address: its name, then its code ("write-the-launch-faq-7k2p"); just the code without a usable name. */
export function recordSlug(name: string, code: string): string {
	const s = slugify(name, 50);
	return s ? `${s}-${code}` : code;
}

/** The code at the end of a record's address. */
export const codeOf = (recordSlug: string): string => recordSlug.slice(recordSlug.lastIndexOf("-") + 1);

/** Where a view's address goes: under a type (its slug), or with the views not under one (null). */
function viewHome(v: AppView, def: AppDefinition): string | null {
	const p = viewPlace(v.def, def.types, def.groups);
	const t = p.kind === "type" ? def.types.find((x) => x.key === p.key) : undefined;
	return t ? typeSlug(t) : null;
}

/** Views' slugs from their names, unique where they're listed (`taken`: slugs already used there, e.g. by the app's views). */
function slugsOf(views: AppView[], def: AppDefinition): Map<string, { home: string | null; slug: string }> {
	const out = new Map<string, { home: string | null; slug: string }>();
	const used = new Set<string>();
	for (const v of views) {
		const home = viewHome(v, def);
		const slug = uniqueSlug(slugify(v.name) || "view", (s) => used.has(`${home}/${s}`) || s === "my");
		used.add(`${home}/${slug}`);
		out.set(v.id, { home, slug });
	}
	return out;
}

/** What the addresses of one app are made from. */
export interface UrlApp {
	id: string;
	slug: string;
	workspaceId: string;
	/** the published definition (and a builder's draft, for types and views only it has) */
	definition?: AppDefinition;
	draft?: AppDefinition | null;
	/** this person's own views */
	mine?: AppView[];
	records?: { id: string; name: string; type: string; code: string }[];
	/** old type and view slugs (from before they were renamed): slug → type key or view id */
	aliases?: { types: Record<string, string>; views: Record<string, string> };
}

export interface UrlData {
	workspaces: { id: string; slug: string }[];
	apps: UrlApp[];
}

/** The types to find addresses in: published first, then the draft's new ones. */
const typesOf = (a: UrlApp): EntityTypeDef[] => {
	const pub = a.definition?.types ?? [];
	return [...pub, ...(a.draft?.types ?? []).filter((t) => !pub.some((p) => p.key === t.key))];
};
const typeSlugOf = (a: UrlApp, key: string): string => {
	const t = typesOf(a).find((x) => x.key === key);
	return t ? typeSlug(t) : key;
};
/** The app's views: published, then the draft's new ones (a builder's, in Edit app). */
const appViews = (a: UrlApp): AppView[] => {
	const pub = readAppViews(a.definition?.views ?? []);
	return [...pub, ...readAppViews(a.draft?.views ?? []).filter((v) => !pub.some((p) => p.id === v.id))];
};
/** What views are placed by: the draft when there is one (it has every type the views can be under). */
const defOf = (a: UrlApp): AppDefinition => a.draft ?? a.definition ?? { groups: [], types: [], workflows: [], layoutComponents: [], views: [], dashboards: [] };

/** A view's address within its app ("tasks/board", "views/delivery-calendar", "tasks/my/open-tasks"), or null. */
function viewPath(a: UrlApp, id: string): string | null {
	const def = defOf(a);
	const app = slugsOf(appViews(a), def).get(id);
	if (app) return `${app.home ?? "views"}/${app.slug}`;
	const mine = slugsOf(a.mine ?? [], def).get(id);
	if (mine) return `${mine.home ?? "views"}/my/${mine.slug}`;
	return null;
}

const enc = encodeURIComponent;

/**
 * An app route's readable address ("/a/<app>/t/task" → "/acme/project-delivery/tasks"), or null when what it needs
 * isn't known (then the route's own address is used, which works just as well).
 */
export function prettyPath(path: string, data: UrlData): string | null {
	const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
	if (parts[0] === "w" && parts.length === 2) {
		const ws = data.workspaces.find((w) => w.id === parts[1]);
		return ws ? `/${ws.slug}` : null;
	}
	if (parts[0] !== "a" || parts.length < 2) return null;
	const a = data.apps.find((x) => x.id === parts[1]);
	const ws = a && data.workspaces.find((w) => w.id === a.workspaceId);
	if (!a || !ws) return null;
	const base = `/${ws.slug}/${a.slug}`;
	const [kind, x, y] = parts.slice(2);
	if (!kind) return base;
	if (kind === "t" && x) return `${base}/${enc(typeSlugOf(a, x))}`;
	if (kind === "v" && x) {
		const v = viewPath(a, x);
		return v ? `${base}/${v}` : null;
	}
	if (kind === "r" && x) {
		const r = a.records?.find((z) => z.id === x);
		return r ? `${base}/${enc(typeSlugOf(a, r.type))}/${recordSlug(r.name, r.code)}` : null;
	}
	if (kind === "edit") {
		if (!x) return `${base}/edit`;
		if (x === "g" && y) return `${base}/edit/groups/${enc(y)}`;
		if (x === "t" && y) return `${base}/edit/${enc(typeSlugOf(a, y))}${parts[5] ? `/${parts[5]}` : ""}`;
	}
	return null;
}

/** The type an address part names: by its slug (published, then draft), an old slug, or its key. */
function typeBySlug(a: UrlApp, slug: string): EntityTypeDef | undefined {
	const types = typesOf(a);
	const key = a.aliases?.types[slug];
	return types.find((t) => typeSlug(t) === slug) ?? (key ? types.find((t) => t.key === key) : undefined) ?? types.find((t) => t.key === slug);
}

/**
 * The app route an address inside an app names (`rest`: what follows "/<workspace>/<app>"), or null when it names
 * nothing. A name under a type is one of its views, else a record (by the code at its end).
 */
export function appRoute(a: UrlApp, rest: string[]): string | null {
	const base = `/a/${a.id}`;
	const [p0, p1, p2, p3] = rest.map(decodeURIComponent);
	if (!p0) return base;
	const def = defOf(a);
	const viewIn = (home: string | null, slug: string, mine: boolean) => {
		for (const [id, s] of slugsOf(mine ? (a.mine ?? []) : appViews(a), def)) if (s.home === home && s.slug === slug) return `${base}/v/${id}`;
		const old = !mine ? a.aliases?.views[slug] : undefined;
		return old && appViews(a).some((v) => v.id === old) ? `${base}/v/${old}` : null;
	};
	if (p0 === "edit") {
		if (!p1) return `${base}/edit`;
		if (p1 === "groups" && p2) return `${base}/edit/g/${p2}`;
		const t = typeBySlug(a, p1);
		return t ? `${base}/edit/t/${t.key}${p2 ? `/${p2}` : ""}` : null;
	}
	if (p0 === "views") {
		if (p1 === "my" && p2) return viewIn(null, p2, true);
		return p1 ? viewIn(null, p1, false) : null;
	}
	const t = typeBySlug(a, p0);
	if (!t) return null;
	const home = typeSlug(t);
	if (!p1) return `${base}/t/${t.key}`;
	if (p1 === "my" && p2 && !p3) return viewIn(home, p2, true);
	const view = viewIn(home, p1, false);
	if (view) return view;
	const code = codeOf(p1);
	const r = a.records?.find((z) => z.code === code);
	return r ? `${base}/r/${r.id}` : null;
}

/**
 * The type and view slugs a new version of an app stops using (renamed types and views): old slug → type key or view
 * id, so their old addresses keep working.
 */
export function retiredSlugs(before: AppDefinition, after: AppDefinition): { types: Record<string, string>; views: Record<string, string> } {
	const out = { types: {} as Record<string, string>, views: {} as Record<string, string> };
	for (const t of before.types) {
		const now = after.types.find((x) => x.key === t.key);
		if (now && typeSlug(now) !== typeSlug(t)) out.types[typeSlug(t)] = t.key;
	}
	const was = slugsOf(readAppViews(before.views), before);
	const is = slugsOf(readAppViews(after.views), after);
	for (const [id, s] of was) {
		const n = is.get(id);
		if (n && n.slug !== s.slug) out.views[s.slug] = id;
	}
	return out;
}