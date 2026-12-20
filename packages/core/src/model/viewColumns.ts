/**
 * Changing a view's columns: which are shown and in what order (Name always first), and what else could be.
 * Freezing follows: hiding the frozen column freezes up to the one before it.
 */
import { uniqueKey } from "./typeEditing";
import { toKey } from "./types";
import { availableColumns, fillWidths, NAME_COLUMN, resolveColumn, type ColumnDef, type ResolvedColumn, type ViewContext, type ViewDef } from "./views";

/** The view with a column moved to `index` among its columns (Name stays first). */
export function moveColumn(def: ViewDef, id: string, index: number): ViewDef {
	if (id === NAME_COLUMN.id) return def;
	const from = def.columns.findIndex((c) => c.id === id);
	if (from < 0) return def;
	const cols = [...def.columns];
	const [col] = cols.splice(from, 1);
	cols.splice(Math.max(1, Math.min(index, cols.length)), 0, col);
	return { ...def, columns: cols };
}

/** The view without a column (not Name), and without settings only it used. */
export function hideColumn(def: ViewDef, id: string): ViewDef {
	const at = def.columns.findIndex((c) => c.id === id);
	if (id === NAME_COLUMN.id || at < 0) return def;
	const out: ViewDef = { ...def, columns: def.columns.filter((c) => c.id !== id), wrap: def.wrap.filter((x) => x !== id), fill: def.fill.filter((x) => x !== id) };
	if (def.freeze === id) {
		const before = def.columns[at - 1]?.id;
		if (before && before !== NAME_COLUMN.id) out.freeze = before;
		else delete out.freeze;
	}
	return out;
}

/** The view with a column added at the end (or nothing new, if it's already there). */
export function showColumn(def: ViewDef, col: ColumnDef): ViewDef {
	return def.columns.some((c) => c.id === col.id) ? def : { ...def, columns: [...def.columns, col] };
}

/** Freeze the columns up to `id` (null: Name alone, as unset; false: none at all). */
export function freezeUpTo(def: ViewDef, id: string | null | false): ViewDef {
	const out = { ...def };
	if (id === false) out.freeze = false;
	else if (id && id !== NAME_COLUMN.id) out.freeze = id;
	else delete out.freeze;
	return out;
}

/** A list with `id` in it or not. */
export const toggleIn = (list: string[], id: string, on: boolean): string[] => (on ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id));

/** Columns the view could show but doesn't, under headings: the types' fields, the record's own properties, and links to here. */
export function hiddenColumns(def: ViewDef, ctx: Pick<ViewContext, "types" | "groups">): { group: string; cols: { def: ColumnDef; label: string }[] }[] {
	const a = availableColumns(def, ctx);
	const shown = new Set(def.columns.map((c) => c.id));
	const list = (cols: ColumnDef[]) =>
		cols
			.filter((c) => !shown.has(c.id) && c.id !== "aliases")
			.map((c) => ({ def: c, col: resolveColumn(c, def, ctx) }))
			.filter((x) => !x.col.invalid)
			.map((x) => ({ def: x.def, label: x.col.label }));
	return [
		{ group: "Fields", cols: list(a.fields) },
		{ group: "Record", cols: list(a.builtins) },
		{ group: "Links to here", cols: list(a.incoming) },
	].filter((g) => g.cols.length > 0);
}

/** An id for a view's own new column, made from its label and unique among the view's columns (and the types' fields). */
export function ownColumnId(label: string, def: ViewDef, ctx: Pick<ViewContext, "types" | "groups">): string {
	const taken = new Set([...def.columns.map((c) => c.id), ...availableColumns(def, ctx).fields.map((c) => c.id), "name", "status", "type", "tags", "created", "modified"]);
	return uniqueKey(toKey(label) || "column", taken);
}

/** The view with a column put in: in place of the one with its id, or added at the end. */
export function putColumn(def: ViewDef, col: ColumnDef): ViewDef {
	const at = def.columns.findIndex((c) => c.id === col.id);
	return { ...def, columns: at < 0 ? [...def.columns, col] : def.columns.map((c, i) => (i === at ? col : c)) };
}

/** "Fill the window": every column stretches, in proportion, to use spare width. */
export const FILL_ALL = "*";
export const fillsWindow = (def: Pick<ViewDef, "fill">): boolean => def.fill.includes(FILL_ALL);

/** How wide a column starts (px), by what it shows. */
export function defaultColumnWidth(col: Pick<ResolvedColumn, "id" | "kind" | "field"> & { def?: ColumnDef }): number {
	if (col.id === NAME_COLUMN.id) return 240;
	// A progress bar and its percentage.
	if (col.def?.kind === "rollup" && col.def.rollup.agg === "percent-done") return 150;
	switch (col.kind) {
		case "number":
			return 110;
		case "date":
			return 130;
		case "bool":
			return 90;
		case "choice":
			return 140;
		case "multi":
		case "links":
			return 200;
		default:
			return col.field?.kind === "textarea" ? 260 : 200;
	}
}

/**
 * Each shown column's width: the view's, else its default. Columns that fill spare width (the view's `fill` list,
 * or all of them with "Fill the window") stretch, in proportion, to use what `available` leaves (less `extra` for
 * fixed parts); the rest keep their widths.
 */
export function columnWidths(def: ViewDef, cols: (Pick<ResolvedColumn, "id" | "kind" | "field"> & { def?: ColumnDef })[], available: number, extra = 0): Record<string, number> {
	const base = cols.map((c) => ({ id: c.id, w: def.widths[c.id] ?? defaultColumnWidth(c) }));
	const fill = fillsWindow(def) ? base.map((c) => c.id) : def.fill.filter((id) => base.some((c) => c.id === id));
	if (!fill.length) return Object.fromEntries(base.map((c) => [c.id, c.w]));
	return fillWidths(base, fill, available, extra);
}
