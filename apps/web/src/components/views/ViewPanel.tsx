/**
 * One view's records and the tools to shape them: a toolbar (the layout switch, search, Filter, Sort, Group, Columns,
 * Format and View, how many show, "Modified · Reset", Save and New, squeezing onto one line), the filter panel, the
 * table, board or calendar, and the dialogs they open (a record, a new one, a formatting rule, a calculated column).
 * The view screen puts its heading and tabs around it; a record's form shows one as a View part (`embedded`), filtered
 * by the record it's on (`host`).
 */
import { useNavigate } from "@tanstack/react-router";
import { boardOf, boardRunDef } from "@tessera/core/board";
import { withBoardDefaults } from "@tessera/core/boardMoves";
import { calendarOf, calendarRunDef, withCalendarDefaults } from "@tessera/core/calendarView";
import { exportFileName, rowsInOrder, textTable, toCsv, toHtml, toTsv, type TextTable } from "@tessera/core/exportTable";
import { newHighlightRule } from "@tessera/core/highlights";
import type { EntityTypeDef } from "@tessera/core/types";
import { statusesFor, storedFields } from "@tessera/core/types";
import { putColumn } from "@tessera/core/viewColumns";
import { addToFilter, blankCondition, conditionCount, viewFilterColumns } from "@tessera/core/viewFilters";
import { emptyView, ignoredConditions, NEEDS_VALUE, NO_THIS_NOTE, prefillFromFilters, runView, sourceTypes, VIEW_KIND_ICON, withThisRecord, type ColumnDef, type FilterGroup, type HighlightKind, type HighlightRule, type ViewDef, type ViewRow } from "@tessera/core/views";
import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { copiedText, copyTable, downloadCsv } from "../../lib/exportView";
import { useRecordActions, type AppData, type NewValues } from "../../lib/records";
import { Toggle } from "../build/fieldControls";
import { Icon } from "../Icon";
import { Menu } from "../Menu";
import { CreateDialog } from "../record/CreateDialog";
import { RecordDialog } from "../record/RecordDialog";
import { RecordTable } from "../table/RecordTable";
import { useToast } from "../Toasts";
import { useDismiss } from "../useDismiss";
import { useSqueeze } from "../useSqueeze";
import { BoardOptions } from "./BoardOptions";
import { BoardView } from "./BoardView";
import { CalcColumnDialog } from "./CalcColumnDialog";
import { CalendarOptions } from "./CalendarOptions";
import { CalendarView } from "./CalendarView";
import { ColumnsPanel } from "./ColumnsPanel";
import { FilterEditor } from "./FilterEditor";
import { FormatPanel, RuleDialog } from "./FormatPanel";
import { GroupPanel, SortPanel } from "./SortGroupPanels";
import { ViewOptions } from "./ViewOptions";

/** A view as someone sees it, and how to change it (their tweaks, or the definition itself). */
export interface ViewState {
	def: ViewDef;
	modified: boolean;
	change(def: ViewDef): void;
	reset(): void;
}

export type MenuItem = { label: string; icon: string; run: () => void; danger?: boolean };

/** What a view's own menu (outside the panel) can ask of it. */
export interface ViewPanelHandle {
	exportCsv(): void;
}

export const KIND_NAMES: Record<ViewDef["kind"], string> = { table: "table", board: "board", calendar: "calendar", gantt: "Gantt chart" };
export const LAYOUTS: { kind: ViewDef["kind"]; label: string }[] = [
	{ kind: "table", label: "Table" },
	{ kind: "board", label: "Board" },
	{ kind: "calendar", label: "Calendar" },
	{ kind: "gantt", label: "Gantt" },
];

/** A new record's values: `base` with `extra` laid over it. */
const withExtra = (base: NewValues, extra: NewValues | null): NewValues => (extra ? { ...base, ...extra, fields: { ...base.fields, ...extra.fields } } : base);

