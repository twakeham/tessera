/**
 * The Layout tab: a palette (the type's fields, the record's properties and layout pieces), a canvas laid out like the
 * record page (with a sample record's values), and the selected part's settings. Click a palette item to add it (into
 * the selected frame, tab or columns, or after the selection). On the canvas: ↑/↓ move between parts, Alt+↑/↓ moves
 * one, Delete removes it, the ⋯ button or a right-click has the rest. Changes go into the draft (Ctrl+Z undoes them).
 */
import { whenParts, type LayoutWhen } from "@tessera/core/formLayout";
import {
	addTab,
	allLists,
	blankNode,
	canHold,
	childPath,
	fieldSlots,
	insertionPoint,
	insertNode,
	layoutFromFields,
	listItems,
	listKey,
	moveBy,
	moveNode,
	moveTab,
	nodeAt,
	normaliseLayout,
	parentList,
	placeableKeys,
	placeOf,
	readableOn,
	removeNode,
	removeTab,
	sameList,
	slotHelp,
	slotLabel,
	slotProblems,
	tabsOnPath,
	ungroupFrame,
	updateNode,
	updateTab,
	type FormLayout,
	type LayoutList,
	type LayoutNode,
	type LayoutPath,
	type LayoutTab,
	type LayoutTabs,
} from "@tessera/core/formLayout";
import { conditionProblems, todayDays, whenText, type WhenContext } from "@tessera/core/formConditions";
import { isoDateAdapter } from "@tessera/core/dates";
import { COMMON_KEYS, type EntityTypeDef } from "@tessera/core/types";
import { fieldColumn, type ViewRow } from "@tessera/core/views";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { Draft } from "../../../lib/draft";
import { issuesOf } from "../../../lib/draft";
import type { AppData } from "../../../lib/records";
import { Icon } from "../../Icon";
import { usePopupMenu, type PopupItem } from "../../PopupMenu";
import { RecordForm, recordCells, whenChecker, type FormEnv } from "../../record/RecordForm";
import { KIND_INFO } from "../fieldPanes";
import { Segmented } from "../fieldControls";
import { WhenEditor } from "../WhenEditor";
import { ABOUT, BUILTIN_INFO, COMPONENTS, isWithin, pk, plural, PROPERTIES, TABS_ICON, type TabRef } from "./common";
import { LayoutSettings, type DesignerEnv } from "./LayoutSettings";

const EMPTY: FormLayout = { items: [] };

