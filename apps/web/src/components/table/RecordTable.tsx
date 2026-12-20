import { Link } from "@tanstack/react-router";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { cellFilter } from "@tessera/core/viewFilters";
import { columnWidths, defaultColumnWidth, fillsWindow, freezeUpTo, hideColumn, moveColumn, toggleIn } from "@tessera/core/viewColumns";
import { summarize, summaryOptions } from "@tessera/core/summary";
import { cellOf, cycleSort, formatKind, frozenCount, NAME_COLUMN, WRAP_LINES_DEFAULT, type Condition, type HighlightRule, type FilterGroup, type ResolvedColumn, type ResultGroup, type ResultRow, type ViewDef, type ViewResult } from "@tessera/core/views";
import type { FieldProblem } from "@tessera/core/form";
import type { EntityTypeDef } from "@tessera/core/types";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import { changeOf, useRecordActions, type AppData, type NewValues } from "../../lib/records";
import { Icon } from "../Icon";
import { Menu } from "../Menu";
import { usePopupMenu, type PopupItem } from "../PopupMenu";
import { FormatDialog } from "../views/FormatDialog";
import { CellEditor } from "./CellEditor";
import { cellLook } from "../../lib/highlight";
import { CellView, editTarget } from "./CellView";

const COLUMN_DRAG = "application/x-tessera-table-column";

/** The ⋯ column's width (px). */
const ACTIONS_W = 36;
/** The checkbox column's width. */
const SELECT_W = 32;
/** Past this many rows (and group headings), a table draws only those in sight (and a margin around them). */
const VIRTUAL_FROM = 300;
/** A row's height before it's measured (px). */
const ROW_ESTIMATE = 37;
/** What lets a drawn row be measured, when only some are drawn. */
type RowMeasure = { "data-index": number; ref: (el: Element | null) => void };
/** Sets a checkbox's "some, not all" state (only settable from script). */
const mixed = (on: boolean) => (el: HTMLInputElement | null) => {
	if (el) el.indeterminate = on;
};

/**
 * A header's right edge: drag (or ←/→) to resize, double-click to fit the content. `onResize` follows the drag
 * with how far it's moved (null: cancelled with Escape); `onDone` gives the distance to keep.
 */
function ResizeHandle({ label, onResize, onDone, onFit }: { label: string; onResize: (delta: number | null) => void; onDone: (delta: number) => void; onFit: () => void }) {
	const drag = useRef<{ x: number; delta: number } | null>(null);
	return (
		<span
			role="separator"
			aria-orientation="vertical"
			aria-label={`Resize ${label}`}
			tabIndex={0}
			className="ts-th-resize"
			title="Drag to resize, double-click to fit the content"
			onPointerDown={(e) => {
				e.preventDefault();
				e.stopPropagation();
				e.currentTarget.setPointerCapture(e.pointerId);
				drag.current = { x: e.clientX, delta: 0 };
			}}
			onPointerMove={(e) => {
				const d = drag.current;
				if (!d) return;
				d.delta = Math.round(e.clientX - d.x);
				onResize(d.delta);
			}}
			onPointerUp={() => {
				const d = drag.current;
				drag.current = null;
				if (d && d.delta) onDone(d.delta);
				else onResize(null);
			}}
			onDoubleClick={onFit}
			onClick={(e) => e.stopPropagation()}
			onKeyDown={(e) => {
				if (e.key === "Escape" && drag.current) {
					drag.current = null;
					onResize(null);
				} else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
					e.preventDefault();
					onDone(e.key === "ArrowLeft" ? -10 : 10);
				}
			}}
		/>
	);
}

/** What reads as a row in a table's body: a group's heading, a record, or the heading of those outside the filter. */
type Entry = { kind: "head"; g: ResultGroup } | { kind: "row"; r: ResultRow; outside?: boolean } | { kind: "outside" };
const keyOf = (e: Entry) => (e.kind === "row" ? e.r.row.path : e.kind === "head" ? `g:${e.g.key}` : "outside");

/**
 * A view's records as a table: its columns, sorting and grouping, edited in place. `result` is the view run (filtered
 * and searched); `outside`: records made or changed here that its filter now leaves out, shown at the end until the
 * page is left. Clicking a header sorts (Shift adds a level) through `onDef`; its menu and a cell's (right-click) add
 * conditions through `onFilter`. `newType`: the type the last row adds records of by name, with `prefill`'s values.
 * Cells are edited in place only with `gridEdit`; otherwise they're read-only and a record's name opens it (`onOpen`).
 * Rows are ticked in the first column (`selected`, `onSelect`): one at a time, a range with Shift, a group from its
 * heading, or everything shown from the header.
 */
const NO_ROWS: ReadonlySet<string> = new Set();