export function menuItems(items: MenuItem[], close: () => void) {
	return items.map((it) => (
		<button
			key={it.label}
			type="button"
			role="menuitem"
			className={`ts-menu-item${it.danger ? " is-danger" : ""}`}
			onClick={() => {
				close();
				it.run();
			}}
		>
			<Icon name={it.icon} />
			<span>{it.label}</span>
		</button>
	));
}

export function ViewPanel({
	data,
	state,
	viewKey,
	label,
	fileNames,
	preferType,
	host,
	hostType: hostTypeProp,
	saves = [],
	more,
	gridEdit: gridEditProp,
	toolbar = "full",
	keys = false,
	idPrefix,
	handle,
}: {
	data: AppData;
	state: ViewState;
	/** which view it is: what's picked, opened or being made is forgotten when it changes */
	viewKey: string;
	/** what its records are called, for the search box ("tasks") */
	label: string;
	/** names for an exported file ("Tasks", "All tasks") */
	fileNames: string[];
	/** the type New makes, when the view shows it */
	preferType?: EntityTypeDef;
	/** the record it's shown on: "this record" (and "this record's …") in its conditions become it */
	host?: ViewRow;
	/** the type of record it's shown on (a form's): its values can be used in conditions; `host`'s when there is one */
	hostType?: EntityTypeDef;
	/** the Save menu's items */
	saves?: MenuItem[];
	/** a ⋯ menu at the toolbar's end with these items, Reset and Export as CSV (a View part on a form) */
	more?: MenuItem[];
	/** whether cells edit in place, when the view screen's heading has the switch; otherwise the toolbar has it */
	gridEdit?: boolean;
	/** "slim": no Columns, Format or View (a form's view); "none": only New */
	toolbar?: "full" | "slim" | "none";
	/** Ctrl+F goes to its search (the view screen's) */
	keys?: boolean;
	/** for its panels' ids (several views on one page) */
	idPrefix?: string;
	handle?: Ref<ViewPanelHandle>;
}) {
	const navigate = useNavigate();
	const toast = useToast();
	const actions = useRecordActions(data.app.id);
	const appId = data.app.id;
	const def = data.app.definition;
	const ids = useId();
	const pre = idPrefix ?? `ts-${ids.replace(/:/g, "")}-`;
	const [search, setSearch] = useState("");
	const [creating, setCreating] = useState<EntityTypeDef | null>(null);
	/** values a new record starts with beyond the filter's (a board bucket's) */
	const [createExtra, setCreateExtra] = useState<NewValues | null>(null);
	const [ownGridEdit, setOwnGridEdit] = useState(false);
	const gridEdit = gridEditProp ?? ownGridEdit;
	const [opened, setOpened] = useState<string | null>(null);
	const closeOpened = useCallback(() => setOpened(null), []);
	const lookup = useMemo(() => ({ types: def.types, groups: def.groups }), [def]);
	// A formatting rule being made or changed: the view runs with it (so it shows as you go) until it's saved.
	const [ruleEdit, setRuleEdit] = useState<{ index: number | null; rule: HighlightRule } | null>(null);
	useEffect(() => {
		setRuleEdit(null);
		setOwnGridEdit(false);
	}, [viewKey]);
	const saved = state.def;
	const previewRules = useMemo(() => (ruleEdit ? (ruleEdit.index === null ? [...saved.highlight, ruleEdit.rule] : saved.highlight.map((r, i) => (i === ruleEdit.index ? ruleEdit.rule : r))) : null), [saved, ruleEdit]);
	const vdef = useMemo(() => (previewRules ? { ...saved, highlight: previewRules } : saved), [saved, previewRules]);
	// On a record's form, "this record" (and "this record's …") become that record.
	const hosted = useMemo(() => (host ? withThisRecord(vdef, host, data.ctx) : vdef), [vdef, host, data]);
	const layout = vdef.kind;
	// What's run: the view itself, or for a board or calendar what it shows (with its defaults filled in).
	const shownDef = useMemo(() => (layout === "board" ? withBoardDefaults(hosted, lookup) : layout === "calendar" ? withCalendarDefaults(hosted) : hosted), [hosted, layout, lookup]);
	const runDef = useMemo(() => (layout === "board" ? boardRunDef(shownDef) : layout === "calendar" ? calendarRunDef(shownDef) : shownDef), [shownDef, layout]);

	// The view run (filtered and searched), and the records made or changed here that it now leaves out.
	const result = useMemo(() => runView(runDef, data.rows, data.ctx, search), [runDef, data, search]);
	const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
	const touch = (id: string) => setKept((k) => (k.has(id) ? k : new Set(k).add(id)));
	const outside = useMemo(() => {
		if (!kept.size) return [];
		const shown = new Set(result.rows.map((r) => r.row.path));
		const missing = [...kept].filter((id) => !shown.has(id) && data.byId.has(id));
		return missing.length ? runView({ ...runDef, filters: { mode: "all", items: [] }, group: [], only: missing }, data.rows, data.ctx, search).rows : [];
	}, [result, runDef, data, kept, search]);
	const filterColumns = useMemo(() => viewFilterColumns(vdef, lookup), [vdef, lookup]);
	// On a form: the record's columns, whose values conditions can use.
	const hostType = host?.type ?? hostTypeProp;
	const hostColumns = useMemo(() => (hostType ? viewFilterColumns(emptyView([hostType.key]), lookup).map((c) => c.col) : undefined), [hostType, lookup]);

	// Rows ticked in the table (for actions on several at once). Cleared on another view or layout; rows the view
	// no longer shows drop out; Escape clears it.
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	useEffect(() => setSelected(new Set()), [viewKey, layout]);
	const shownIds = useMemo(() => new Set([...result.rows, ...outside].map((r) => r.row.path)), [result, outside]);
	useEffect(() => {
		if ([...selected].some((id) => !shownIds.has(id))) setSelected(new Set([...selected].filter((id) => shownIds.has(id))));
	}, [selected, shownIds]);
	useEffect(() => {
		if (!selected.size) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			const t = e.target as HTMLElement | null;
			if (t?.closest?.('input:not([type="checkbox"]), select, textarea, dialog, [role="menu"], .ts-popover, .ts-columns-panel, .ts-filter-panel')) return;
			setSelected(new Set());
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [selected.size]);
	const [panel, setPanel] = useState<"filter" | "columns" | "sort" | "group" | "view" | "format" | null>(null);
	const filterOpen = panel === "filter";
	const setFilterOpen = (on: boolean | ((o: boolean) => boolean)) => setPanel((p) => ((typeof on === "function" ? on(p === "filter") : on) ? "filter" : p === "filter" ? null : p));
	const [focusNew, setFocusNew] = useState(false);
	/** the formula or roll-up column being made or changed */
	const [calc, setCalc] = useState<{ kind: "formula" | "rollup"; column?: Extract<ColumnDef, { kind: "formula" | "rollup" }> } | null>(null);
	const editCalc = (id: string) => {
		const col = vdef.columns.find((c) => c.id === id);
		if (col && (col.kind === "formula" || col.kind === "rollup")) setCalc({ kind: col.kind, column: col });
	};

	// The toolbar squeezes rather than wrapping, in steps: 1, the panel buttons lose their words; 2, search shrinks
	// to its icon; 3, New and Modified shorten; 4, the panel buttons and Save go into a ⋯ menu.
	const barRef = useRef<HTMLDivElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const [searchOpen, setSearchOpen] = useState(false);
	const barContent = [layout, viewKey, searchOpen || !!search, selected.size > 0, state.modified, !!search.trim(), conditionCount(vdef.filters), vdef.sort.length, vdef.group.length, vdef.highlight.length].join("|");
	const squeeze = useSqueeze(barRef, 4, barContent);
	// Ctrl+F goes to the view's search (opening it when it's shrunk to its icon).
	useEffect(() => {
		if (!keys) return;
		const onKey = (e: KeyboardEvent) => {
			if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "f") return;
			if ((e.target as HTMLElement | null)?.closest?.('dialog, [role="dialog"]')) return;
			e.preventDefault();
			setSearchOpen(true);
			searchRef.current?.focus();
			searchRef.current?.select();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [keys]);
	useEffect(() => {
		if (searchOpen) searchRef.current?.focus();
	}, [searchOpen]);
	const searchShut = squeeze >= 2 && !searchOpen && !search;
	// Ctrl+C with rows ticked (and no text selected, not in a box) copies them for a spreadsheet.
	const tickedTable = useRef<(() => TextTable) | null>(null);
	useEffect(() => {
		const onCopy = (e: ClipboardEvent) => {
			const make = tickedTable.current;
			const t = e.target as HTMLElement | null;
			if (!make || !e.clipboardData || window.getSelection()?.toString()) return;
			if (t?.closest?.("textarea, select, [contenteditable]") || (t instanceof HTMLInputElement && t.type !== "checkbox")) return;
			const table = make();
			e.preventDefault();
			e.clipboardData.setData("text/plain", toTsv(table));
			e.clipboardData.setData("text/html", toHtml(table));
			toast.show({ message: copiedText(table.rows.length) });
		};
		document.addEventListener("copy", onCopy);
		return () => document.removeEventListener("copy", onCopy);
	}, [toast]);
	// Squeezed right down with the search box open, New is just its +.
	const newBare = squeeze >= 4 && !searchShut;

	/**
	 * The view as text, as a table shows it (whatever the layout): its columns, and its rows filtered, searched and
	 * sorted, by group. `ids`: only those rows (ticked; records outside the filter too).
	 */
	const tableOf = (only?: ReadonlySet<string>): TextTable => {
		const run = layout === "table" ? result : runView({ ...hosted, kind: "table" }, data.rows, data.ctx, search);
		const rows = only ? [...rowsInOrder(run), ...outside].filter((r) => only.has(r.row.path)) : rowsInOrder(run);
		return textTable(run.columns, rows);
	};
	const exportCsv = (only?: ReadonlySet<string>) => downloadCsv(exportFileName(fileNames, new Date()), toCsv(tableOf(only)));
	const copyTicked = () => {
		const t = tableOf(selected);
		copyTable(t).then(
			() => toast.show({ message: copiedText(t.rows.length) }),
			() => toast.show({ message: "Couldn't copy: the browser didn't allow it.", tone: "error" }),
		);
	};
	tickedTable.current = selected.size && layout === "table" ? () => tableOf(selected) : null;
	useImperativeHandle(handle, () => ({ exportCsv: () => exportCsv() }));

	const sources = sourceTypes(state.def, def.types);
	const newTypes = preferType && sources.some((t) => t.key === preferType.key) ? [preferType] : sources;
	const typeKeys = sources.map((t) => t.key);
	const conditions = conditionCount(state.def.filters);
	const ignored = ignoredConditions(hosted.filters, result.known, data.ctx);
	const broken = ignored.filter((x) => x.issue !== NEEDS_VALUE && !(hostType && x.issue === NO_THIS_NOTE));
	const narrowed = conditions > ignored.length || !!search.trim();
	/** What the filter pins (status, a choice, one link, this record…) for a new record of type `t`, so it shows here. */
	const prefillFor = (t: EntityTypeDef): NewValues => {
		const p = prefillFromFilters(hosted, result.known);
		const keys = new Set(storedFields(t).map((f) => f.key));
		const fields = Object.fromEntries(Object.entries(p.fields).filter(([k]) => keys.has(k)));
		return { ...(p.status && statusesFor(t, def.groups).includes(p.status) ? { status: p.status } : {}), fields };
	};
	const setFilters = (filters: FilterGroup) => state.change({ ...state.def, filters });
	const slim = toolbar !== "full";

	// The panel buttons, as the ⋯ menu has them when the toolbar's squeezed right down.
	const rulesOn = state.def.highlight.filter((r) => !r.off).length;
	const counted = (name: string, n: number) => (n ? `${name} (${n})` : name);
	const tools: MenuItem[] = [
		{
			label: counted("Filter", conditions),
			icon: "filter",
			run: () => {
				setFilterOpen((o) => !o);
				setFocusNew(false);
			},
		},
		{ label: counted("Sort", state.def.sort.length), icon: "arrow-down-up", run: () => setPanel("sort") },
		{ label: counted("Group", state.def.group.length), icon: "layers", run: () => setPanel("group") },
		...(!slim && layout !== "board" && layout !== "calendar" ? [{ label: "Columns", icon: "columns-3", run: () => setPanel("columns") }] : []),
		...(!slim ? [{ label: counted("Format", rulesOn), icon: "paintbrush", run: () => setPanel("format") }, { label: "View", icon: "sliders-horizontal", run: () => setPanel("view") }] : []),
	];
	const ownMenu: MenuItem[] | null = more ? [...(state.modified ? [{ label: "Reset", icon: "rotate-ccw", run: state.reset }] : []), ...more, { label: "Export as CSV", icon: "download", run: () => exportCsv() }] : null;

	const newButton =
		newTypes.length === 1 ? (
			<button type="button" className={`ts-btn is-primary${newBare ? " is-compact" : ""}`} title={newBare ? `New ${newTypes[0].name.toLowerCase()}` : undefined} onClick={() => setCreating(newTypes[0])}>
				<Icon name="plus" size={14} />
				<span className={newBare ? "ts-sr-only" : undefined}>New</span>
				<span className={squeeze >= 3 ? "ts-sr-only" : undefined}> {newTypes[0].name.toLowerCase()}</span>
			</button>
		) : newTypes.length > 1 ? (
			<Menu label="New record" title={newBare ? "New" : undefined} className={`ts-btn is-primary${newBare ? " is-compact" : ""}`} align="end" button={<><Icon name="plus" size={14} />{!newBare && " New"}</>}>
				{(close) => menuItems(newTypes.map((t) => ({ label: t.name, icon: t.icon, run: () => setCreating(t) })), close)}
			</Menu>
		) : null;

	const bar =
		toolbar === "none" ? (
			<div className="ts-view-bar is-bare">
				<div className="ts-type-tools">{newButton}</div>
			</div>
		) : (
			<div className="ts-view-bar" ref={barRef}>
				{squeeze >= 4 ? (
					<Menu label="Layout" title={`Layout: ${LAYOUTS.find((l) => l.kind === layout)?.label}`} className="ts-btn is-compact" button={<Icon name={VIEW_KIND_ICON[layout]} size={15} />}>
						{(close) =>
							LAYOUTS.map((l) => (
								<button
									key={l.kind}
									type="button"
									role="menuitemradio"
									aria-checked={layout === l.kind}
									className="ts-menu-item"
									onClick={() => {
										close();
										if (layout !== l.kind) state.change({ ...state.def, kind: l.kind });
									}}
								>
									<Icon name={VIEW_KIND_ICON[l.kind]} />
									<span>{l.label}</span>
									{layout === l.kind && <Icon name="check" size={14} className="ts-menu-check" />}
								</button>
							))
						}
					</Menu>
				) : (
					<div className="ts-segmented ts-layout-switch" role="radiogroup" aria-label="Layout">
						{LAYOUTS.map((l) => (
							<button key={l.kind} type="button" role="radio" aria-checked={layout === l.kind} aria-label={l.label} title={l.label} className={layout === l.kind ? "is-on" : undefined} onClick={() => layout !== l.kind && state.change({ ...state.def, kind: l.kind })}>
								<Icon name={VIEW_KIND_ICON[l.kind]} size={15} />
							</button>
						))}
					</div>
				)}
				{searchShut ? (
					<button type="button" className="ts-btn is-compact" aria-label={`Search ${label}`} title={keys ? "Search (Ctrl+F)" : "Search"} onClick={() => setSearchOpen(true)}>
						<Icon name="search" size={14} />
					</button>
				) : (
					<label className={`ts-search${squeeze >= 2 ? " is-squeezed" : ""}`}>
						<Icon name="search" size={14} className="ts-faint" />
						<input ref={searchRef} type="search" placeholder="Search" aria-label={`Search ${label}`} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => setSearchOpen(false)} />
					</label>
				)}
				{squeeze < 4 && (
					<button
						type="button"
						className={`ts-btn${squeeze ? " is-compact" : ""}${filterOpen ? " is-active" : ""}`}
						aria-expanded={filterOpen}
						aria-controls={`${pre}filter-panel`}
						title={broken.length ? `${broken.length === 1 ? "1 condition can't" : `${broken.length} conditions can't`} be used: open the filter to see why.` : squeeze ? "Filter" : undefined}
						onClick={() => {
							setFilterOpen((o) => !o);
							setFocusNew(false);
						}}
					>
						<Icon name="filter" size={14} />
						<span className={squeeze ? "ts-sr-only" : undefined}>Filter</span>
						{conditions > 0 && <span className="ts-btn-count">{conditions}</span>}
						{broken.length > 0 && <Icon name="triangle-alert" size={13} className="ts-warn-icon" />}
					</button>
				)}
				<FloatingPanel id={`${pre}sort-panel`} label="Sort" icon="arrow-down-up" count={state.def.sort.length} compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "sort"} onToggle={(on) => setPanel(on ? "sort" : null)}>
					<SortPanel def={state.def} columns={filterColumns} onDef={state.change} />
				</FloatingPanel>
				<FloatingPanel id={`${pre}group-panel`} label="Group" icon="layers" count={state.def.group.length} compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "group"} onToggle={(on) => setPanel(on ? "group" : null)}>
					<GroupPanel def={state.def} columns={filterColumns} onDef={state.change} />
				</FloatingPanel>
				{!slim && layout !== "board" && layout !== "calendar" && (
					<FloatingPanel id={`${pre}columns-panel`} label="Columns" icon="columns-3" compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "columns"} onToggle={(on) => setPanel(on ? "columns" : null)}>
						<ColumnsPanel
							def={state.def}
							ctx={lookup}
							onDef={state.change}
							onCalc={(kind) => {
								setPanel(null);
								setCalc({ kind });
							}}
							onEdit={(id) => {
								setPanel(null);
								editCalc(id);
							}}
						/>
					</FloatingPanel>
				)}
				{!slim && (
					<FloatingPanel id={`${pre}format-panel`} wide label="Format" icon="paintbrush" count={rulesOn} compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "format"} onToggle={(on) => setPanel(on ? "format" : null)}>
						<FormatPanel
							def={state.def}
							counts={result.highlightCounts}
							known={result.known}
							columns={result.columns}
							onDef={state.change}
							onEdit={(index) => {
								setPanel(null);
								setRuleEdit({ index, rule: state.def.highlight[index] });
							}}
							onAdd={(kind: HighlightKind) => {
								setPanel(null);
								const target = kind === "highlight" ? undefined : result.columns.find((c) => !c.invalid && (c.kind === "number" || c.kind === "date"))?.id;
								setRuleEdit({ index: null, rule: newHighlightRule(kind, target) });
							}}
						/>
					</FloatingPanel>
				)}
				{!slim && (
					<FloatingPanel id={`${pre}view-options`} label="View" icon="sliders-horizontal" compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "view"} onToggle={(on) => setPanel(on ? "view" : null)}>
						{layout === "board" ? (
							<BoardOptions def={state.def} shown={shownDef} columns={filterColumns} data={data} onDef={state.change} />
						) : layout === "calendar" ? (
							<CalendarOptions def={state.def} shown={shownDef} columns={filterColumns} data={data} onDef={state.change} />
						) : (
							<ViewOptions def={state.def} labelOf={(id) => result.known.get(id)?.label ?? result.columns.find((c) => c.id === id)?.label} onDef={state.change} />
						)}
					</FloatingPanel>
				)}
				{gridEditProp === undefined && layout === "table" && (
					<label className="ts-grid-edit is-inline" title={squeeze >= 1 ? "Edit in grid" : undefined}>
						<Toggle label="Edit in grid" value={ownGridEdit} onChange={setOwnGridEdit} />
						{squeeze < 1 && <span aria-hidden>Edit in grid</span>}
					</label>
				)}
				{narrowed && (
					<span className="ts-view-count" aria-live="polite">
						{result.rows.length} of {result.total}
					</span>
				)}
				{state.modified && !ownMenu && (
					<span className="ts-view-modified" title={squeeze >= 3 ? "Modified: this view has changes of yours" : undefined}>
						<span className={squeeze >= 3 ? "ts-sr-only" : undefined}>Modified</span>
						<button type="button" className="ts-link-btn" onClick={state.reset}>
							Reset
						</button>
					</span>
				)}
				{state.modified && ownMenu && (
					<span className="ts-view-modified" title="This view has changes of yours: Reset or save them from its ⋯ menu">
						Modified
					</span>
				)}
				{squeeze >= 4 && (
					<Menu label="View tools" title="Filter, sort, group, columns, format, view and save" className="ts-btn is-compact" align="end" button={<Icon name="ellipsis" size={14} />}>
						{(close) => (
							<>
								{menuItems(tools, close)}
								{saves.length > 0 && <div className="ts-menu-sep" role="separator" />}
								{menuItems(saves, close)}
							</>
						)}
					</Menu>
				)}
				{selected.size > 0 && layout === "table" ? (
					<div className="ts-type-tools ts-selection-bar" role="status">
						<span>
							<strong>{selected.size}</strong> selected
						</span>
						<button type="button" className="ts-btn is-small" title="Copy for a spreadsheet (Ctrl+C)" onClick={copyTicked}>
							<Icon name="copy" size={14} />
							Copy
						</button>
						<button type="button" className="ts-btn is-small" title="Download as a CSV file" onClick={() => exportCsv(selected)}>
							<Icon name="download" size={14} />
							Export
						</button>
						<button type="button" className="ts-btn is-small" onClick={() => setSelected(new Set())}>
							Clear
						</button>
					</div>
				) : (
					<div className="ts-type-tools">
						{saves.length > 0 && squeeze < 4 && (
							<Menu label="Save view" className="ts-btn" align="end" button={<>Save <Icon name="chevron-down" size={14} /></>}>
								{(close) => menuItems(saves, close)}
							</Menu>
						)}
						{newButton}
						{ownMenu && (
							<Menu label={`${label} view actions`} className="ts-btn is-compact" align="end" button={<Icon name="ellipsis" size={14} />}>
								{(close) => menuItems(ownMenu, close)}
							</Menu>
						)}
					</div>
				)}
			</div>
		);

	return (
		<>
			{bar}
			{layout === "gantt" && (
				<p className="ts-view-note">
					<Icon name="info" size={14} /> This is a {KIND_NAMES[layout]} view. Those come in a later round: it comes in the next steps, so for now it shows as a table.
				</p>
			)}
			{filterOpen && (
				<section id={`${pre}filter-panel`} className="ts-filter-panel" aria-label="Filter">
					<FilterEditor filter={state.def.filters} columns={filterColumns} typeKeys={typeKeys} data={data} thisRecord={!!hostColumns} host={hostColumns} focusLast={focusNew} empty="No conditions: every record shows." onChange={setFilters} />
				</section>
			)}
			{layout === "calendar" ? (
				<CalendarView
					def={shownDef}
					result={result}
					outside={outside}
					data={data}
					onCalendar={(fn) => state.change({ ...state.def, calendar: fn(calendarOf(state.def)) })}
					onTouched={touch}
					onCreate={(t, initial) => {
						setCreateExtra(initial);
						setCreating(t);
					}}
				/>
			) : layout === "board" ? (
				<BoardView
					def={shownDef}
					result={result}
					outside={outside}
					data={data}
					onBoard={(fn) => state.change({ ...state.def, board: fn(boardOf(state.def)) })}
					onTouched={touch}
					onCreate={(t, initial) => {
						setCreateExtra(initial);
						setCreating(t);
					}}
				/>
			) : (
				<RecordTable
					def={state.def}
					result={result}
					outside={outside}
					data={data}
					onDef={state.change}
					onFilter={(item) => setFilters(addToFilter(state.def.filters, item))}
					onEditColumn={editCalc}
					onFilterBy={(col) => {
						setFilters(addToFilter(state.def.filters, blankCondition(col)));
						setFilterOpen(true);
						setFocusNew(true);
					}}
					onTouched={touch}
					newType={newTypes.length === 1 ? newTypes[0] : undefined}
					gridEdit={gridEdit}
					onOpen={setOpened}
					highlight={runDef.highlight}
					onFormat={slim ? undefined : (col) => setRuleEdit({ index: null, rule: newHighlightRule("highlight", col.id, { mode: "all", items: [blankCondition(col)] }) })}
					selected={selected}
					onSelect={setSelected}
					prefill={newTypes.length === 1 ? prefillFor(newTypes[0]) : undefined}
				/>
			)}
			{calc && <CalcColumnDialog kind={calc.kind} column={calc.column} def={state.def} data={data} onClose={() => setCalc(null)} onSave={(col) => state.change(putColumn(state.def, col))} />}
			{ruleEdit && (
				<RuleDialog
					rule={ruleEdit.rule}
					isNew={ruleEdit.index === null}
					count={result.highlightCounts[ruleEdit.index ?? (previewRules?.length ?? 1) - 1] ?? 0}
					columns={filterColumns}
					shown={result.columns}
					typeKeys={typeKeys}
					data={data}
					host={hostColumns}
					onChange={(rule) => setRuleEdit({ ...ruleEdit, rule })}
					onSave={() => {
						if (previewRules) state.change({ ...state.def, highlight: previewRules });
						setRuleEdit(null);
					}}
					onClose={() => setRuleEdit(null)}
				/>
			)}
			{opened && <RecordDialog id={opened} data={data} onClose={closeOpened} />}
			{creating && (
				<CreateDialog
					type={creating}
					data={data}
					initial={withExtra(prefillFor(creating), createExtra)}
					onClose={() => {
						setCreating(null);
						setCreateExtra(null);
					}}
					onCreate={async (name, values, andOpen) => {
						const rec = await actions.create(creating.key, name, values);
						touch(rec.id);
						if (andOpen) void navigate({ to: "/a/$app/r/$id", params: { app: appId, id: rec.id } });
					}}
				/>
			)}
		</>
	);
}