export function LayoutDesigner({ type, typeIndex, draft, data, onEditField }: { type: EntityTypeDef; typeIndex: number; draft: Draft; data?: AppData; onEditField: (key: string) => void }) {
	const raw = type.form?.layout;
	const layout = useMemo(() => (raw ? normaliseLayout(raw) : null), [raw]);
	const base = layout ?? EMPTY;
	const def = draft.design.definition;

	/** the selected part, or the selected tab (one or the other) */
	const [sel, setSel] = useState<LayoutPath | null>(null);
	const [selTab, setSelTab] = useState<TabRef | null>(null);
	/** each tab group's open tab on the canvas, by the group's path */
	const [openTabs, setOpenTabs] = useState<Record<string, number>>({});
	const [mode, setMode] = useState<"design" | "preview">("design");
	const [sampleId, setSampleId] = useState<string | null>(null);
	const canvasRef = useRef<HTMLDivElement>(null);
	/** a selector to focus after the next render */
	const focusNext = useRef<string | null>(null);
	const popup = usePopupMenu();

	const selected = sel ? nodeAt(base, sel) : null;
	const selGroup = selTab ? nodeAt(base, selTab.group) : null;
	const selTabDef = selGroup?.kind === "tabs" ? selGroup.tabs[selTab!.tab] : undefined;
	// Undo, or a change elsewhere, can take the selection away.
	useEffect(() => {
		if (sel && !selected) setSel(null);
		if (selTab && !selTabDef) setSelTab(null);
	}, [sel, selected, selTab, selTabDef]);
	useEffect(() => {
		const q = focusNext.current;
		if (!q) return;
		focusNext.current = null;
		const el = canvasRef.current?.querySelector<HTMLElement>(q);
		el?.focus({ preventScroll: true });
		el?.scrollIntoView({ block: "nearest" });
	});
	const nodeSel = (p: LayoutPath) => `[data-ld-path="${pk(p)}"]`;
	const tabSel = (t: TabRef) => `[data-ld-tabhead="${pk(t.group)}:${t.tab}"]`;
	const openTab = (g: LayoutPath) => openTabs[pk(g)] ?? 0;
	const selectNode = (p: LayoutPath | null) => {
		setSel(p);
		setSelTab(null);
	};
	const selectTab = (t: TabRef) => {
		setSelTab(t);
		setSel(null);
		setOpenTabs((o) => ({ ...o, [pk(t.group)]: t.tab }));
	};
	/** open the tabs a part is inside, so it's on the canvas */
	const reveal = (l: FormLayout, p: LayoutPath) => {
		const ts = tabsOnPath(l, p);
		if (ts.length) setOpenTabs((o) => ({ ...o, ...Object.fromEntries(ts.map((t) => [t.group, t.tab])) }));
	};

	// ---- changes, into the draft
	type CommitOpts = { select?: LayoutPath | null; tab?: TabRef; focus?: boolean; tag?: string };
	/** Change the layout (null: no custom layout). `tag`: repeated edits of one box are one undo step. */
	const commit = (rawNext: FormLayout | null, opts: CommitOpts = {}) => {
		// Saved tidied, as it's read back.
		const next = rawNext ? normaliseLayout(rawNext) : null;
		if (JSON.stringify(next) !== JSON.stringify(layout))
			draft.change((d) => {
				const t = d.definition.types[typeIndex];
				const form = { ...(t.form ?? {}) };
				if (next) form.layout = next;
				else delete form.layout;
				if (Object.keys(form).length) t.form = form;
				else delete t.form;
			}, opts.tag && `layout:${type.key}:${opts.tag}`);
		if (opts.tab) {
			selectTab(opts.tab);
			if (opts.focus) focusNext.current = tabSel(opts.tab);
		} else if (opts.select !== undefined) {
			selectNode(opts.select);
			if (opts.select && next) reveal(next, opts.select);
			if (opts.focus && opts.select) focusNext.current = nodeSel(opts.select);
		}
	};

	// ---- what's placed
	const fieldOf = (k: string) => type.fields.find((f) => f.key === k);
	const placeable = placeableKeys(type).filter((k) => fieldOf(k) || BUILTIN_INFO[k]);
	const placedAt = new Map<string, LayoutPath>();
	for (const s of fieldSlots(base)) if (!placedAt.has(s.field.key)) placedAt.set(s.field.key, s.path);
	const problems = slotProblems(base, type);
	const labelOf = (k: string) => {
		const f = fieldOf(k);
		return f ? f.label || f.key : (BUILTIN_INFO[k]?.label ?? k);
	};
	const iconOf = (k: string) => {
		const f = fieldOf(k);
		return f ? KIND_INFO[f.kind].icon : (BUILTIN_INFO[k]?.icon ?? "circle-help");
	};
	const kindOf = (k: string) => {
		const f = fieldOf(k);
		return f ? KIND_INFO[f.kind].label : (BUILTIN_INFO[k]?.kind ?? "");
	};
	const descOf = (k: string) => fieldOf(k)?.description?.trim() || BUILTIN_INFO[k]?.desc || "";
	const notPlaced = placeable.filter((k) => !placedAt.has(k));
	const unplacedFields = type.fields.filter((f) => f.key && !placedAt.has(f.key)).map((f) => f.key);

	// ---- "show only when"
	const whenCtx: WhenContext = { types: def.types, groups: def.groups, dates: data?.ctx.dates ?? isoDateAdapter, today: data?.ctx.today ?? todayDays() };
	const whenSummary = (w: LayoutWhen) => whenText(w, type, whenCtx);
	const whenBroken = (w: LayoutWhen) => conditionProblems(w, type, whenCtx).some((p) => !p.incomplete);
	const whenBadge = (w: LayoutWhen | undefined) =>
		w && whenParts(w).items.length ? (
			<span className={`ts-ld-badge is-when${whenBroken(w) ? " is-broken" : ""}`} title={`Shown only when ${whenSummary(w)}`}>
				<Icon name="eye" size={12} />
				<span className="ts-ld-when-text">{whenSummary(w)}</span>
			</span>
		) : null;
	const whenEditor = (w: LayoutWhen | undefined, set: (w: LayoutWhen | undefined, tag: string) => void, tag: string) => (
		<WhenEditor when={w} type={type} types={def.types} groups={def.groups} data={data} lead="Show only when" addText="Show only when…" onChange={(next) => set(next, tag)} />
	);

	// ---- edits
	const where = (node: LayoutNode) => insertionPoint(base, selTab ? selTab.group : sel, node, (g) => (selTab && pk(selTab.group) === pk(g) ? selTab.tab : openTab(g)));
	const add = (node: LayoutNode, at?: { list: LayoutList; index: number }) => {
		const w = at ?? where(node);
		const next = insertNode(base, w.list, w.index, node);
		if (next) commit(next, { select: childPath(w.list, Math.min(w.index, listItems(base, w.list).length)), focus: true });
	};
	const remove = (path: LayoutPath) => {
		const next = removeNode(base, path);
		const { list, index } = parentList(base, path);
		const left = listItems(next, list).length;
		const after = left ? childPath(list, Math.min(index, left - 1)) : list.at.length ? list.at : null;
		commit(next, { select: after, focus: !!after });
	};
	const move = (path: LayoutPath, to: LayoutList, index: number) => {
		const r = moveNode(base, path, to, index);
		if (r) commit(r.layout, { select: r.path, focus: true });
	};
	const change = (path: LayoutPath, fn: (n: LayoutNode) => LayoutNode, tag?: string) => commit(updateNode(base, path, fn), { tag });
	const changeTab = (t: TabRef, fn: (x: LayoutTab) => LayoutTab, tag?: string) => commit(updateTab(base, t.group, t.tab, fn), { tag });
	/** a tab group replaced by its tabs' contents, in order */
	const ungroupTabs = (group: LayoutPath): FormLayout => {
		const g = nodeAt(base, group);
		let l = base;
		if (g?.kind === "tabs") for (let t = g.tabs.length - 1; t >= 0; t--) l = removeTab(l, group, t, true);
		return l;
	};
	const dropTab = (t: TabRef, keep: boolean) => {
		const g = nodeAt(base, t.group) as LayoutTabs;
		const next = removeTab(base, t.group, t.tab, keep);
		if (g.tabs.length > 1) commit(next, { tab: { group: t.group, tab: Math.min(t.tab, g.tabs.length - 2) }, focus: true });
		else commit(next, { select: null });
	};
	const shiftTab = (t: TabRef, to: { group: LayoutPath; index: number }) => {
		const r = moveTab(base, t, to);
		if (r) commit(r.layout, { tab: { group: r.group, tab: r.tab }, focus: true });
	};

	// ---- menus
	/** e.g. Tab “Main” › “Overview” › column 2 */
	const crumbs = (list: LayoutList): string[] => {
		if (!list.at.length) return [];
		const o = nodeAt(base, list.at);
		const up = crumbs(parentList(base, list.at).list);
		if (o?.kind === "frame") return [...up, o.caption ? `“${o.caption}”` : "frame"];
		if (o?.kind === "tabs") return [...up, `tab “${o.tabs[list.slot!]?.caption}”`];
		return [...up, `column ${(list.slot ?? 0) + 1}`];
	};
	const listLabel = (l: LayoutList) => {
		const c = crumbs(l).join(" › ");
		return c ? c.charAt(0).toUpperCase() + c.slice(1) : "Top level";
	};
	const tabGroups = base.items.flatMap((n, i) => (n.kind === "tabs" ? [i] : []));
	const pickField = (at: { x: number; y: number }, place: (key: string) => void) =>
		popup.open(
			at,
			notPlaced.map((k) => ({ label: labelOf(k), icon: iconOf(k), onSelect: () => place(k) })),
			"Add a field",
		);

	const nodeItems = (path: LayoutPath, at: { x: number; y: number }): PopupItem[] => {
		const node = nodeAt(base, path);
		if (!node) return [];
		const { list, index } = parentList(base, path);
		const count = listItems(base, list).length;
		const items: PopupItem[] = [
			{ label: "Move up", icon: "arrow-up", disabled: index === 0, onSelect: () => move(path, list, index - 1) },
			{ label: "Move down", icon: "arrow-down", disabled: index >= count - 1, onSelect: () => move(path, list, index + 2) },
		];
		const targets = allLists(base).filter((l) => !sameList(l, list) && !isWithin(l.at, path) && canHold(base, l, node));
		if (targets.length) items.push("separator", ...targets.map((l): PopupItem => ({ label: `Move to ${listLabel(l)}`, icon: "corner-down-right", onSelect: () => move(path, l, listItems(base, l).length) })));
		if ((node.kind === "frame" || node.kind === "columns" || node.kind === "tabs") && notPlaced.length)
			items.push("separator", {
				label: "Add field here…",
				icon: "plus",
				onSelect: () =>
					pickField(at, (k) => {
						const f: LayoutNode = { kind: "field", key: k };
						add(f, insertionPoint(base, path, f, openTab));
					}),
			});
		items.push("separator");
		if (node.kind === "frame") {
			const kept = ungroupFrame(base, path);
			items.push(
				{ label: "Remove frame, keep its contents", icon: "ungroup", disabled: !kept, onSelect: () => kept && commit(kept, { select: node.items.length ? path : null, focus: node.items.length > 0 }) },
				{ label: "Remove frame and its contents", icon: "trash-2", danger: true, onSelect: () => remove(path) },
			);
		} else if (node.kind === "tabs")
			items.push(
				{ label: "Remove tabs, keep their contents", icon: "ungroup", onSelect: () => commit(ungroupTabs(path), { select: null }) },
				{ label: "Remove tabs and their contents", icon: "trash-2", danger: true, onSelect: () => remove(path) },
			);
		else items.push({ label: node.kind === "field" ? "Remove from layout" : "Remove", icon: "trash-2", danger: true, onSelect: () => remove(path) });
		return items;
	};
	const tabItems = (t: TabRef, at: { x: number; y: number }): PopupItem[] => {
		const g = nodeAt(base, t.group) as LayoutTabs;
		const items: PopupItem[] = [
			{ label: "Move left", icon: "arrow-left", disabled: t.tab === 0, onSelect: () => shiftTab(t, { group: t.group, index: t.tab - 1 }) },
			{ label: "Move right", icon: "arrow-right", disabled: t.tab >= g.tabs.length - 1, onSelect: () => shiftTab(t, { group: t.group, index: t.tab + 2 }) },
		];
		const others = tabGroups.filter((i) => i !== t.group[0]);
		if (others.length)
			items.push(
				"separator",
				...others.map((i): PopupItem => ({ label: `Move to tab group ${tabGroups.indexOf(i) + 1}`, icon: "corner-down-right", onSelect: () => shiftTab(t, { group: [i], index: (nodeAt(base, [i]) as LayoutTabs).tabs.length }) })),
			);
		if (notPlaced.length) items.push("separator", { label: "Add field here…", icon: "plus", onSelect: () => pickField(at, (k) => add({ kind: "field", key: k }, { list: { at: t.group, slot: t.tab }, index: listItems(base, { at: t.group, slot: t.tab }).length })) });
		items.push("separator", { label: "Remove tab, keep its contents", icon: "ungroup", onSelect: () => dropTab(t, true) }, { label: "Remove tab and its contents", icon: "trash-2", danger: true, onSelect: () => dropTab(t, false) });
		return items;
	};
	const openNodeMenu = (path: LayoutPath, at: { x: number; y: number }) => popup.open(at, nodeItems(path, at), "Layout part");
	const openTabMenu = (t: TabRef, at: { x: number; y: number }) => popup.open(at, tabItems(t, at), "Tab");
	const below = (el: Element) => {
		const r = el.getBoundingClientRect();
		return { x: r.left, y: r.bottom + 4 };
	};

	// ---- keyboard
	const onNodeKey = (e: KeyboardEvent<HTMLElement>, path: LayoutPath) => {
		if (e.target !== e.currentTarget) return;
		const stop = () => {
			e.preventDefault();
			e.stopPropagation();
		};
		if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
			stop();
			const r = moveBy(base, path, e.key === "ArrowUp" ? -1 : 1);
			if (r) commit(r.layout, { select: r.path, focus: true });
		} else if (!e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
			stop();
			const all = [...(canvasRef.current?.querySelectorAll<HTMLElement>("[data-ld-path]") ?? [])];
			all[all.indexOf(e.currentTarget) + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
		} else if (e.key === "Delete" || e.key === "Backspace") {
			stop();
			remove(path);
		} else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
			stop();
			const r = e.currentTarget.getBoundingClientRect();
			openNodeMenu(path, { x: r.left + 16, y: r.top + 24 });
		} else if (e.key === "Escape") {
			e.stopPropagation();
			selectNode(null);
			e.currentTarget.blur();
		}
	};
	const onTabKey = (e: KeyboardEvent<HTMLElement>, t: TabRef, count: number) => {
		const stop = () => {
			e.preventDefault();
			e.stopPropagation();
		};
		if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
			stop();
			const d = e.key === "ArrowLeft" ? -1 : 1;
			if (e.altKey) {
				const to = t.tab + d;
				if (to >= 0 && to < count) shiftTab(t, { group: t.group, index: d > 0 ? to + 1 : to });
				return;
			}
			const next = { group: t.group, tab: (t.tab + d + count) % count };
			selectTab(next);
			focusNext.current = tabSel(next);
		} else if (e.key === "Delete" || e.key === "Backspace") {
			stop();
			dropTab(t, true);
		} else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
			stop();
			openTabMenu(t, below(e.currentTarget));
		}
	};

	// ---- sample record
	const samples = useMemo(() => (data?.rows ?? []).filter((r) => r.type.key === type.key).sort((a, b) => a.name.localeCompare(b.name)), [data, type.key]);
	const sample: ViewRow | undefined = samples.find((r) => r.path === sampleId) ?? samples[0];
	const sampleCells = useMemo(() => (sample && data ? recordCells(sample, data) : null), [sample, data]);
	const sampleText = (k: string): string => {
		if (!sample) return "";
		if (k === "@name") return sample.name;
		if (k === "@type" || k === "@type-subtitle") return [type.name, k === "@type-subtitle" ? sample.subtitle : ""].filter(Boolean).join(" · ");
		if (k === "@subtitle") return sample.subtitle ?? "";
		if (k === "@created") return sample.ctime ? new Date(sample.ctime).toLocaleString() : "";
		if (k === "@modified") return sample.mtime ? new Date(sample.mtime).toLocaleString() : "";
		const id = k === COMMON_KEYS.status || k === COMMON_KEYS.tags ? k : fieldColumn(k).id;
		const cell = sampleCells?.cells[id];
		return typeof cell?.value === "boolean" ? (cell.value ? "Yes" : "No") : (cell?.text ?? "");
	};

	// ---- canvas
	const isSel = (p: LayoutPath) => !!sel && pk(sel) === pk(p);
	const nodeProps = (path: LayoutPath, node: LayoutNode, cls: string, label: string) => ({
		"data-ld-path": pk(path),
		"data-kind": node.kind,
		tabIndex: 0,
		role: "group",
		"aria-label": label,
		className: `ts-ld-node ${cls}${isSel(path) ? " is-selected" : ""}`,
		"aria-current": isSel(path) ? ("true" as const) : undefined,
		onFocus: (e: React.FocusEvent) => {
			e.stopPropagation();
			if (e.target === e.currentTarget) selectNode(path);
		},
		onClick: (e: MouseEvent) => {
			e.stopPropagation();
			selectNode(path);
		},
		onContextMenu: (e: MouseEvent) => {
			e.preventDefault();
			e.stopPropagation();
			selectNode(path);
			openNodeMenu(path, { x: e.clientX, y: e.clientY });
		},
		onKeyDown: (e: KeyboardEvent<HTMLElement>) => onNodeKey(e, path),
	});
	const more = (path: LayoutPath, label: string) => (
		<button
			type="button"
			className="ts-icon-btn ts-ld-more"
			aria-label={`${label}: options`}
			tabIndex={-1}
			onClick={(e) => {
				e.stopPropagation();
				selectNode(path);
				openNodeMenu(path, below(e.currentTarget));
			}}
		>
			<Icon name="ellipsis" size={14} />
		</button>
	);
	const renderList = (list: LayoutList, nodes: LayoutNode[], cls: string, empty: string) => (
		<div className={`ts-ld-list ${cls}`} data-ld-list={listKey(list)}>
			{nodes.map((n, i) => renderNode(n, childPath(list, i)))}
			{!nodes.length && <div className="ts-ld-empty">{empty}</div>}
		</div>
	);

	const renderNode = (n: LayoutNode, path: LayoutPath): ReactNode => {
		const key = pk(path);
		switch (n.kind) {
			case "field": {
				const f = fieldOf(n.key);
				const problem = problems.get(key);
				const label = n.caption || labelOf(n.key);
				const pos = slotLabel(n);
				const help = slotHelp(n, descOf(n.key));
				const value = problem ? "" : sampleText(n.key);
				return (
					<div key={key} {...nodeProps(path, n, `ts-ld-field is-label-${pos}${problem ? " has-problem" : ""}`, label)} title={problem}>
						<span className="ts-ld-label">
							<Icon name={problem ? "triangle-alert" : iconOf(n.key)} size={14} />
							<span className="ts-ld-label-text">{label}</span>
							{f?.required && <span className="ts-ld-required">*</span>}
							{pos === "hidden" && <Icon name="eye-off" size={12} className="ts-ld-flag" />}
							{n.readOnly && <Icon name="lock" size={12} className="ts-ld-flag" />}
						</span>
						{n.when && <span className="ts-ld-field-when">{whenBadge(n.when)}</span>}
						<span className={`ts-ld-control${value ? " has-value" : ""}`} style={n.rows ? { minHeight: `${Math.min(n.rows, 6) * 1.1 + 0.6}em` } : undefined}>
							{problem ?? (value || n.placeholder || (n.rows ? `${kindOf(n.key)} · ${n.rows} lines` : kindOf(n.key)))}
						</span>
						{help && <span className="ts-ld-help">{help}</span>}
						{more(path, label)}
					</div>
				);
			}
			case "heading":
			case "text":
				return (
					<div key={key} {...nodeProps(path, n, `ts-ld-${n.kind}`, n.kind === "heading" ? "Heading" : "Text")}>
						<span className="ts-ld-textval">{n.text || <span className="ts-faint">{n.kind === "heading" ? "Empty heading" : "Empty text"}</span>}</span>
						{more(path, n.kind === "heading" ? "Heading" : "Text")}
					</div>
				);
			case "columns": {
				const inner = placeOf(base, { at: path, slot: 0 }) === "inner-column";
				return (
					<div key={key} {...nodeProps(path, n, "ts-ld-columns", `${n.columns.length} columns`)}>
						<div className="ts-ld-head">
							<Icon name={`columns-${n.columns.length}`} size={14} />
							<span className="ts-ld-head-text">{n.columns.length} columns</span>
							{n.widths && <span className="ts-ld-badge">{n.widths.join(" : ")}</span>}
							{more(path, "Columns")}
						</div>
						<div className="ts-ld-grid" style={{ gridTemplateColumns: n.columns.map((_, ci) => `minmax(0, ${n.widths?.[ci] ?? 1}fr)`).join(" ") }}>
							{n.columns.map((col, ci) => <div key={ci}>{renderList({ at: path, slot: ci }, col, "ts-ld-column", inner ? "Fields go here" : "Fields or frames go here")}</div>)}
						</div>
					</div>
				);
			}
			case "frame": {
				const colour = n.color ?? (n.header ? "type" : undefined);
				const accent = colour ? (colour === "type" ? type.color : colour) : undefined;
				const style = {
					...(accent ? { "--ts-accent": accent } : {}),
					...(n.header && accent ? (n.header === "solid" ? { "--ts-bar": accent, "--ts-bar-text": readableOn(accent) } : { "--ts-bar": `color-mix(in srgb, ${accent} 16%, transparent)` }) : {}),
				} as CSSProperties;
				return (
					<section key={key} {...nodeProps(path, n, `ts-ld-frame${n.style ? ` is-${n.style}` : ""}${n.color ? " has-accent" : ""}${n.header ? " has-header" : ""}`, n.caption ? `Frame ${n.caption}` : "Frame")} style={style}>
						<div className="ts-ld-head">
							{n.collapsible && <Icon name={n.collapsed ? "chevron-right" : "chevron-down"} size={14} />}
							{n.icon && <Icon name={n.icon} size={14} />}
							<span className="ts-ld-caption">{n.caption || <span className="ts-faint">No caption</span>}</span>
							{whenBadge(n.when)}
							{more(path, n.caption || "Frame")}
						</div>
						{renderList({ at: path }, n.items, "ts-ld-rows", "Fields, columns or text go here")}
					</section>
				);
			}
			case "tabs": {
				const cur = Math.min(openTab(path), n.tabs.length - 1);
				return (
					<div key={key} {...nodeProps(path, n, "ts-ld-tabs", "Tabs")}>
						<div className="ts-ld-head">
							<Icon name={TABS_ICON} size={14} />
							<span className="ts-ld-head-text">Tabs</span>
							{more(path, "Tabs")}
						</div>
						<div className="ts-ld-strip" data-ld-strip={key} role="tablist" aria-label="Tabs">
							{n.tabs.map((t, ti) => {
								const ref = { group: path, tab: ti };
								const isSelTab = !!selTab && pk(selTab.group) === key && selTab.tab === ti;
								return (
									<button
										key={ti}
										type="button"
										role="tab"
										aria-selected={ti === cur}
										tabIndex={ti === cur ? 0 : -1}
										data-ld-tabhead={`${key}:${ti}`}
										className={`ts-ld-tabhead${ti === cur ? " is-open" : ""}${isSelTab ? " is-selected" : ""}`}
										onClick={(e) => {
											e.stopPropagation();
											selectTab(ref);
										}}
										onFocus={(e) => e.stopPropagation()}
										onKeyDown={(e) => onTabKey(e, ref, n.tabs.length)}
										onContextMenu={(e) => {
											e.preventDefault();
											e.stopPropagation();
											selectTab(ref);
											openTabMenu(ref, { x: e.clientX, y: e.clientY });
										}}
									>
										{t.icon && <Icon name={t.icon} size={14} />}
										<span>{t.caption}</span>
										{t.when && (
											<span className="ts-ld-tab-when" title={`Shown only when ${whenSummary(t.when)}`}>
												<Icon name="eye" size={12} />
											</span>
										)}
									</button>
								);
							})}
							<button
								type="button"
								className="ts-icon-btn ts-ld-addtab"
								aria-label="Add a tab"
								onClick={(e) => {
									e.stopPropagation();
									commit(addTab(base, path), { tab: { group: path, tab: n.tabs.length }, focus: true });
								}}
							>
								<Icon name="plus" size={14} />
							</button>
						</div>
						{renderList({ at: path, slot: cur }, n.tabs[cur].items, "ts-ld-tabbody", "Fields, frames or columns go here")}
					</div>
				);
			}
		}
	};

	// ---- palette
	const paletteItem = (k: string) => {
		const at = placedAt.get(k);
		return (
			<button
				key={k}
				type="button"
				className={`ts-ld-pal-item${at ? " is-placed" : ""}`}
				data-key={k}
				title={at ? "Placed: click to find it" : "Click to add it"}
				aria-label={at ? `${labelOf(k)} (placed)` : `Add ${labelOf(k)}`}
				onClick={() => {
					if (at) {
						selectNode(at);
						reveal(base, at);
						focusNext.current = nodeSel(at);
						setOpenTabs((o) => ({ ...o }));
					} else add({ kind: "field", key: k });
				}}
			>
				<Icon name={iconOf(k)} size={14} />
				<span className="ts-ld-pal-label">{labelOf(k)}</span>
				{fieldOf(k)?.required && <span className="ts-ld-required">*</span>}
				{at && <Icon name="check" size={13} className="ts-ld-pal-check" />}
			</button>
		);
	};
	const properties = Object.keys(PROPERTIES).filter((k) => placeable.includes(k));
	const about = Object.keys(ABOUT).filter((k) => placeable.includes(k));
	const fieldsLeft = notPlaced.filter((k) => fieldOf(k)).length;

	const env: DesignerEnv = {
		type,
		base,
		layout,
		sel,
		selTab,
		selected,
		selTabDef,
		problems,
		unplacedFields,
		commit,
		change,
		changeTab,
		remove,
		dropTab,
		shiftTab,
		ungroupTabs,
		selectTab,
		addTab: (g) => commit(addTab(base, g), { tab: { group: g, tab: (nodeAt(base, g) as LayoutTabs).tabs.length }, focus: true }),
		labelOf,
		iconOf,
		descOf,
		fieldOf,
		whenEditor,
		onEditField,
	};
	const typeIssues = issuesOf(draft.design)
		.filter((i) => i.at === `type:${type.key}:form:layout`)
		.map((i) => i.message.replace(/^[^:]*: /, ""));
	const frames = (() => {
		let n = 0;
		const walk = (nodes: LayoutNode[]) =>
			nodes.forEach((x) => {
				if (x.kind === "frame") {
					n++;
					walk(x.items);
				} else if (x.kind === "columns") x.columns.forEach(walk);
				else if (x.kind === "tabs") x.tabs.forEach((t) => walk(t.items));
			});
		walk(base.items);
		return n;
	})();

	return (
		<div className="ts-ld">
			<aside className="ts-ld-palette" aria-label="Add to the layout">
				<section className="ts-ld-pal-section">
					<h3>
						Fields <span className="ts-faint">{type.fields.length ? (fieldsLeft ? `${fieldsLeft} not placed` : "all placed") : ""}</span>
					</h3>
					{type.fields.length ? type.fields.filter((f) => f.key).map((f) => paletteItem(f.key)) : <p className="ts-faint">No fields yet.</p>}
				</section>
				<section className="ts-ld-pal-section">
					<h3>Record</h3>
					{properties.map(paletteItem)}
				</section>
				<section className="ts-ld-pal-section">
					<h3>About the record</h3>
					{about.map(paletteItem)}
				</section>
				<section className="ts-ld-pal-section">
					<h3>Layout</h3>
					{COMPONENTS.map((c) => (
						<button key={c.kind} type="button" className="ts-ld-pal-item is-component" data-component={c.kind} title={`${c.desc}. Click to add it.`} aria-label={`Add ${c.label.toLowerCase()}`} onClick={() => add(blankNode(c.kind))}>
							<Icon name={c.icon} size={14} />
							<span className="ts-ld-pal-label">{c.label}</span>
						</button>
					))}
				</section>
			</aside>

			<div className="ts-ld-main">
				<div className="ts-ld-toolbar">
					<Segmented
						label="Show"
						value={mode}
						options={[
							{ value: "design", label: "Design" },
							{ value: "preview", label: "Preview" },
						]}
						onChange={setMode}
					/>
					{samples.length > 0 && (
						<select className="ts-input ts-ld-sample" aria-label="Sample record" value={sample?.path ?? ""} onChange={(e) => setSampleId(e.target.value)}>
							{samples.map((r) => (
								<option key={r.path} value={r.path}>
									{r.name}
								</option>
							))}
						</select>
					)}
					<span className="ts-faint ts-ld-toolbar-note">{layout ? `${plural(frames, "frame")}, ${plural(placedAt.size, "item")} placed` : "No custom layout"}</span>
					<span className="ts-spacer" />
					<button type="button" className="ts-btn is-small" onClick={() => commit(layoutFromFields(type), { select: null })}>
						<Icon name="list-restart" size={14} /> {layout ? "Start again from fields" : "Start from fields"}
					</button>
					{layout && (
						<button type="button" className="ts-btn is-small" onClick={() => commit(null, { select: null })}>
							<Icon name="rotate-ccw" size={14} /> Reset
						</button>
					)}
				</div>
				{typeIssues.map((m, i) => (
					<div key={i} className="ts-cell-problem is-error" role="alert">
						{m}
					</div>
				))}
				{mode === "preview" ? (
					<Preview type={type} sample={sample} data={data} layout={layout} />
				) : (
					<div
						ref={canvasRef}
						className="ts-ld-canvas ts-ld-list"
						data-ld-list={listKey({ at: [] })}
						role="region"
						aria-label="Layout"
						onClick={(e) => {
							if (e.target === e.currentTarget) selectNode(null);
						}}
					>
						{base.items.map((n, i) => renderNode(n, [i]))}
						{!layout && (
							<div className="ts-ld-start">
								<p>No custom layout: a record's page lists every field in field order.</p>
								<p className="ts-faint">Add fields and frames from the palette, or start from the fields.</p>
								<div className="ts-inline">
									<button type="button" className="ts-btn is-primary" onClick={() => commit(layoutFromFields(type), { select: null })}>
										Start from fields
									</button>
									<button type="button" className="ts-btn" onClick={() => add(blankNode("frame"))}>
										Start with an empty frame
									</button>
								</div>
							</div>
						)}
						{layout && !layout.hideUnplaced && unplacedFields.length > 0 && (
							<div className="ts-ld-other" aria-hidden="true">
								<div className="ts-ld-other-caption">Other fields</div>
								<div className="ts-faint">{unplacedFields.map(labelOf).join(", ")}</div>
							</div>
						)}
						{layout && base.items.length === 0 && <div className="ts-ld-empty">Add fields, frames or columns from the palette</div>}
					</div>
				)}
				<div className="ts-ld-hint ts-faint">↑/↓ to move between parts · Alt+↑/↓ moves the selected part (Alt+←/→ for tabs) · Delete removes it · right-click or ⋯ for more · Ctrl+Z undoes</div>
			</div>

			<aside className="ts-ld-settings" aria-label="Selected part">
				<LayoutSettings env={env} />
			</aside>
			{popup.menu}
		</div>
	);
}

/** The form as it will look, for a sample record (read-only: nothing can be changed here). */
function Preview({ type, sample, data, layout }: { type: EntityTypeDef; sample?: ViewRow; data?: AppData; layout: FormLayout | null }) {
	const cells = useMemo(() => (sample && data ? recordCells(sample, data) : null), [sample, data]);
	if (!sample || !data || !cells) return <p className="ts-faint ts-ld-canvas">Add a {type.name.toLowerCase() || "record"} to see the preview.</p>;
	const hidden = type.form?.hideEmpty ? new Set(type.fields.filter((f) => !cells.cells[fieldColumn(f.key).id]?.text && !cells.problems.has(f.key) && f.kind !== "boolean").map((f) => f.key)) : undefined;
	const env: FormEnv = { row: sample, data, cells: cells.cells, columns: cells.columns, problems: cells.problems, editing: null, setEditing: () => {}, write: () => {}, visible: whenChecker(sample, data), hidden, readOnly: true };
	return (
		<div className="ts-ld-canvas ts-ld-preview" role="region" aria-label="Preview">
			<h2 className="ts-record-name">{sample.name}</h2>
			<RecordForm env={env} layout={layout ?? undefined} />
		</div>
	);
}
