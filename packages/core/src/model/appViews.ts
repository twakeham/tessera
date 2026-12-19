/**
 * An app's saved views: their ids and where they're listed, a type's default view ("All <plural>"), and the tweaks
 * someone makes to a view while using it (kept for them alone) laid over the view's definition.
 */
import { uniqueKey } from "./typeEditing";
import { toKey, type EntityTypeDef, type GroupDef } from "./types";
import { columnFromId, emptyView, fieldColumn, NAME_COLUMN, parseView, resolveColumn, VIEW_KINDS, type ColumnDef, type ViewContext, type ViewDef } from "./views";

/** A saved view: the app's (in its definition) or someone's own. */
export interface AppView {
	/** the app's: a key made from its name; someone's own: the server's id */
	id: string;
	name: string;
	/** Lucide icon id (unset: the kind's icon) */
	icon?: string;
	def: ViewDef;
}

/** A type's built-in view's id: "all:<type key>". */
export const ALL_VIEW = "all:";
export const allViewId = (typeKey: string) => `${ALL_VIEW}${typeKey}`;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isFilterGroup = (v: unknown) => isObj(v) && (v.mode === "all" || v.mode === "any") && Array.isArray(v.items);

/**
 * A view's definition as stored (a definition the core made, or one written the way packs write them), with any
 * missing settings filled in; null if it can't be read.
 */
export function readViewDef(raw: unknown): ViewDef | null {
	if (!isObj(raw)) return null;
	const made = Array.isArray(raw.columns) && raw.columns.every((c) => isObj(c) && typeof c.kind === "string" && typeof c.id === "string") && isFilterGroup(raw.filters);
	if (!made) return parseView(raw).def;
	if (!VIEW_KINDS.includes(raw.kind as ViewDef["kind"]) || !Array.isArray(raw.types) || !raw.types.every((t) => typeof t === "string")) return null;
	const def = { ...emptyView(raw.types as string[]), ...(raw as Partial<ViewDef>) } as ViewDef;
	if (!def.columns.some((c) => c.id === "name")) def.columns = [NAME_COLUMN, ...def.columns];
	return def;
}

/** An app's views as stored, each with a unique id (older ones have none: theirs comes from the name) and a full definition. */
export function readAppViews(raw: unknown): AppView[] {
	if (!Array.isArray(raw)) return [];
	const taken = new Set<string>();
	const out: AppView[] = [];
	for (const v of raw) {
		if (!isObj(v)) continue;
		const def = readViewDef(v.def);
		if (!def) continue;
		const name = typeof v.name === "string" ? v.name : "View";
		const id = typeof v.id === "string" && v.id && !taken.has(v.id) ? v.id : uniqueKey(toKey(name) || "view", taken);
		taken.add(id);
		out.push({ id, name, ...(typeof v.icon === "string" && v.icon ? { icon: v.icon } : {}), def });
	}
	return out;
}

/** A new view for the app, its id made from its name (unique among `views`). */
export function newAppView(name: string, def: ViewDef, views: AppView[], icon?: string): AppView {
	return { id: uniqueKey(toKey(name) || "view", views.map((v) => v.id)), name, ...(icon ? { icon } : {}), def: structuredClone(def) };
}

