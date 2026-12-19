/**
 * An app's design (its settings and definition) as builders change it: a draft compared with what's published. What
 * changed, what's wrong with it, and what publishing it would do to the records. Publishing never rewrites records:
 * values that stop fitting show as problems, and a deleted type's records are deleted (recoverably).
 */
import { readAppViews, type AppView } from "./appViews";
import { isoDateAdapter } from "./dates";
import { renameViewKeys } from "./packs";
import { entityProblems, type CheckContext } from "./form";
import { isEmptyValue } from "./frontmatter";
import type { SavedComponent } from "./layoutClipboard";
import { groupIssues, uniqueKey } from "./typeEditing";
import { isCalculated, toKey, DEFAULT_STATUSES, type EntityTypeDef, type GroupDef } from "./types";
import { typeIssues } from "./validation";
import { pluralOf } from "./inferType";
import type { WorkflowDef } from "./workflows";

/** An app's definition, stored as one JSON document. */
export interface AppDefinition {
	groups: GroupDef[];
	types: EntityTypeDef[];
	workflows: WorkflowDef[];
	layoutComponents: SavedComponent[];
	/** the app's saved views (see appViews.ts: stored ones may lack ids until read with `readAppViews`) */
	views: AppView[];
	/** saved dashboards (from its pack), not used yet */
	dashboards: { name: string; def: unknown }[];
}

/** An app's name, icon and accent colour. */
export interface AppSettings {
	name: string;
	/** Lucide icon id */
	icon: string;
	/** #rrggbb, or null for the theme's accent */
	color: string | null;
}

/** Everything a builder can change: the settings and the definition. */
export interface AppDesign extends AppSettings {
	definition: AppDefinition;
}

