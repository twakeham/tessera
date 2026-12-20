/**
 * A view on screen: a type's tabs (its default view, the app's others, then this person's), a toolbar (search, the
 * filter and how many records it shows, "Modified · Reset", Save and New), the filter panel and the view's table.
 * Views of several types show on their own, without tabs.
 */
import { Link, useNavigate } from "@tanstack/react-router";
import { freeViewName, newAppView, readAppViews, typeAllView, viewPlace, type AppView } from "@tessera/core/appViews";
import type { AppDesign } from "@tessera/core/appDesign";
import type { EntityTypeDef } from "@tessera/core/types";
import { statusesFor, storedFields } from "@tessera/core/types";
import { addToFilter, blankCondition, conditionCount, viewFilterColumns } from "@tessera/core/viewFilters";
import { putColumn } from "@tessera/core/viewColumns";
import { boardOf, boardRunDef } from "@tessera/core/board";
import { withBoardDefaults } from "@tessera/core/boardMoves";
import { calendarOf, calendarRunDef, withCalendarDefaults } from "@tessera/core/calendarView";
import { emptyView, ignoredConditions, NEEDS_VALUE, prefillFromFilters, runView, sourceTypes, VIEW_KIND_ICON, type ColumnDef, type FilterGroup, type HighlightKind, type HighlightRule, type ViewDef } from "@tessera/core/views";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDraft, useEditing } from "../../lib/draft";
import { useAppData, useRecordActions, type NewValues } from "../../lib/records";
import { findView, tabsOf, useMyViews, useViewState, type ShownView } from "../../lib/views";
import { Icon } from "../Icon";
import { Menu } from "../Menu";
import { usePopupMenu } from "../PopupMenu";
import { CreateDialog } from "../record/CreateDialog";
import { RecordDialog } from "../record/RecordDialog";
import { Toggle } from "../build/fieldControls";
import { RecordTable } from "../table/RecordTable";
import { useToast } from "../Toasts";
import { useDismiss } from "../useDismiss";
import { useSqueeze } from "../useSqueeze";
import { exportFileName, rowsInOrder, textTable, toCsv, toHtml, toTsv, type TextTable } from "@tessera/core/exportTable";
import { copiedText, copyTable, downloadCsv } from "../../lib/exportView";
import { CalcColumnDialog } from "./CalcColumnDialog";
import { BoardOptions } from "./BoardOptions";
import { BoardView } from "./BoardView";
import { CalendarOptions } from "./CalendarOptions";
import { CalendarView } from "./CalendarView";
import { FormatPanel, RuleDialog } from "./FormatPanel";
import { newHighlightRule } from "@tessera/core/highlights";
import { ColumnsPanel } from "./ColumnsPanel";
import { FilterEditor } from "./FilterEditor";
import { GroupPanel, SortPanel } from "./SortGroupPanels";
import { ViewOptions } from "./ViewOptions";
import { ViewNameDialog, ViewShowsDialog } from "./ViewDialogs";

type Dialog =
	| { kind: "save-mine" | "save-app" | "new-mine" | "new-app" | "copy-mine" | "copy-app" | "rename" | "shows" }
	| null;

const KIND_NAMES: Record<ViewDef["kind"], string> = { table: "table", board: "board", calendar: "calendar", gantt: "Gantt chart" };
const LAYOUTS: { kind: ViewDef["kind"]; label: string }[] = [
	{ kind: "table", label: "Table" },
	{ kind: "board", label: "Board" },
	{ kind: "calendar", label: "Calendar" },
	{ kind: "gantt", label: "Gantt" },
];

/** A new record's values: `base` with `extra` laid over it. */
const withExtra = (base: NewValues, extra: NewValues | null): NewValues => (extra ? { ...base, ...extra, fields: { ...base.fields, ...extra.fields } } : base);

const iconOf = (v: AppView) => v.icon || VIEW_KIND_ICON[v.def.kind];

/** The app's views in a design, to change (with ids). */
const viewsIn = (d: AppDesign) => (d.definition.views = readAppViews(d.definition.views));