/**
 * A toolbar button with a panel floating under it; a click elsewhere or Escape closes it. `compact`: the button
 * shows only its icon (and count); `bare`: no button (the toolbar's ⋯ menu opens it), the panel at the bar's end.
 */
function FloatingPanel({ id, label, icon, count = 0, compact, bare, wide, open, onToggle, children }: { id: string; label: string; icon: string; count?: number; compact?: boolean; bare?: boolean; wide?: boolean; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	const panelRef = useRef<HTMLElement>(null);
	useDismiss(ref, () => open && onToggle(false));
	// It opens under its button, leftwards instead when it would run off the window's right edge.
	const [toLeft, setToLeft] = useState(false);
	useLayoutEffect(() => {
		if (!open) return setToLeft(false);
		const wrap = ref.current?.getBoundingClientRect();
		const p = panelRef.current;
		if (wrap && p) setToLeft(wrap.left + p.offsetWidth > window.innerWidth - 8);
	}, [open]);
	return (
		<div className={`ts-menu-wrap${bare ? " is-bare" : ""}`} ref={ref}>
			{!bare && (
				<button type="button" className={`ts-btn${compact ? " is-compact" : ""}${open ? " is-active" : ""}`} title={compact ? label : undefined} aria-expanded={open} aria-controls={id} onClick={() => onToggle(!open)}>
					<Icon name={icon} size={14} />
					<span className={compact ? "ts-sr-only" : undefined}>{label}</span>
					{count > 0 && <span className="ts-btn-count">{count}</span>}
				</button>
			)}
			{open && (
				<section id={id} ref={panelRef} className={`ts-columns-panel${wide ? " is-wide" : ""}${toLeft || bare ? " is-end" : ""}`} aria-label={label}>
					{children}
				</section>
			)}
		</div>
	);
}