/** A name not already used by one of `views` ("Overdue" → "Overdue 2"). */
export function freeViewName(name: string, views: { name: string }[]): string {
	const used = new Set(views.map((v) => v.name.trim().toLowerCase()));
	if (!used.has(name.trim().toLowerCase())) return name;
	const base = name.replace(/\s+\d+$/, "");
	for (let n = 2; ; n++) if (!used.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** A type's built-in view: every field, by name. */
export function typeAllView(type: EntityTypeDef): AppView {
	return {
		id: allViewId(type.key),
		name: `All ${(type.plural || type.name).toLowerCase()}`,
		icon: type.icon,
		def: { ...emptyView([type.key]), columns: [NAME_COLUMN, columnFromId("status"), ...type.fields.map((f) => fieldColumn(f.key))], sort: [{ by: "name", dir: "asc" }] },
	};
}

/** Where a view is listed: under a type, under a group, or in the Views section. */
export type ViewPlace = { kind: "type"; key: string } | { kind: "group"; key: string } | { kind: "views" };

/**
 * Where a view is listed: its `place` if that's still a type or group; otherwise under the one type it shows, the
 * group it shows (or that all its types are in), or in the Views section.
 */
export function viewPlace(def: ViewDef, types: EntityTypeDef[], groups: GroupDef[]): ViewPlace {
	const at = (key: string): ViewPlace | null => {
		if (key.startsWith("@")) return groups.some((g) => g.key === key.slice(1)) ? { kind: "group", key: key.slice(1) } : null;
		return types.some((t) => t.key === key) ? { kind: "type", key } : null;
	};
	if (def.place === "views") return { kind: "views" };
	const placed = def.place ? at(def.place) : null;
	if (placed) return placed;
	if (def.types.length === 1) {
		const one = at(def.types[0]);
		if (one) return one;
	}
	const groupsOf = new Set(def.types.map((k) => types.find((t) => t.key === k)?.group));
	const [g] = groupsOf;
	if (def.types.length > 1 && groupsOf.size === 1 && g && groups.some((x) => x.key === g)) return { kind: "group", key: g };
	return { kind: "views" };
}

/** A type's views, as its tabs: its default (a chosen view of the app's, or "All <plural>"), then the app's others listed under it. */
export function typeViews(type: EntityTypeDef, views: AppView[], types: EntityTypeDef[], groups: GroupDef[]): AppView[] {
	const chosen = type.defaultView ? views.find((v) => v.id === type.defaultView) : undefined;
	const listed = views.filter((v) => v !== chosen && (() => {
		const p = viewPlace(v.def, types, groups);
		return p.kind === "type" && p.key === type.key;
	})());
	return [chosen ?? typeAllView(type), ...listed];
}

// ---------------------------------------------------------------- tweaks

/** What someone can change about a view while using it. */
export const TWEAK_KEYS = ["kind", "columns", "widths", "fill", "freeze", "density", "wrap", "wrapLines", "formats", "summary", "sort", "group", "groupSummaries", "groupFieldNames", "filters", "highlight", "board", "calendar", "gantt"] as const;
export type TweakKey = (typeof TWEAK_KEYS)[number];

/** Someone's changes to a view: the settings they changed (null: a setting they cleared). */
export type ViewTweaks = { [K in TweakKey]?: ViewDef[K] | null };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A view's definition with someone's tweaks laid over it. */
export function applyTweaks(def: ViewDef, tweaks: ViewTweaks | null | undefined): ViewDef {
	if (!tweaks) return def;
	const out = { ...def } as Record<string, unknown>;
	for (const k of TWEAK_KEYS) {
		if (!(k in tweaks)) continue;
		const v = tweaks[k];
		if (v === null || v === undefined) delete out[k];
		else out[k] = v;
	}
	return out as unknown as ViewDef;
}

/** The tweaks that turn `base` into `next`: only the settings that differ. */
export function tweaksBetween(base: ViewDef, next: ViewDef): ViewTweaks {
	const out: Record<string, unknown> = {};
	for (const k of TWEAK_KEYS) if (!same(base[k], next[k])) out[k] = next[k] ?? null;
	return out as ViewTweaks;
}

export const hasTweaks = (t: ViewTweaks | null | undefined): boolean => !!t && Object.keys(t).length > 0;

/** Tweaks as sent or stored: only the known settings, roughly the right shape. */
export function readTweaks(raw: unknown): ViewTweaks | null {
	if (!isObj(raw)) return null;
	const out: Record<string, unknown> = {};
	const lists: TweakKey[] = ["columns", "fill", "wrap", "sort", "group", "highlight"];
	const maps: TweakKey[] = ["widths", "formats", "summary", "board", "calendar", "gantt"];
	for (const k of TWEAK_KEYS) {
		if (!(k in raw)) continue;
		const v = raw[k];
		if (v === null) out[k] = null;
		else if (lists.includes(k) ? Array.isArray(v) : maps.includes(k) ? isObj(v) : k === "filters" ? isFilterGroup(v) : k === "kind" ? VIEW_KINDS.includes(v as ViewDef["kind"]) : ["string", "number", "boolean"].includes(typeof v)) out[k] = v;
		else return null;
	}
	return out as ViewTweaks;
}

/**
 * Tweaks that still fit the view: columns, sort and group levels that no longer resolve (a removed field, say) are
 * dropped, and settings left the same as the view's are forgotten. Filters stay: their unusable rows show why.
 */
export function fitTweaks(tweaks: ViewTweaks, base: ViewDef, ctx: Pick<ViewContext, "types" | "groups">): ViewTweaks {
	const next = applyTweaks(base, tweaks);
	const own = new Map(next.columns.map((c) => [c.id, c]));
	const resolves = (c: ColumnDef) => !resolveColumn(c, next, ctx).invalid || base.columns.some((b) => b.id === c.id);
	const known = (id: string) => resolves(own.get(id) ?? columnFromId(id));
	const fitted: ViewDef = {
		...next,
		columns: next.columns.filter(resolves),
		sort: next.sort.filter((s) => known(s.by)),
		group: next.group.filter((g) => known(g.by)),
	};
	return tweaksBetween(base, fitted);
}