export function RecordTable({
	def,
	result,
	outside = [],
	data,
	onDef,
	onFilter,
	onFilterBy,
	onEditColumn,
	onFormat,
	highlight,
	onTouched,
	newType,
	prefill,
	gridEdit = true,
	onOpen,
	selected = NO_ROWS,
	onSelect,
}: {
	def: ViewDef;
	result: ViewResult;
	outside?: ResultRow[];
	data: AppData;
	onDef: (def: ViewDef) => void;
	/** a condition to add ("Only show this value", "Hide this value") */
	onFilter?: (item: Condition | FilterGroup) => void;
	/** "Filter by this…": a condition on the column, to finish in the filter */
	onFilterBy?: (col: ResolvedColumn) => void;
	/** change one of the view's own (formula or roll-up) columns */
	onEditColumn?: (id: string) => void;
	/** "Format cells when…": start a formatting rule on the column */
	onFormat?: (col: ResolvedColumn) => void;
	/** the formatting rules the view was run with (a rule being edited shows before it's saved); else the view's */
	highlight?: HighlightRule[];
	/** a record was made or changed here */
	onTouched?: (id: string) => void;
	newType?: EntityTypeDef;
	prefill?: NewValues;
	/** cells edit when clicked (else they're read-only) */
	gridEdit?: boolean;
	/** open a record (its name, clicked, when cells don't edit) */
	onOpen?: (id: string) => void;
	/** the rows ticked */
	selected?: ReadonlySet<string>;
	onSelect?: (next: Set<string>) => void;
}) {
	const [editing, setEditing] = useState<{ row: string; col: string } | null>(null);
	const rules = highlight ?? def.highlight;
	useEffect(() => {
		if (!gridEdit) setEditing(null);
	}, [gridEdit]);
	const [adding, setAdding] = useState(false);
	const actions = useRecordActions(data.app.id);
	const popup = usePopupMenu();
	const sort = def.sort;

	// Grouped: each group's heading, then (unless it's collapsed) its sub-groups or rows.
	const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
	const toggleGroup = (key: string) =>
		setCollapsed((c) => {
			const next = new Set(c);
			if (!next.delete(key)) next.add(key);
			return next;
		});
	const items = useMemo(() => {
		type Item = { kind: "head"; g: ResultGroup } | { kind: "row"; r: ResultRow };
		if (!result.groups) return result.rows.map((r): Item => ({ kind: "row", r }));
		const out: Item[] = [];
		const walk = (gs: ResultGroup[]) => {
			for (const g of gs) {
				out.push({ kind: "head", g });
				if (collapsed.has(g.key)) continue;
				if (g.children) walk(g.children);
				else for (const r of g.rows) out.push({ kind: "row", r });
			}
		};
		walk(result.groups);
		return out;
	}, [result, collapsed]);
	const problems = useMemo(() => {
		const out = new Map<string, Map<string, FieldProblem[]>>();
		for (const { row } of [...result.rows, ...outside]) {
			const byKey = new Map<string, FieldProblem[]>();
			for (const p of data.problems(row)) byKey.set(p.key, [...(byKey.get(p.key) ?? []), p]);
			out.set(row.path, byKey);
		}
		return out;
	}, [result, outside, data]);

	const write = (id: string, key: string, value: unknown) => {
		onTouched?.(id);
		actions.update(id, changeOf(key, value));
	};
	const sortOf = (id: string) => sort.find((s) => s.by === id)?.dir;
	const setSort = (id: string, dir: "asc" | "desc") => onDef({ ...def, sort: [{ by: id, dir }, ...sort.filter((s) => s.by !== id)] });

	// Widths: every column has one (the view's, else its default), and the table is exactly as wide as its columns.
	// With "Fill the window", the columns stretch to use spare width.
	const wrapRef = useRef<HTMLDivElement>(null);
	const [available, setAvailable] = useState(0);
	useLayoutEffect(() => {
		const host = wrapRef.current?.parentElement;
		if (!host) return;
		const measure = () => {
			const cs = getComputedStyle(host);
			setAvailable(Math.floor(host.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2));
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(host);
		return () => ro.disconnect();
	}, []);
	const baseOf = (col: ResolvedColumn) => def.widths[col.id] ?? defaultColumnWidth(col);
	const [resizing, setResizing] = useState<{ id: string; w: number } | null>(null);
	const widths = useMemo(() => {
		const d = resizing ? { ...def, widths: { ...def.widths, [resizing.id]: resizing.w } } : def;
		return columnWidths(d, result.columns, available, ACTIONS_W + SELECT_W);
	}, [def, result.columns, available, resizing]);
	const tableWidth = result.columns.reduce((n, c) => n + (widths[c.id] ?? 0), 0) + ACTIONS_W + SELECT_W;
	const setWidth = (id: string, w: number) => onDef({ ...def, widths: { ...def.widths, [id]: Math.max(60, Math.round(w)) } });
	const cellWidth = (id: string) => ({ "--ts-w": `${widths[id]}px` }) as CSSProperties;
	/** One column just wide enough for its widest value (and its heading), up to 600px. */
	const fitColumn = (col: ResolvedColumn) => {
		const wrap = wrapRef.current;
		if (!wrap) return;
		const sel = CSS.escape(col.id);
		let content = 0;
		// The content's own width (its box always fills the cell), clipped or not.
		const range = document.createRange();
		wrap.querySelectorAll<HTMLElement>(`td[data-col="${sel}"] .ts-cell-body`).forEach((el) => {
			range.selectNodeContents(el);
			content = Math.max(content, range.getBoundingClientRect().width);
		});
		if (col.id === NAME_COLUMN.id) content += 28;
		const label = wrap.querySelector<HTMLElement>(`th[data-col="${sel}"] .ts-th-btn span`);
		if (label) range.selectNodeContents(label);
		const head = label ? range.getBoundingClientRect().width : 0;
		setWidth(col.id, Math.min(600, Math.ceil(Math.max(content + 26, head + 60))));
	};
	// Frozen columns (Name always) stay put when scrolling sideways: each sticks where the ones before it end.
	const frozen = frozenCount(def, result.columns);
	const headRow = useRef<HTMLTableRowElement>(null);
	const [lefts, setLefts] = useState<number[]>([SELECT_W]);
	useLayoutEffect(() => {
		const cells = [...(headRow.current?.children ?? [])] as HTMLElement[];
		// After the checkbox column (the head row's first cell), which always stays put.
		const next = [SELECT_W];
		for (let i = 1; i < frozen; i++) next.push(next[i - 1] + (cells[i]?.getBoundingClientRect().width ?? 0));
		setLefts((old) => (old.length === next.length && old.every((x, i) => x === next[i]) ? old : next));
	});
	const frozenAt = (i: number): { className: string; style?: CSSProperties } =>
		i < frozen ? { className: `is-frozen${i === frozen - 1 ? " is-frozen-last" : ""}`, style: { left: lefts[i] ?? 0 } } : { className: "" };
	const wrapLines = def.wrapLines ?? WRAP_LINES_DEFAULT;

	const [formatting, setFormatting] = useState<ResolvedColumn | null>(null);
	/** A value of the column, unformatted, to preview formats with. */
	const sampleOf = (col: ResolvedColumn) => {
		for (const r of result.rows) {
			const c = cellOf(r.row, col, data.ctx);
			if (c.value !== null && c.value !== undefined && c.value !== "") return c;
		}
		return undefined;
	};
	const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
	const moveBy = (id: string, by: number) => onDef(moveColumn(def, id, def.columns.findIndex((c) => c.id === id) + by));
	const dropColumn = (target: string, after: boolean, dragged: string) => {
		const from = def.columns.findIndex((c) => c.id === dragged);
		let to = def.columns.findIndex((c) => c.id === target) + (after ? 1 : 0);
		if (from < 0 || to < 0 || dragged === target) return;
		if (from < to) to--;
		onDef(moveColumn(def, dragged, to));
	};

	// Summaries: one aggregation per column, over all the rows (the footer) and each group's (its heading).
	const summaryOf = (rows: ResultRow[], col: ResolvedColumn): string => {
		const agg = def.summary[col.id];
		const s = agg ? summarize(rows, col, agg, data.ctx, def.formats[col.id]) : null;
		return s ? [s.label, s.text].filter(Boolean).join(" ") : "";
	};
	const summaryMenu = (col: ResolvedColumn, at: { x: number; y: number }) => {
		const current = def.summary[col.id];
		const set = (agg: string | null) => {
			const summary = { ...def.summary };
			if (agg) summary[col.id] = agg;
			else delete summary[col.id];
			onDef({ ...def, summary });
		};
		const items: PopupItem[] = summaryOptions(col, col.options ?? []).map((o) => ({ label: o.label, icon: o.key === current ? "check" : undefined, onSelect: () => set(o.key) }));
		if (current) items.push("separator", { label: "No summary", icon: "x", onSelect: () => set(null) });
		popup.open(at, items, `${col.label} summary`);
	};
	const summed = result.columns.some((c) => def.summary[c.id]);
	const headSummaries = summed && def.groupSummaries !== false;

	const columnMenu = (col: ResolvedColumn, at: { x: number; y: number }) => {
		const i = result.columns.findIndex((c) => c.id === col.id);
		const name = col.id === NAME_COLUMN.id;
		const wrapped = def.wrap.includes(col.id);
		const frozenHere = i === frozen - 1 && i > 0;
		const items: PopupItem[] = [
			{ label: "Sort ascending", icon: "arrow-up", onSelect: () => setSort(col.id, "asc") },
			{ label: "Sort descending", icon: "arrow-down", onSelect: () => setSort(col.id, "desc") },
		];
		if (onFilterBy && !col.invalid) items.push("separator", { label: "Filter by this…", icon: "filter", onSelect: () => onFilterBy(col) });
		if (!name && !col.invalid && def.group.length < 3 && !def.group.some((g) => g.by === col.id)) items.push({ label: "Group by this", icon: "layers", onSelect: () => onDef({ ...def, group: [...def.group, { by: col.id }] }) });
		items.push({ label: "Summary…", icon: "sigma", onSelect: () => summaryMenu(col, at) });
		items.push("separator");
		if (formatKind(col)) items.push({ label: "Format…", icon: "hash", onSelect: () => setFormatting(col) });
		if (onFormat && !col.invalid) items.push({ label: "Format cells when…", icon: "paintbrush", onSelect: () => onFormat(col) });
		items.push({ label: wrapped ? "Don't wrap text" : "Wrap text", icon: wrapped ? "arrow-right-to-line" : "wrap-text", onSelect: () => onDef({ ...def, wrap: toggleIn(def.wrap, col.id, !wrapped) }) });
		// Name is frozen unless unfrozen here (which unfreezes every column); others freeze everything up to them.
		if (name) items.push(frozen > 0 ? { label: frozen > 1 ? "Unfreeze all" : "Unfreeze", icon: "lock-open", onSelect: () => onDef(freezeUpTo(def, false)) } : { label: "Freeze", icon: "lock", onSelect: () => onDef(freezeUpTo(def, null)) });
		else items.push(frozenHere ? { label: "Unfreeze", icon: "lock-open", onSelect: () => onDef(freezeUpTo(def, result.columns[i - 1]?.id ?? null)) } : { label: "Freeze up to here", icon: "lock", onSelect: () => onDef(freezeUpTo(def, col.id)) });
		items.push({ label: "Size to fit", icon: "move-horizontal", onSelect: () => fitColumn(col) });
		if (!fillsWindow(def)) {
			const fills = def.fill.includes(col.id);
			items.push({ label: fills ? "Stop filling spare width" : "Fill spare width", icon: fills ? "minimize-2" : "maximize-2", onSelect: () => onDef({ ...def, fill: toggleIn(def.fill, col.id, !fills) }) });
		}
		if (!name) {
			const at = def.columns.findIndex((c) => c.id === col.id);
			const own = col.def.kind === "formula" || col.def.kind === "rollup";
			if (own && onEditColumn) items.push("separator", { label: "Edit column…", icon: "pencil", onSelect: () => onEditColumn(col.id) });
			items.push(
				"separator",
				{ label: "Move left", icon: "arrow-left", disabled: at <= 1, onSelect: () => moveBy(col.id, -1) },
				{ label: "Move right", icon: "arrow-right", disabled: at >= def.columns.length - 1, onSelect: () => moveBy(col.id, 1) },
				{ label: col.def.kind === "formula" || col.def.kind === "rollup" ? "Remove column" : "Hide column", icon: "eye-off", onSelect: () => onDef(hideColumn(def, col.id)) },
			);
		}
		popup.open(at, items, `${col.label} column`);
	};
	const cellMenu = (e: MouseEvent, col: ResolvedColumn, r: ResultRow) => {
		if (!onFilter) return;
		const show = cellFilter(col, r.cells[col.id], false);
		const hide = cellFilter(col, r.cells[col.id], true);
		if (!show || !hide) return;
		e.preventDefault();
		popup.open(
			{ x: e.clientX, y: e.clientY },
			[
				{ label: "Only show this value", icon: "filter", onSelect: () => onFilter(show) },
				{ label: "Hide this value", icon: "eye-off", onSelect: () => onFilter(hide) },
			],
			`${col.label}: ${r.cells[col.id]?.text || "empty"}`,
		);
	};

	// Every line of the body in order: group headings and rows, then those outside the filter under their heading.
	const entries = useMemo((): Entry[] => (outside.length ? [...items, { kind: "outside" }, ...outside.map((r) => ({ kind: "row" as const, r, outside: true }))] : items), [items, outside]);
	// A big table draws only what's in sight, measuring rows as they're drawn; the body starts under the header.
	const big = entries.length > VIRTUAL_FROM;
	const bodyRef = useRef<HTMLTableSectionElement>(null);
	const [scrollMargin, setScrollMargin] = useState(0);
	useLayoutEffect(() => {
		const m = bodyRef.current?.offsetTop ?? 0;
		if (m !== scrollMargin) setScrollMargin(m);
	});
	const editIndex = useMemo(() => (editing ? entries.findIndex((e) => e.kind === "row" && e.r.row.path === editing.row) : -1), [entries, editing]);
	const virtual = useVirtualizer({
		count: big ? entries.length : 0,
		getScrollElement: () => wrapRef.current,
		estimateSize: () => ROW_ESTIMATE,
		overscan: 10,
		scrollMargin,
		getItemKey: (i) => keyOf(entries[i]),
		rangeExtractor: (range) => {
			const out = defaultRangeExtractor(range);
			return editIndex >= 0 && !out.includes(editIndex) ? [...out, editIndex].sort((a, b) => a - b) : out;
		},
	});

	// Ticking rows: the rows in the order shown, to tick a range from the last one clicked (Shift).
	const shownOrder = useMemo(() => [...items.flatMap((it) => (it.kind === "row" ? [it.r.row.path] : [])), ...outside.map((r) => r.row.path)], [items, outside]);
	const allShown = useMemo(() => [...result.rows, ...outside].map((r) => r.row.path), [result, outside]);
	const anchor = useRef<string | null>(null);
	const tickAll = (ids: string[], on: boolean) => {
		const next = new Set(selected);
		for (const id of ids) {
			if (on) next.add(id);
			else next.delete(id);
		}
		onSelect?.(next);
	};
	const tickRow = (id: string, on: boolean, range: boolean) => {
		const a = range && anchor.current ? shownOrder.indexOf(anchor.current) : -1;
		const b = shownOrder.indexOf(id);
		anchor.current = id;
		if (a < 0 || b < 0) return tickAll([id], on);
		tickAll(shownOrder.slice(Math.min(a, b), Math.max(a, b) + 1), on);
	};
	const ticked = (ids: string[]) => {
		const n = ids.filter((id) => selected.has(id)).length;
		return { all: ids.length > 0 && n === ids.length, some: n > 0 && n < ids.length };
	};
	const groupBox = (g: ResultGroup) => {
		const ids = g.rows.map((r) => r.row.path);
		const t = ticked(ids);
		return (
			<td className="ts-select-cell">
				<input type="checkbox" className="ts-check" aria-label={`Select ${g.label || "(none)"}`} checked={t.all} ref={mixed(t.some)} onChange={(e) => tickAll(ids, e.target.checked)} />
			</td>
		);
	};

	// Under groups, a row's first column steps in one level past its deepest heading, as the headings do.
	const rowIndent: CSSProperties | undefined = result.groups && def.group.length ? { paddingLeft: `calc(var(--size-4-2) + ${def.group.length * 16}px)` } : undefined;

	const renderRow = (r: ResultRow, isOutside = false, measure?: RowMeasure) => {
		const { row, cells } = r;
		const on = selected.has(row.path);
		return (
			<tr key={row.path} data-id={row.path} className={[isOutside ? "is-outside" : "", on ? "is-selected" : ""].filter(Boolean).join(" ") || undefined} {...measure}>
				<td className="ts-select-cell">
					<input
						type="checkbox"
						className="ts-check"
						aria-label={`Select ${row.name}`}
						checked={on}
						onChange={() => undefined}
						onClick={(e) => tickRow(row.path, e.currentTarget.checked, e.shiftKey)}
					/>
				</td>
				{result.columns.map((col, ci) => {
					const field = editTarget(col, row);
					const target = gridEdit ? field : null;
					const isEditing = editing?.row === row.path && editing.col === col.id;
					const issues = field ? (problems.get(row.path)?.get(field.key) ?? []) : [];
					const nameLink = col.id === "name" && !gridEdit;
					const toggle = target?.field?.kind === "boolean" ? (on: boolean) => write(row.path, target.key, on) : undefined;
					const editable = !!target && !toggle;
					const open = () => editable && setEditing({ row: row.path, col: col.id });
					const fz = frozenAt(ci);
					const wrapped = def.wrap.includes(col.id);
					const look = isEditing ? null : cellLook(def, rules, r, col.id);
					return (
						<td
							key={col.id}
							data-col={col.id}
							style={{ ...cellWidth(col.id), ...fz.style, ...(ci === 0 && !isOutside && !isEditing ? rowIndent : undefined), ...look?.style }}
							className={[fz.className, col.id === "name" ? "is-name" : "", col.kind === "number" ? "is-number" : "", editable ? "is-editable" : "", isEditing ? "is-editing" : "", issues.some((p) => p.severity === "error") ? "has-error" : issues.length ? "has-warning" : ""].filter(Boolean).join(" ")}
							tabIndex={editable && !isEditing ? 0 : undefined}
							aria-label={editable && !isEditing ? `${col.label}: ${cells[col.id]?.text || "empty"}` : undefined}
							onClick={isEditing ? undefined : open}
							onContextMenu={isEditing ? undefined : (e) => cellMenu(e, col, r)}
							onKeyDown={(e: KeyboardEvent) => {
								if (!isEditing && (e.key === "Enter" || e.key === "F2")) {
									e.preventDefault();
									open();
								}
							}}
						>
							{isEditing && target ? (
								<CellEditor target={target} row={row} data={data} label={col.label} onWrite={(key, v) => write(row.path, key, v)} onClose={() => setEditing(null)} />
							) : (
								<div className={`ts-cell-body${wrapped ? " is-wrap" : ""}${look?.barOnly ? " is-bar-only" : ""}${look?.icon ? " has-icon" : ""}`} style={wrapped && wrapLines ? ({ "--ts-wrap-lines": wrapLines } as CSSProperties) : undefined}>
									{look?.bar && <span className="ts-cell-bar" style={look.bar} aria-hidden />}
									{look?.icon && <Icon name={look.icon.name} size={14} color={look.icon.color} className="ts-cell-icon" />}
									{nameLink ? (
										<Link
											to="/a/$app/r/$id"
											params={{ app: data.app.id, id: row.path }}
											className="ts-name-link"
											onClick={(e) => {
												// A plain click opens the record here; Ctrl, Shift or the middle button follow the link.
												if (!onOpen || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
												e.preventDefault();
												onOpen(row.path);
											}}
										>
											<CellView col={col} cell={cells[col.id]} row={row} ctx={data.ctx} />
										</Link>
									) : (
										<CellView col={col} cell={cells[col.id]} row={row} ctx={data.ctx} onToggle={toggle} onOpen={onOpen} openWithModifier={gridEdit} />
									)}
								</div>
							)}
							{col.id === "name" && gridEdit && !isEditing && (
								<Link to="/a/$app/r/$id" params={{ app: data.app.id, id: row.path }} className="ts-open" aria-label={`Open ${row.name}`} title="Open" onClick={(e) => e.stopPropagation()}>
									<Icon name="arrow-up-right" size={14} />
								</Link>
							)}
							{!isEditing &&
								issues.map((p, i) => (
									<div key={i} className={`ts-cell-problem is-${p.severity}`}>
										{p.message}
									</div>
								))}
						</td>
					);
				})}
				<td className="ts-td-actions">
					<Menu label={`Actions for ${row.name}`} className="ts-icon-btn" align="end" button={<Icon name="ellipsis" />}>
						{(close) => (
							<button
								type="button"
								className="ts-menu-item is-danger"
								role="menuitem"
								onClick={() => {
									close();
									actions.remove({ id: row.path, name: row.name });
								}}
							>
								<Icon name="trash-2" />
								<span>Delete</span>
							</button>
						)}
					</Menu>
				</td>
			</tr>
		);
	};

	const width = result.columns.length + 2;
	const head = ticked(allShown);

	const renderHead = (g: ResultGroup, measure?: RowMeasure) => {
		const open = !collapsed.has(g.key);
		const heading = (
			<button type="button" className="ts-group-toggle" aria-expanded={open} onClick={() => toggleGroup(g.key)}>
				<Icon name={open ? "chevron-down" : "chevron-right"} size={13} />
				{def.groupFieldNames !== false && <span className="ts-faint">{result.known.get(g.by)?.label ?? g.by}: </span>}
				<span>{g.label || "(none)"}</span>
				<span className="ts-group-count">{g.rows.length}</span>
			</button>
		);
		const indent = { paddingLeft: `calc(var(--size-4-2) + ${g.level * 16}px)` };
		return (
			<tr key={`g:${g.key}`} className="ts-group-row" data-level={g.level} {...measure}>
				{groupBox(g)}
				{headSummaries ? (
					<>
						<th scope="rowgroup" className={frozenAt(0).className} style={{ ...frozenAt(0).style, ...indent }}>
							{heading}
						</th>
						{result.columns.slice(1).map((col, ci) => {
							const fz = frozenAt(ci + 1);
							return (
								<td key={col.id} data-col={col.id} className={`ts-group-sum ${fz.className}${col.kind === "number" ? " is-number" : ""}`} style={fz.style}>
									{summaryOf(g.rows, col)}
								</td>
							);
						})}
						<td />
					</>
				) : (
					<th scope="rowgroup" colSpan={width - 1} style={indent}>
						{/* The heading spans the row: its title sticks where it starts (with Name frozen), as a frozen cell would. */}
						{frozen > 0 ? (
							<span className="ts-group-stick" style={{ left: `calc(${SELECT_W}px + var(--size-4-2) + ${g.level * 16}px)` }}>
								{heading}
							</span>
						) : (
							heading
						)}
					</th>
				)}
			</tr>
		);
	};
	const renderEntry = (e: Entry, measure?: RowMeasure) =>
		e.kind === "row" ? (
			renderRow(e.r, e.outside, measure)
		) : e.kind === "head" ? (
			renderHead(e.g, measure)
		) : (
			<tr key="outside" className="ts-group-row is-outside" {...measure}>
				<td className="ts-select-cell" />
				<th scope="rowgroup" colSpan={width - 1}>
					<Icon name="filter-x" size={13} /> Outside this view's filter
					<span className="ts-group-count">shown until you leave the page</span>
				</th>
			</tr>
		);
	/** Room for the rows not drawn (index: where it is, for its key). */
	const spacer = (m: RowMeasure, height: number) => (
		<tr key={`gap:${m["data-index"]}`} className="ts-spacer" aria-hidden>
			<td colSpan={width} style={{ height }} />
		</tr>
	);

	// What's drawn: every row, or in a big table those in sight (and the one being edited, so its editor stays),
	// with spacers standing in for the rest. A negative index is a spacer that tall.
	const vitems = big ? virtual.getVirtualItems() : null;
	const drawn: { index: number; measure: RowMeasure }[] = [];
	if (!vitems) entries.forEach((_, index) => drawn.push({ index, measure: { "data-index": index, ref: () => {} } }));
	else {
		let end = scrollMargin;
		for (const v of vitems) {
			if (v.start > end) drawn.push({ index: -(v.start - end), measure: { "data-index": v.index, ref: () => {} } });
			drawn.push({ index: v.index, measure: { "data-index": v.index, ref: virtual.measureElement } });
			end = v.end;
		}
		const rest = virtual.getTotalSize() + scrollMargin - end;
		if (rest > 0) drawn.push({ index: -rest, measure: { "data-index": entries.length, ref: () => {} } });
	}
	return (
		<div className="ts-table-wrap" ref={wrapRef}>
			<table className={`ts-table${def.density ? ` is-${def.density}` : ""}`} style={{ width: tableWidth }}>
				<colgroup>
					<col style={{ width: SELECT_W }} />
					{result.columns.map((col) => (
						<col key={col.id} style={{ width: widths[col.id] }} />
					))}
					<col style={{ width: ACTIONS_W }} />
				</colgroup>
				<thead>
					<tr ref={headRow}>
						<th className="ts-select-cell" scope="col">
							<input
								type="checkbox"
								className="ts-check"
								aria-label="Select all rows"
								checked={head.all}
								ref={mixed(head.some)}
								disabled={allShown.length === 0}
								onChange={(e) => tickAll(allShown, e.target.checked)}
							/>
						</th>
						{result.columns.map((col, ci) => {
							const dir = sortOf(col.id);
							const fz = frozenAt(ci);
							const name = col.id === NAME_COLUMN.id;
							return (
								<th
									key={col.id}
									scope="col"
									data-col={col.id}
									aria-label={col.label}
									aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
									style={{ ...cellWidth(col.id), ...fz.style }}
									className={[fz.className, col.kind === "number" ? "is-number" : "", dropAt?.id === col.id ? (dropAt.after ? "is-drop-after" : "is-drop-before") : ""].filter(Boolean).join(" ") || undefined}
									onContextMenu={(e) => {
										e.preventDefault();
										columnMenu(col, { x: e.clientX, y: e.clientY });
									}}
									onDragOver={(e) => {
										if (!e.dataTransfer.types.includes(COLUMN_DRAG)) return;
										e.preventDefault();
										const r = e.currentTarget.getBoundingClientRect();
										const after = name || e.clientX > r.left + r.width / 2;
										if (dropAt?.id !== col.id || dropAt.after !== after) setDropAt({ id: col.id, after });
									}}
									onDragLeave={() => setDropAt(null)}
									onDrop={(e) => {
										e.preventDefault();
										const dragged = e.dataTransfer.getData(COLUMN_DRAG);
										const after = name || (dropAt?.after ?? false);
										setDropAt(null);
										if (dragged) dropColumn(col.id, after, dragged);
									}}
								>
									<div className="ts-th">
										<button
											type="button"
											className="ts-th-btn"
											title={col.hint ?? (name ? "Sort (Shift: add a level)" : "Sort (Shift: add a level). Drag to move.")}
											draggable={!name}
											onDragStart={(e) => {
												e.dataTransfer.setData(COLUMN_DRAG, col.id);
												e.dataTransfer.effectAllowed = "move";
											}}
											onDragEnd={() => setDropAt(null)}
											onClick={(e) => onDef({ ...def, sort: cycleSort(sort, col.id, e.shiftKey) })}
										>
											<span>{col.label}</span>
											{dir && <Icon name={dir === "asc" ? "arrow-up" : "arrow-down"} size={12} />}
										</button>
										<button
											type="button"
											className="ts-th-menu"
											aria-label={`${col.label} column menu`}
											aria-haspopup="menu"
											onClick={(e) => {
												const b = e.currentTarget.getBoundingClientRect();
												columnMenu(col, { x: b.left, y: b.bottom + 2 });
											}}
										>
											<Icon name="chevron-down" size={12} />
										</button>
									</div>
									<ResizeHandle
										label={col.label}
										onResize={(delta) => setResizing(delta === null ? null : { id: col.id, w: Math.max(60, baseOf(col) + delta) })}
										onDone={(delta) => {
											setResizing(null);
											setWidth(col.id, baseOf(col) + delta);
										}}
										onFit={() => fitColumn(col)}
									/>
								</th>
							);
						})}
						<th className="ts-th-actions" aria-label="Actions" />
					</tr>
				</thead>
				<tbody ref={bodyRef}>
					{drawn.map(({ index, measure }) => (index < 0 ? spacer(measure, -index) : renderEntry(entries[index], big ? measure : undefined)))}
				</tbody>
				<tfoot>
					{result.rows.length > 0 && (
						<tr className="ts-summary-row">
							<td className="ts-select-cell" />
							{result.columns.map((col, ci) => {
								const fz = frozenAt(ci);
								const text = summaryOf(result.rows, col);
								return (
									<td key={col.id} data-col={col.id} className={`${fz.className}${col.kind === "number" ? " is-number" : ""}`} style={{ ...cellWidth(col.id), ...fz.style }}>
										<button
											type="button"
											className={`ts-summary-btn${text ? "" : " is-empty"}`}
											aria-label={`${col.label} summary${text ? `: ${text}` : ""}`}
											onClick={(e) => {
												const b = e.currentTarget.getBoundingClientRect();
												summaryMenu(col, { x: b.left, y: b.top - 4 });
											}}
										>
											{text || "Summary"}
										</button>
									</td>
								);
							})}
							<td />
						</tr>
					)}
					{newType &&
						(adding ? (
							<NewRow
								type={newType}
								frozenName={frozen > 0}
								columns={result.columns.length}
								onCreate={async (name) => {
									const rec = await actions.create(newType.key, name, prefill);
									onTouched?.(rec.id);
								}}
								onDone={() => setAdding(false)}
							/>
						) : (
							<tr className="ts-quick-add">
								<td colSpan={width}>
									<button type="button" className="ts-quick-add-btn" onClick={() => setAdding(true)}>
										<Icon name="plus" size={14} /> Add {newType.name.toLowerCase() || "record"} by name
									</button>
								</td>
							</tr>
						))}
				</tfoot>
			</table>
			{result.rows.length === 0 && outside.length === 0 && <p className="ts-faint ts-table-empty">{result.total ? "No records match." : "No records yet."}</p>}
			{popup.menu}
			{formatting && (
				<FormatDialog
					col={formatting}
					format={def.formats[formatting.id]}
					sample={sampleOf(formatting)}
					ctx={data.ctx}
					onClose={() => setFormatting(null)}
					onSave={(f) => {
						const formats = { ...def.formats };
						if (f === undefined) delete formats[formatting.id];
						else formats[formatting.id] = f;
						onDef({ ...def, formats });
					}}
				/>
			)}
		</div>
	);
}

/** The row for a quick new record: type its name and press Enter for another (Escape, or leaving it empty, stops). */
function NewRow({ type, columns, frozenName, onCreate, onDone }: { type: EntityTypeDef; columns: number; frozenName: boolean; onCreate: (name: string) => Promise<unknown>; onDone: () => void }) {
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const submit = async () => {
		if (!name.trim()) return onDone();
		setBusy(true);
		try {
			await onCreate(name.trim());
			setName("");
		} finally {
			setBusy(false);
		}
	};
	return (
		<tr className="ts-new-row">
			<td className="ts-select-cell" />
			<td className={`is-name is-editing${frozenName ? " is-frozen" : ""}`} style={frozenName ? { left: SELECT_W } : undefined}>
				<input
					className="ts-cell-input"
					aria-label={`New ${type.name.toLowerCase()}'s name`}
					placeholder={`New ${type.name.toLowerCase()}…`}
					value={name}
					disabled={busy}
					autoFocus
					onChange={(e) => setName(e.target.value)}
					onBlur={() => !name.trim() && onDone()}
					onKeyDown={(e) => {
						if (e.key === "Escape") onDone();
						else if (e.key === "Enter") void submit();
					}}
				/>
			</td>
			<td colSpan={columns} className="ts-faint">
				{busy ? "Adding…" : "Press Enter to add it (and type another), Escape to stop"}
			</td>
		</tr>
	);
}