/** One view: a type's default (`typeKey`) or any view by id (`viewId`). */
export function ViewScreen({ appId, typeKey, viewId }: { appId: string; typeKey?: string; viewId?: string }) {
	const { data, error } = useAppData(appId);
	const my = useMyViews(appId);
	const editing = useEditing(appId);
	const draft = useDraft(appId);
	const navigate = useNavigate();
	const toast = useToast();
	const actions = useRecordActions(appId);
	const [search, setSearch] = useState("");
	const [dialog, setDialog] = useState<Dialog>(null);
	// The tab's menu floats over the page: the tab bar scrolls sideways, so a menu inside it would be cut off.
	const tabMenu = usePopupMenu();
	const [creating, setCreating] = useState<EntityTypeDef | null>(null);
	/** values a new record starts with beyond the filter's (a board bucket's) */
	const [createExtra, setCreateExtra] = useState<NewValues | null>(null);

	const def = data?.app.definition;
	const lookup = useMemo(() => ({ types: def?.types ?? [], groups: def?.groups ?? [] }), [def]);
	const view = useMemo(() => (def && viewId ? findView(def, my.views, viewId) : undefined), [def, my.views, viewId]);
	// Whose tabs show: the page's type, or the type the view is listed under.
	const type = useMemo(() => {
		if (!def) return undefined;
		if (typeKey) return def.types.find((t) => t.key === typeKey);
		if (!view) return undefined;
		const p = viewPlace(view.def, def.types, def.groups);
		return p.kind === "type" ? def.types.find((t) => t.key === p.key) : undefined;
	}, [def, typeKey, view]);
	const tabs = useMemo(() => (def && type ? tabsOf(type, def, my.views) : []), [def, type, my.views]);
	const current: ShownView | undefined = typeKey ? tabs[0] : view;
	// Cells edit in place only while "Edit in grid" is on; it starts off on each view.
	const [gridEdit, setGridEdit] = useState(false);
	useEffect(() => setGridEdit(false), [current?.id]);
	const [opened, setOpened] = useState<string | null>(null);
	const closeOpened = useCallback(() => setOpened(null), []);
	const state = useViewState(current, my, lookup);
	// A formatting rule being made or changed: the view runs with it (so it shows as you go) until it's saved.
	const [ruleEdit, setRuleEdit] = useState<{ index: number | null; rule: HighlightRule } | null>(null);
	useEffect(() => setRuleEdit(null), [current?.id]);
	const saved = state?.def;
	const previewRules = useMemo(
		() => (saved && ruleEdit ? (ruleEdit.index === null ? [...saved.highlight, ruleEdit.rule] : saved.highlight.map((r, i) => (i === ruleEdit.index ? ruleEdit.rule : r))) : null),
		[saved, ruleEdit],
	);
	const vdef = useMemo(() => (saved && previewRules ? { ...saved, highlight: previewRules } : saved), [saved, previewRules]);
	const layout = vdef?.kind ?? "table";
	// What's run: the view itself, or for a board or calendar what it shows (with its defaults filled in).
	const shownDef = useMemo(() => (vdef && layout === "board" ? withBoardDefaults(vdef, lookup) : vdef && layout === "calendar" ? withCalendarDefaults(vdef) : vdef), [vdef, layout, lookup]);
	const runDef = useMemo(() => (shownDef && layout === "board" ? boardRunDef(shownDef) : shownDef && layout === "calendar" ? calendarRunDef(shownDef) : shownDef), [shownDef, layout]);

	// The view run (filtered and searched), and the records made or changed here that it now leaves out.
	const result = useMemo(() => (runDef && data ? runView(runDef, data.rows, data.ctx, search) : null), [runDef, data, search]);
	const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
	const touch = (id: string) => setKept((k) => (k.has(id) ? k : new Set(k).add(id)));
	const outside = useMemo(() => {
		if (!result || !runDef || !data || !kept.size) return [];
		const shown = new Set(result.rows.map((r) => r.row.path));
		const missing = [...kept].filter((id) => !shown.has(id) && data.byId.has(id));
		return missing.length ? runView({ ...runDef, filters: { mode: "all", items: [] }, group: [], only: missing }, data.rows, data.ctx, search).rows : [];
	}, [result, runDef, data, kept, search]);
	const filterColumns = useMemo(() => (vdef ? viewFilterColumns(vdef, lookup) : []), [vdef, lookup]);

	// Rows ticked in the table (for actions on several at once). Cleared on another view or layout; rows the view
	// no longer shows drop out; Escape clears it.
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	useEffect(() => setSelected(new Set()), [current?.id, layout]);
	const shownIds = useMemo(() => new Set([...(result?.rows ?? []), ...outside].map((r) => r.row.path)), [result, outside]);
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
		const col = vdef?.columns.find((c) => c.id === id);
		if (col && (col.kind === "formula" || col.kind === "rollup")) setCalc({ kind: col.kind, column: col });
	};

	// The toolbar squeezes rather than wrapping, in steps: 1, the panel buttons lose their words; 2, search shrinks
	// to its icon; 3, New and Modified shorten; 4, the panel buttons and Save go into a ⋯ menu.
	const barRef = useRef<HTMLDivElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const [searchOpen, setSearchOpen] = useState(false);
	const barContent = [layout, current?.id, searchOpen || !!search, selected.size > 0, state?.modified, !!search.trim(), conditionCount(vdef?.filters ?? { mode: "all", items: [] }), vdef?.sort.length, vdef?.group.length, vdef?.highlight.length].join("|");
	const squeeze = useSqueeze(barRef, 4, barContent);
	const headRef = useRef<HTMLElement>(null);
	const headSqueeze = useSqueeze(headRef, 1, `${current?.id}|${layout}`);
	// Ctrl+F goes to the view's search (opening it when it's shrunk to its icon).
	useEffect(() => {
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
	}, []);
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

	if (error) return <p className="ts-error ts-pad">{error.message}</p>;
	if (!data || !def) return null;
	if (typeKey && !type) return <p className="ts-muted ts-pad">This app has no “{typeKey}” type.</p>;
	if (!current || !state || !result) {
		if (!my.loaded) return null;
		return (
			<p className="ts-muted ts-pad">
				There's no such view: it may have been deleted. <Link to="/a/$app" params={{ app: appId }}>Go to the app</Link>
			</p>
		);
	}

	const allViews = [...readAppViews(def.views), ...my.views];
	const plural = type ? type.plural || type.name : "";
	const sources = sourceTypes(state.def, def.types);
	const newTypes = type && sources.some((t) => t.key === type.key) ? [type] : sources;
	const typeKeys = sources.map((t) => t.key);
	const conditions = conditionCount(state.def.filters);
	const ignored = ignoredConditions(state.def.filters, result.known, data.ctx);
	const broken = ignored.filter((x) => x.issue !== NEEDS_VALUE);
	const narrowed = conditions > ignored.length || !!search.trim();
	/** What the filter pins (status, a choice, one link…) for a new record of type `t`, so it shows here. */
	const prefillFor = (t: EntityTypeDef): NewValues => {
		const p = prefillFromFilters(state.def, result.known);
		const keys = new Set(storedFields(t).map((f) => f.key));
		const fields = Object.fromEntries(Object.entries(p.fields).filter(([k]) => keys.has(k)));
		return { ...(p.status && statusesFor(t, def.groups).includes(p.status) ? { status: p.status } : {}), fields };
	};
	const setFilters = (filters: FilterGroup) => state.change({ ...state.def, filters });
	const count = type ? data.rows.filter((r) => r.type.key === type.key).length : null;
	const canDraft = editing && !!draft;

	const open = (v: { id: string }, isDefault = false) =>
		void (isDefault && type ? navigate({ to: "/a/$app/t/$type", params: { app: appId, type: type.key } }) : navigate({ to: "/a/$app/v/$view", params: { app: appId, view: v.id } }));
	/** A new view of this person's own. */
	const makeMine = async (name: string, icon: string, d: ViewDef) => open(await my.create({ name, ...(icon ? { icon } : {}), def: d }));
	/** A new view of the app's, in the draft. */
	const makeApp = (name: string, icon: string, d: ViewDef) => {
		if (!draft) return;
		let made: AppView | undefined;
		draft.change((x) => {
			const vs = viewsIn(x);
			made = newAppView(name, d, vs, icon || undefined);
			vs.push(made);
		});
		if (made) open(made);
	};
	const changeApp = (id: string, fn: (v: AppView) => AppView, tag?: string) =>
		draft?.change((x) => {
			x.definition.views = viewsIn(x).map((v) => (v.id === id ? fn(v) : v));
		}, tag);
	const blank = (): ViewDef => (type ? typeAllView(type).def : { ...emptyView(current.def.types) });
	const isDefault = !!type && tabs[0]?.id === current.id;

	const removeView = () => {
		if (current.source === "mine") {
			void my.remove(current);
		} else if (current.source === "app" && draft) {
			draft.change((x) => {
				x.definition.views = viewsIn(x).filter((v) => v.id !== current.id);
				for (const t of x.definition.types) if (t.defaultView === current.id) delete t.defaultView;
			});
			toast.show({ message: `Deleted the view “${current.name}” from the draft.`, action: { label: "Undo", run: () => draft.undo() } });
		}
		void (type ? navigate({ to: "/a/$app/t/$type", params: { app: appId, type: type.key } }) : navigate({ to: "/a/$app", params: { app: appId } }));
	};
	const setDefault = (on: boolean) => {
		if (!draft || !type) return;
		draft.change((x) => {
			const t = x.definition.types.find((y) => y.key === type.key);
			if (!t) return;
			if (on) t.defaultView = current.id;
			else delete t.defaultView;
		});
		open(current, on);
	};

	type Item = { label: string; icon: string; run: () => void; danger?: boolean };
	const menu: Item[] = [];
	const mine = current.source === "mine";
	const ownable = mine || (current.source === "app" && canDraft);
	if (ownable) menu.push({ label: "Rename…", icon: "pencil", run: () => setDialog({ kind: "rename" }) }, { label: "What it shows…", icon: "filter", run: () => setDialog({ kind: "shows" }) });
	menu.push({ label: mine ? "Duplicate" : "Duplicate as my view", icon: "copy", run: () => setDialog({ kind: "copy-mine" }) });
	if (canDraft) menu.push({ label: mine ? "Copy into the app" : "Duplicate in the app", icon: "copy-plus", run: () => setDialog({ kind: "copy-app" }) });
	if (canDraft && current.source === "app" && type) {
		if (isDefault && type.defaultView === current.id) menu.push({ label: `Stop being ${plural.toLowerCase()}' default`, icon: "star-off", run: () => setDefault(false) });
		else if (!isDefault) menu.push({ label: `Make it ${plural.toLowerCase()}' default`, icon: "star", run: () => setDefault(true) });
	}
	/**
	 * The view as text, as a table shows it (whatever the layout): its columns, and its rows filtered, searched and
	 * sorted, by group. `ids`: only those rows (ticked; records outside the filter too).
	 */
	const tableOf = (ids?: ReadonlySet<string>): TextTable => {
		const run = layout === "table" ? result : runView({ ...(vdef ?? state.def), kind: "table" }, data.rows, data.ctx, search);
		const rows = ids ? [...rowsInOrder(run), ...outside].filter((r) => ids.has(r.row.path)) : rowsInOrder(run);
		return textTable(run.columns, rows);
	};
	const exportCsv = (ids?: ReadonlySet<string>) => downloadCsv(exportFileName(type ? [plural, current.name] : [current.name], new Date()), toCsv(tableOf(ids)));
	const copyTicked = () => {
		const t = tableOf(selected);
		copyTable(t).then(
			() => toast.show({ message: copiedText(t.rows.length) }),
			() => toast.show({ message: "Couldn't copy: the browser didn't allow it.", tone: "error" }),
		);
	};
	tickedTable.current = selected.size && layout === "table" ? () => tableOf(selected) : null;

	menu.push({ label: "Export as CSV", icon: "download", run: () => exportCsv() });
	if (ownable) menu.push({ label: "Delete", icon: "trash-2", danger: true, run: removeView });

	const saves: Item[] = [];
	if (!mine) saves.push({ label: "Save as my view…", icon: "user", run: () => setDialog({ kind: "save-mine" }) });
	if (canDraft && current.source === "app" && state.modified)
		saves.push({
			label: "Save to the app",
			icon: "upload",
			run: () => {
				const next = state.def;
				changeApp(current.id, (v) => ({ ...v, def: next }));
				state.reset();
			},
		});
	if (canDraft) saves.push({ label: "Save to the app as a new view…", icon: "copy-plus", run: () => setDialog({ kind: "save-app" }) });

	// The panel buttons, as the ⋯ menu has them when the toolbar's squeezed right down.
	const rulesOn = state.def.highlight.filter((r) => !r.off).length;
	const counted = (label: string, n: number) => (n ? `${label} (${n})` : label);
	const tools: Item[] = [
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
		...(layout !== "board" && layout !== "calendar" ? [{ label: "Columns", icon: "columns-3", run: () => setPanel("columns") }] : []),
		{ label: counted("Format", rulesOn), icon: "paintbrush", run: () => setPanel("format") },
		{ label: "View", icon: "sliders-horizontal", run: () => setPanel("view") },
	];

	const menuItems = (items: Item[], close: () => void) =>
		items.map((it) => (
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

	return (
		<div className={`ts-type${layout === "table" ? " is-table" : ""}`}>
			<header className="ts-type-head" ref={headRef}>
				{type ? (
					<>
						<Icon name={type.icon} size={20} color={type.color} />
						<h1>{plural}</h1>
						<span className="ts-faint">{count}</span>
					</>
				) : (
					<>
						<Icon name={iconOf(current)} size={20} />
						<h1>{current.name}</h1>
						{mine && <span className="ts-faint">· your view</span>}
						<Menu label={`${current.name} view actions`} className="ts-icon-btn" button={<Icon name="ellipsis" />}>
							{(close) => menuItems(menu, close)}
						</Menu>
					</>
				)}
				{layout === "table" && (
					<label className="ts-grid-edit" title={headSqueeze ? "Edit in grid" : undefined}>
						<Toggle label="Edit in grid" value={gridEdit} onChange={setGridEdit} />
						{!headSqueeze && <span aria-hidden>Edit in grid</span>}
					</label>
				)}
			</header>
			{type && (
				<div className="ts-view-tabs">
					<nav className="ts-tab-bar" aria-label={`${plural} views`}>
						{tabs.map((t, i) => {
							const active = t.id === current.id;
							const body = (
								<>
									<Icon name={iconOf(t)} size={14} />
									<span>{t.name}</span>
									{t.source === "mine" && (
										<span className="ts-view-mine" title="Your own view">
											<Icon name="user" size={12} />
										</span>
									)}
								</>
							);
							return (
								<div key={t.id} className={`ts-view-tab${active ? " is-active" : ""}`}>
									{i === 0 ? (
										<Link to="/a/$app/t/$type" params={{ app: appId, type: type.key }} className={`ts-tab${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
											{body}
										</Link>
									) : (
										<Link to="/a/$app/v/$view" params={{ app: appId, view: t.id }} className={`ts-tab${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
											{body}
										</Link>
									)}
									{active && (
										<button
											type="button"
											className="ts-icon-btn ts-view-tab-menu"
											aria-label={`${t.name} view actions`}
											aria-haspopup="menu"
											onClick={(e) => {
												const r = e.currentTarget.getBoundingClientRect();
												tabMenu.open({ x: r.left, y: r.bottom + 2 }, menu.map((it) => ({ label: it.label, icon: it.icon, danger: it.danger, onSelect: it.run })), `${t.name} view actions`);
											}}
										>
											<Icon name="ellipsis" size={14} />
										</button>
									)}
								</div>
							);
						})}
					</nav>
					<Menu label="New view" className="ts-icon-btn ts-view-add" button={<Icon name="plus" size={14} />}>
						{(close) =>
							menuItems(
								[
									{ label: "New view for me", icon: "user", run: () => setDialog({ kind: "new-mine" }) },
									...(canDraft ? [{ label: "New view for everyone", icon: "users", run: () => setDialog({ kind: "new-app" }) }] : []),
								],
								close,
							)
						}
					</Menu>
				</div>
			)}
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
					<button type="button" className="ts-btn is-compact" aria-label={`Search ${(type ? plural : current.name).toLowerCase()}`} title="Search (Ctrl+F)" onClick={() => setSearchOpen(true)}>
						<Icon name="search" size={14} />
					</button>
				) : (
					<label className={`ts-search${squeeze >= 2 ? " is-squeezed" : ""}`}>
						<Icon name="search" size={14} className="ts-faint" />
						<input ref={searchRef} type="search" placeholder="Search" aria-label={`Search ${(type ? plural : current.name).toLowerCase()}`} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => setSearchOpen(false)} />
					</label>
				)}
				{squeeze < 4 && (
				<button
					type="button"
					className={`ts-btn${squeeze ? " is-compact" : ""}${filterOpen ? " is-active" : ""}`}
					aria-expanded={filterOpen}
					aria-controls="ts-filter-panel"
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
				<FloatingPanel id="ts-sort-panel" label="Sort" icon="arrow-down-up" count={state.def.sort.length} compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "sort"} onToggle={(on) => setPanel(on ? "sort" : null)}>
					<SortPanel def={state.def} columns={filterColumns} onDef={state.change} />
				</FloatingPanel>
				<FloatingPanel id="ts-group-panel" label="Group" icon="layers" count={state.def.group.length} compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "group"} onToggle={(on) => setPanel(on ? "group" : null)}>
					<GroupPanel def={state.def} columns={filterColumns} onDef={state.change} />
				</FloatingPanel>
				{layout !== "board" && layout !== "calendar" && (
				<FloatingPanel id="ts-columns-panel" label="Columns" icon="columns-3" compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "columns"} onToggle={(on) => setPanel(on ? "columns" : null)}>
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
				<FloatingPanel id="ts-format-panel" label="Format" icon="paintbrush" count={rulesOn} compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "format"} onToggle={(on) => setPanel(on ? "format" : null)}>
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
				<FloatingPanel id="ts-view-options" label="View" icon="sliders-horizontal" compact={squeeze >= 1} bare={squeeze >= 4} open={panel === "view"} onToggle={(on) => setPanel(on ? "view" : null)}>
					{layout === "board" && shownDef ? (
						<BoardOptions def={state.def} shown={shownDef} columns={filterColumns} data={data} onDef={state.change} />
					) : layout === "calendar" && shownDef ? (
						<CalendarOptions def={state.def} shown={shownDef} columns={filterColumns} data={data} onDef={state.change} />
					) : (
						<ViewOptions def={state.def} labelOf={(id) => result.known.get(id)?.label ?? result.columns.find((c) => c.id === id)?.label} onDef={state.change} />
					)}
				</FloatingPanel>
				{narrowed && (
					<span className="ts-view-count" aria-live="polite">
						{result.rows.length} of {result.total}
					</span>
				)}
				{state.modified && (
					<span className="ts-view-modified" title={squeeze >= 3 ? "Modified: this view has changes of yours" : undefined}>
						<span className={squeeze >= 3 ? "ts-sr-only" : undefined}>Modified</span>
						<button type="button" className="ts-link-btn" onClick={state.reset}>
							Reset
						</button>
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
					{newTypes.length === 1 ? (
						<button type="button" className={`ts-btn is-primary${newBare ? " is-compact" : ""}`} title={newBare ? `New ${newTypes[0].name.toLowerCase()}` : undefined} onClick={() => setCreating(newTypes[0])}>
							<Icon name="plus" size={14} />
							<span className={newBare ? "ts-sr-only" : undefined}>New</span>
							<span className={squeeze >= 3 ? "ts-sr-only" : undefined}> {newTypes[0].name.toLowerCase()}</span>
						</button>
					) : newTypes.length > 1 ? (
						<Menu label="New record" title={newBare ? "New" : undefined} className={`ts-btn is-primary${newBare ? " is-compact" : ""}`} align="end" button={<><Icon name="plus" size={14} />{!newBare && " New"}</>}>
							{(close) => menuItems(newTypes.map((t) => ({ label: t.name, icon: t.icon, run: () => setCreating(t) })), close)}
						</Menu>
					) : null}
				</div>
				)}
			</div>
			{layout === "gantt" && (
				<p className="ts-view-note">
					<Icon name="info" size={14} /> This is a {KIND_NAMES[state.def.kind]} view. Those come in a later round: it comes in the next steps, so for now it shows as a table.
				</p>
			)}
			{filterOpen && (
				<section id="ts-filter-panel" className="ts-filter-panel" aria-label="Filter">
					<FilterEditor filter={state.def.filters} columns={filterColumns} typeKeys={typeKeys} data={data} focusLast={focusNew} empty="No conditions: every record shows." onChange={setFilters} />
				</section>
			)}
			{layout === "calendar" && shownDef ? (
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
			) : layout === "board" && shownDef ? (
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
				highlight={runDef?.highlight}
				onFormat={(col) => setRuleEdit({ index: null, rule: newHighlightRule("highlight", col.id, { mode: "all", items: [blankCondition(col)] }) })}
				selected={selected}
				onSelect={setSelected}
				prefill={newTypes.length === 1 ? prefillFor(newTypes[0]) : undefined}
			/>
			)}
			{calc && (
				<CalcColumnDialog
					kind={calc.kind}
					column={calc.column}
					def={state.def}
					data={data}
					onClose={() => setCalc(null)}
					onSave={(col) => state.change(putColumn(state.def, col))}
				/>
			)}
			{tabMenu.menu}
			{ruleEdit && (
				<RuleDialog
					rule={ruleEdit.rule}
					isNew={ruleEdit.index === null}
					count={result.highlightCounts[ruleEdit.index ?? (previewRules?.length ?? 1) - 1] ?? 0}
					columns={filterColumns}
					shown={result.columns}
					typeKeys={typeKeys}
					data={data}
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
			{dialog && dialog.kind === "shows" && (
				<ViewShowsDialog
					init={{ types: current.def.types, place: current.def.place }}
					types={def.types}
					groups={def.groups}
					auto={(types) => viewPlace({ ...current.def, types, place: undefined }, def.types, def.groups)}
					onClose={() => setDialog(null)}
					onSave={({ types, place }) => {
						const next = (d: ViewDef): ViewDef => {
							const out = { ...d, types, place };
							if (!place) delete out.place;
							return out;
						};
						if (mine) my.change(current.id, { def: next(current.def) });
						else changeApp(current.id, (v) => ({ ...v, def: next(v.def) }));
					}}
				/>
			)}
			{dialog && dialog.kind !== "shows" && (
				<ViewNameDialog
					{...nameDialog(dialog.kind, current, allViews)}
					onClose={() => setDialog(null)}
					onSave={({ name, icon }) => {
						const k = dialog.kind;
						if (k === "rename") {
							if (mine) my.change(current.id, { name, icon: icon || null });
							else
								changeApp(current.id, (v) => {
									const out: AppView = { ...v, name, icon };
									if (!icon) delete out.icon;
									return out;
								});
						} else if (k === "new-mine") void makeMine(name, icon, blank());
						else if (k === "new-app") makeApp(name, icon, blank());
						else if (k === "save-mine" || k === "copy-mine") {
							void makeMine(name, icon, state.def);
							if (k === "save-mine") state.reset();
						} else if (k === "save-app" || k === "copy-app") {
							makeApp(name, icon, state.def);
							if (k === "save-app" && !mine) state.reset();
						}
					}}
				/>
			)}
		</div>
	);
}

/**
 * A toolbar button with a panel floating under it; a click elsewhere or Escape closes it. `compact`: the button
 * shows only its icon (and count); `bare`: no button (the toolbar's ⋯ menu opens it), the panel at the bar's end.
 */
function FloatingPanel({ id, label, icon, count = 0, compact, bare, open, onToggle, children }: { id: string; label: string; icon: string; count?: number; compact?: boolean; bare?: boolean; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	const panelRef = useRef<HTMLElement>(null);
	useDismiss(ref, () => open && onToggle(false));
	// It opens under its button, leftwards instead when it would run off the window's right edge.
	const [toLeft, setToLeft] = useState(false);
	useLayoutEffect(() => {
		if (!open) return setToLeft(false);
		const wrap = ref.current?.getBoundingClientRect();
		const panel = panelRef.current;
		if (wrap && panel) setToLeft(wrap.left + panel.offsetWidth > window.innerWidth - 8);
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
				<section id={id} ref={panelRef} className={`ts-columns-panel${toLeft || bare ? " is-end" : ""}`} aria-label={label}>
					{children}
				</section>
			)}
		</div>
	);
}

/** The name dialog's title, starting values, note and button for each use. */
function nameDialog(kind: Exclude<NonNullable<Dialog>["kind"], "shows">, v: ShownView, all: { name: string }[]) {
	const icon = v.icon ?? "";
	const copy = { name: freeViewName(v.name, all), icon };
	switch (kind) {
		case "rename":
			return { title: "Rename the view", init: { name: v.name, icon }, action: "Rename" };
		case "new-mine":
			return { title: "New view for you", init: { name: freeViewName("New view", all), icon: "" }, note: "It's yours: only you see it.", action: "Create" };
		case "new-app":
			return { title: "New view for everyone", init: { name: freeViewName("New view", all), icon: "" }, note: "It's added to the draft: everyone sees it once you publish.", action: "Create" };
		case "save-mine":
		case "copy-mine":
			return { title: kind === "save-mine" ? "Save as my view" : "Duplicate as my view", init: copy, note: "It's yours: only you see it.", action: "Save" };
		default:
			return { title: kind === "save-app" ? "Save to the app as a new view" : "Duplicate in the app", init: copy, note: "It's added to the draft: everyone sees it once you publish.", action: "Save" };
	}
}