/** A record, as far as the design's effects on it go. */
export interface DesignRecord {
	id: string;
	type: string;
	status: string | null;
	tags: string[];
	fields: Record<string, unknown>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const plural = (t: EntityTypeDef) => t.plural || t.name;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const listText = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** Whether the keys of `b` come in the same order as the same keys in `a`. */
const sameOrder = (a: string[], b: string[]) => {
	const shared = new Set(a.filter((k) => b.includes(k)));
	return same(
		a.filter((k) => shared.has(k)),
		b.filter((k) => shared.has(k)),
	);
};

/** What a field changed in a type, in words ("added Effort", "changed Priority"). */
function fieldChanges(before: EntityTypeDef, after: EntityTypeDef): string[] {
	const out: string[] = [];
	const label = (f: { label: string; key: string }) => f.label || f.key;
	const added = after.fields.filter((f) => !before.fields.some((g) => g.key === f.key));
	const removed = before.fields.filter((f) => !after.fields.some((g) => g.key === f.key));
	const changed = after.fields.filter((f) => {
		const g = before.fields.find((x) => x.key === f.key);
		return g && !same(f, g);
	});
	if (added.length) out.push(`added ${listText(added.map(label))}`);
	if (removed.length) out.push(`removed ${listText(removed.map(label))}`);
	if (changed.length) out.push(`changed ${listText(changed.map(label))}`);
	if (!sameOrder(
		before.fields.map((f) => f.key),
		after.fields.map((f) => f.key),
	))
		out.push("reordered its fields");
	const { fields: _a, ...restBefore } = before;
	const { fields: _b, ...restAfter } = after;
	if (!same(restBefore, restAfter)) out.push("changed its settings");
	return out;
}

/** The draft's changes from what's published, in words, one per line ("Added type Risk", "Changed Tasks: added Effort"). */
export function designChanges(published: AppDesign, draft: AppDesign): string[] {
	const out: string[] = [];
	if (published.name !== draft.name) out.push(`Renamed the app to “${draft.name}”`);
	if (published.icon !== draft.icon) out.push("Changed the app's icon");
	if (published.color !== draft.color) out.push("Changed the app's colour");
	const p = published.definition;
	const d = draft.definition;

	for (const g of d.groups) {
		const was = p.groups.find((x) => x.key === g.key);
		if (!was) out.push(`Added group ${g.name}`);
		else if (!same(was, g)) out.push(`Changed group ${g.name}`);
	}
	for (const g of p.groups) if (!d.groups.some((x) => x.key === g.key)) out.push(`Removed group ${g.name}`);
	if (!sameOrder(
		p.groups.map((g) => g.key),
		d.groups.map((g) => g.key),
	))
		out.push("Reordered the groups");

	for (const t of d.types) {
		const was = p.types.find((x) => x.key === t.key);
		if (!was) out.push(`Added type ${t.name}`);
		else if (!same(was, t)) {
			const parts = fieldChanges(was, t);
			out.push(`Changed ${plural(t)}${parts.length ? `: ${parts.join("; ")}` : ""}`);
		}
	}
	for (const t of p.types) if (!d.types.some((x) => x.key === t.key)) out.push(`Deleted type ${t.name}`);
	if (!sameOrder(
		p.types.map((t) => t.key),
		d.types.map((t) => t.key),
	))
		out.push("Reordered the types");

	if (!same(p.workflows, d.workflows)) out.push("Changed the workflows");
	const pv = readAppViews(p.views);
	const dv = readAppViews(d.views);
	for (const v of dv) {
		const was = pv.find((x) => x.id === v.id);
		if (!was) out.push(`Added view ${v.name}`);
		else if (was.name !== v.name) out.push(`Renamed view ${was.name} to ${v.name}${same({ ...was, name: "" }, { ...v, name: "" }) ? "" : ", and changed it"}`);
		else if (!same(was, v)) out.push(`Changed view ${v.name}`);
	}
	for (const v of pv) if (!dv.some((x) => x.id === v.id)) out.push(`Deleted view ${v.name}`);
	if (!sameOrder(
		pv.map((v) => v.id),
		dv.map((v) => v.id),
	))
		out.push("Reordered the views");
	if (!same(p.dashboards, d.dashboards)) out.push("Changed the dashboards");
	if (!same(p.layoutComponents, d.layoutComponents)) out.push("Changed the saved form components");
	return out;
}

/** A problem with a draft, located: "app:name", "group:<key>:<at>" or "type:<key>:<at>" (see TypeIssue). */
export interface DesignIssue {
	at: string;
	message: string;
}

/** What's wrong with a draft. Any problem blocks publishing. */
export function designIssues(draft: AppDesign): DesignIssue[] {
	const out: DesignIssue[] = [];
	const { groups, types } = draft.definition;
	if (!draft.name.trim()) out.push({ at: "app:name", message: "Give the app a name." });
	if (!groups.length) out.push({ at: "app:groups", message: "An app needs at least one group." });
	groups.forEach((g, i) => {
		const others = groups.filter((_, j) => j !== i).map((x) => x.key);
		for (const issue of groupIssues(g, { groupKeys: others, isNew: true })) out.push({ at: `group:${g.key}:${issue.at}`, message: `${g.name || "A group"}: ${issue.message}` });
	});
	const groupKeys = groups.map((g) => g.key);
	types.forEach((t, i) => {
		const others = types.filter((_, j) => j !== i).map((x) => x.key);
		for (const issue of typeIssues(t, { typeKeys: others, groupKeys, isNew: true, types, groups })) out.push({ at: `type:${t.key}:${issue.at}`, message: `${t.name || "A type"}: ${issue.message}` });
	});
	for (const v of readAppViews(draft.definition.views)) if (!v.name.trim()) out.push({ at: `view:${v.id}:name`, message: "Give every view a name." });
	return out;
}

/** Something publishing does to existing records. */
export interface PublishEffect {
	message: string;
	/** "danger": records are deleted; "warning": values stop fitting; "info": values are hidden, but kept */
	severity: "danger" | "warning" | "info";
}

/** Problems with each value of a record under a definition (error keys only). */
function errorKeys(type: EntityTypeDef, r: DesignRecord, def: AppDefinition, ctx: CheckContext): Set<string> {
	const values = { ...r.fields, status: r.status, tags: r.tags };
	return new Set(entityProblems(type, values, { ...ctx, types: def.types, groups: def.groups, path: r.id }).filter((p) => p.severity === "error").map((p) => p.key));
}

/**
 * What publishing the draft would do to the records: a deleted type's records are deleted; a removed field's values
 * are hidden; values that stop fitting a changed field (or a removed status) are counted.
 */
export function publishEffects(published: AppDefinition, draft: AppDefinition, records: DesignRecord[]): PublishEffect[] {
	const out: PublishEffect[] = [];
	const byType = new Map<string, DesignRecord[]>();
	for (const r of records) byType.set(r.type, [...(byType.get(r.type) ?? []), r]);
	const byId = new Map(records.map((r) => [r.id, r]));
	const ctxFor = (def: AppDefinition): CheckContext => ({
		types: def.types,
		groups: def.groups,
		dates: isoDateAdapter,
		resolve: (id) => {
			const r = byId.get(id);
			return r ? { path: r.id, type: def.types.find((t) => t.key === r.type) ?? null } : null;
		},
		others: (typeKey, key) => (byType.get(typeKey) ?? []).map((r) => ({ path: r.id, name: "", value: r.fields[key] })),
	});
	const before = ctxFor(published);
	const after = ctxFor(draft);

	for (const t of published.types) {
		const rows = byType.get(t.key) ?? [];
		const next = draft.types.find((x) => x.key === t.key);
		if (!next) {
			if (rows.length) out.push({ severity: "danger", message: `Deleting ${plural(t)} also deletes its ${count(rows.length, "record", "records")}.` });
			continue;
		}
		if (same(t, next) && same(published.groups.find((g) => g.key === t.group), draft.groups.find((g) => g.key === next.group))) continue;
		const lower = plural(next).toLowerCase();
		for (const f of t.fields) {
			if (isCalculated(f) || next.fields.some((g) => g.key === f.key)) continue;
			const n = rows.filter((r) => !isEmptyValue(r.fields[f.key])).length;
			if (n) out.push({ severity: "info", message: `Removing ${f.label || f.key} hides its values on ${count(n, next.name.toLowerCase(), lower)}. They're kept, and come back if it's added again.` });
		}
		const broken = new Map<string, number>();
		for (const r of rows) {
			const was = errorKeys(t, r, published, before);
			for (const key of errorKeys(next, r, draft, after)) if (!was.has(key)) broken.set(key, (broken.get(key) ?? 0) + 1);
		}
		for (const [key, n] of broken) {
			const label = key === "status" ? "Status" : (next.fields.find((f) => f.key === key)?.label ?? key);
			const what = key === "status" ? "a status that's no longer one of theirs" : "a value that no longer fits";
			out.push({ severity: "warning", message: `${label}: ${count(n, next.name.toLowerCase(), lower)} ${n === 1 ? "has" : "have"} ${what}. ${n === 1 ? "It shows" : "They show"} as a problem until changed.` });
		}
	}
	return out;
}

/** A new group, its key made from its name (unique among `groups`). */
export function newGroup(name: string, groups: GroupDef[]): GroupDef {
	return { key: uniqueKey(toKey(name) || "group", groups.map((g) => g.key)), name, icon: "folder", statuses: [...DEFAULT_STATUSES] };
}

/**
 * A key made from a new name for something not yet published (its key follows its name until then), unique among
 * `others`; the current key when the name gives nothing usable.
 */
export const keyFromName = (name: string, current: string, others: string[]): string => {
	const base = toKey(name);
	return base ? uniqueKey(base, others) : current;
};

/** The definition with a group's key changed: the group, its types, and relation fields that target it ("@key"). */
export function renameGroupKey(def: AppDefinition, from: string, to: string): AppDefinition {
	if (from === to) return def;
	const keys = new Map([[`@${from}`, `@${to}`]]);
	return {
		...def,
		groups: def.groups.map((g) => (g.key === from ? { ...g, key: to } : g)),
		types: def.types.map((t) => ({
			...t,
			group: t.group === from ? to : t.group,
			fields: t.fields.map((f) => (f.targets?.includes(`@${from}`) ? { ...f, targets: f.targets.map((x) => (x === `@${from}` ? `@${to}` : x)) } : f)),
		})),
		views: renameViews(def.views, keys),
	};
}

/** Views with renamed type keys (or "@group" keys) in what they show, their columns, filters and where they're listed. */
function renameViews(views: AppView[], keys: Map<string, string>): AppView[] {
	return readAppViews(views).map((v) => {
		const def = renameViewKeys(v.def, keys);
		if (def.place && keys.has(def.place)) def.place = keys.get(def.place);
		return { ...v, def };
	});
}

/** Colours new types take in turn. */
const TYPE_COLORS = ["#1e88e5", "#43a047", "#fb8c00", "#8e24aa", "#00897b", "#e53935", "#3949ab", "#6d4c41"];

/** A new type in a group, its key made from its name (unique among `types`). */
export function newType(name: string, group: string, types: EntityTypeDef[]): EntityTypeDef {
	return { key: uniqueKey(toKey(name) || "type", types.map((t) => t.key)), name, plural: pluralOf(name), icon: "file", color: TYPE_COLORS[types.length % TYPE_COLORS.length], group, fields: [], builtIn: false };
}

/**
 * The definition with a type's key changed: the type, relation fields that target it, roll-ups over its relations
 * ("in:<key>.<field>"), and types that list it in their parent fields' targets.
 */
export function renameTypeKey(def: AppDefinition, from: string, to: string): AppDefinition {
	if (from === to) return def;
	const via = (v: string) => (v.startsWith(`in:${from}.`) ? `in:${to}.${v.slice(from.length + 4)}` : v);
	return {
		...def,
		types: def.types.map((t) => ({
			...(t.key === from ? { ...t, key: to } : t),
			fields: t.fields.map((f) => ({
				...f,
				...(f.targets?.includes(from) ? { targets: f.targets.map((x) => (x === from ? to : x)) } : {}),
				...(f.rollup ? { rollup: { ...f.rollup, via: via(f.rollup.via) } } : {}),
			})),
		})),
		views: renameViews(def.views, new Map([[from, to]])),
	};
}

/** The app's views that show only a type: they go when the type does. */
export const viewsOnlyOf = (def: AppDefinition, key: string): AppView[] => readAppViews(def.views).filter((v) => v.def.types.length > 0 && v.def.types.every((t) => t === key));

/** The definition without a type: views that show only it go too, and others stop showing it (or being listed under it). */
export function deleteType(def: AppDefinition, key: string): AppDefinition {
	const gone = new Set(viewsOnlyOf(def, key).map((v) => v.id));
	return {
		...def,
		types: def.types.filter((t) => t.key !== key),
		views: readAppViews(def.views)
			.filter((v) => !gone.has(v.id))
			.map((v) => {
				if (!v.def.types.includes(key) && v.def.place !== key) return v;
				const out = { ...v, def: { ...v.def, types: v.def.types.filter((t) => t !== key) } };
				if (out.def.place === key) delete out.def.place;
				return out;
			}),
	};
}

/** Relation fields of other types that name a type as a target (not "any" or its group), as "Tasks › Assignee". */
export function linksTo(def: AppDefinition, key: string): string[] {
	return def.types.flatMap((t) => (t.key === key ? [] : t.fields.filter((f) => f.kind === "relation" && f.targets?.includes(key)).map((f) => `${plural(t)} › ${f.label || f.key}`)));
}

/** A list with the item at `from` moved to `to`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
	const out = [...list];
	const [item] = out.splice(from, 1);
	out.splice(Math.max(0, Math.min(to, out.length)), 0, item);
	return out;
}
