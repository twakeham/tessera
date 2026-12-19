/**
 * The filter builder's logic: what a view's filter can test, conditions made from a cell ("Only show this value",
 * "Hide this value"), adding a condition to a filter, and counting them.
 */
import { asArray } from "./links";
import { availableColumns, isGroup, NAME_COLUMN, OPERATORS, resolveColumn, type Cell, type Condition, type FilterGroup, type LinkValue, type ResolvedColumn, type ViewContext, type ViewDef } from "./views";

/** A column a filter can test, and the heading it's listed under. */
export interface FilterColumn {
	col: ResolvedColumn;
	group: string;
}

/** What a view's filter can test: the types' fields, the record's own properties, links to here, and the view's own calculated columns. */
export function viewFilterColumns(def: ViewDef, ctx: Pick<ViewContext, "types" | "groups">): FilterColumn[] {
	const a = availableColumns(def, ctx);
	const own = def.columns.filter((c) => c.kind === "formula" || c.kind === "rollup");
	const seen = new Set<string>();
	const out: FilterColumn[] = [];
	const add = (cols: typeof a.fields, group: string) => {
		for (const c of cols) {
			if (seen.has(c.id)) continue;
			const col = resolveColumn(c, def, ctx);
			if (col.invalid) continue;
			seen.add(c.id);
			out.push({ col, group });
		}
	};
	add(a.fields, "Fields");
	add([NAME_COLUMN, ...a.builtins.filter((c) => c.id !== "aliases")], "Record");
	add(a.incoming, "Links to here");
	add(own, "This view's columns");
	return out;
}

/** How many conditions a filter has (in groups too). */
export const conditionCount = (g: FilterGroup): number => g.items.reduce((n, i) => n + (isGroup(i) ? conditionCount(i) : 1), 0);

/** A condition on a column with its first test and no value yet ("Filter by this…"). */
export function blankCondition(col: ResolvedColumn): Condition {
	return { field: col.id, op: OPERATORS[col.kind][0].op };
}

const isoDay = (d: number) => new Date(d * 86_400_000).toISOString().slice(0, 10);

/**
 * A condition keeping (or, with `hide`, leaving out) the rows with a cell's value: its choice, tags, links, number,
 * date, text or tick; for an empty cell, "is empty" / "is not empty". Null for columns that can't be tested.
 */
export function cellFilter(col: ResolvedColumn, cell: Cell | undefined, hide: boolean): Condition | FilterGroup | null {
	if (col.invalid) return null;
	const v = cell?.value;
	const empty = v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
	const id = col.id;
	if (col.kind === "bool") return { field: id, op: (v === true) !== hide ? "checked" : "unchecked" };
	if (empty) return { field: id, op: hide ? "not-empty" : "empty" };
	switch (col.kind) {
		case "choice":
			return { field: id, op: hide ? "none-of" : "any-of", value: [String(v)] };
		case "multi":
			return { field: id, op: hide ? "has-none" : "has-any", value: asArray(v).map(String) };
		case "links": {
			const ids = (v as LinkValue[]).map((l) => l.path ?? l.linktext).filter(Boolean);
			return { field: id, op: hide ? "links-none" : "links-any", value: ids };
		}
		case "number":
			if (typeof v !== "number") return null;
			// "≠" leaves out empty values: keep them.
			return hide ? { mode: "any", items: [{ field: id, op: "!=", value: v }, { field: id, op: "empty" }] } : { field: id, op: "=", value: v };
		case "date": {
			if (typeof v !== "number") return null;
			const day = isoDay(v);
			// Dates have no "is not": before it, after it, or none.
			return hide
				? { mode: "any", items: [{ field: id, op: "before", value: day }, { field: id, op: "after", value: day }, { field: id, op: "empty" }] }
				: { field: id, op: "is", value: day };
		}
		default:
			return { field: id, op: hide ? "is-not" : "is", value: cell?.text ?? String(v) };
	}
}

/** A filter with one more condition (or group) that must also hold. */
export function addToFilter(g: FilterGroup, item: Condition | FilterGroup): FilterGroup {
	if (g.mode === "all") return { ...g, items: [...g.items, item] };
	if (!g.items.length) return { mode: "all", items: [item] };
	return { mode: "all", items: [g, item] };
}

/** How deep a filter's groups go (0: no groups). */
export const filterDepth = (g: FilterGroup): number => Math.max(0, ...g.items.map((i) => (isGroup(i) ? 1 + filterDepth(i) : 0)));

