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
	newViewId,
	nodeAt,
	normaliseLayout,
	parentList,
	parseListKey,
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
	type LayoutView,
} from "@tessera/core/formLayout";
import { conditionProblems, todayDays, whenText, type WhenContext } from "@tessera/core/formConditions";
import { isoDateAdapter } from "@tessera/core/dates";
import { clipNodes, clipOfNode, clipOfTab, clipSummary, clipText, placeNode, placeTab, planPaste, preparePaste, readClip, type LayoutClip, type PastePlan, type SavedComponent } from "@tessera/core/layoutClipboard";
import { COMMON_KEYS, type EntityTypeDef, type FieldDef } from "@tessera/core/types";
import { columnFromId, fieldColumn, filterText, resolveColumn, sourceTypes, VIEW_KIND_ICON, type ViewRow } from "@tessera/core/views";
import { viewFilterColumns } from "@tessera/core/viewFilters";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent as PointerEvent_, type ReactNode } from "react";
import type { Draft } from "../../../lib/draft";
import { issuesOf } from "../../../lib/draft";
import { useComponents } from "../../../lib/components";
import type { AppData } from "../../../lib/records";
import { Icon } from "../../Icon";
import { usePopupMenu, type PopupItem } from "../../PopupMenu";
import { useToast } from "../../Toasts";
import { CreateForm } from "../../record/CreateDialog";
import { RecordForm, recordCells, whenChecker, type FormEnv } from "../../record/RecordForm";
import { KIND_INFO } from "../fieldPanes";
import { Segmented } from "../fieldControls";
import { WhenEditor } from "../WhenEditor";
import { ABOUT, BUILTIN_INFO, COMPONENTS, isWithin, pk, plural, PROPERTIES, TABS_ICON, type TabRef } from "./common";
import { ComponentDialog, PasteDialog } from "./ClipDialogs";
import { LayoutSettings, type DesignerEnv } from "./LayoutSettings";
import { NewViewDialog, ViewPartEditor } from "./ViewPartDialogs";

const EMPTY: FormLayout = { items: [] };

type DragSource = { from: "palette"; node: LayoutNode } | { from: "saved"; id: string; node: LayoutNode } | { from: "canvas"; path: LayoutPath; node: LayoutNode } | { from: "tab"; group: LayoutPath; tab: number };
type DropTarget = { list: LayoutList; index: number } | { remove: true } | { strip: LayoutPath; index: number };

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
	const [mode, setMode] = useState<"design" | "page" | "create">("design");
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
	type CommitOpts = { select?: LayoutPath | null; tab?: TabRef; focus?: boolean; tag?: string; addFields?: FieldDef[] };
	/** Change the layout (null: no custom layout). `tag`: repeated edits of one box are one undo step. `addFields`: with fields a paste brought (one undo step with it). */
	const commit = (rawNext: FormLayout | null, opts: CommitOpts = {}) => {
		// Saved tidied, as it's read back.
		const next = rawNext ? normaliseLayout(rawNext) : null;
		if (JSON.stringify(next) !== JSON.stringify(layout) || opts.addFields?.length)
			draft.change((d) => {
				const t = d.definition.types[typeIndex];
				for (const f of opts.addFields ?? []) if (!t.fields.some((x) => x.key === f.key)) t.fields.push(structuredClone(f));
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

	// ---- copy, paste, duplicate, saved components
	const toast = useToast();
	const components = useComponents();
	const [pasting, setPasting] = useState<{ summary: string; plan: PastePlan; run: (o: { add: boolean; move: boolean }) => void } | null>(null);
	const [naming, setNaming] = useState<{ title: string; init: { name: string; icon: string }; summary: string; save: (v: { name: string; icon: string }) => void } | null>(null);
	/** a clip's keys in words: this type's fields by their labels, others by the copy's */
	const clipLabel = (clip: LayoutClip) => (k: string) => (fieldOf(k) || BUILTIN_INFO[k] ? labelOf(k) : clip.fields.find((f) => f.key === k)?.label || k);
	/** what's at a part or a tab, as a copy */
	const clipAt = (path: LayoutPath | null, t: TabRef | null): LayoutClip | null => {
		if (t) {
			const g = nodeAt(base, t.group);
			return g?.kind === "tabs" && g.tabs[t.tab] ? clipOfTab(g.tabs[t.tab], type) : null;
		}
		const n = path ? nodeAt(base, path) : null;
		return n ? clipOfNode(n, type) : null;
	};
	const selectedClip = () => clipAt(selTab ? null : sel, selTab);
	const copied = (clip: LayoutClip, cut?: () => void) => {
		cut?.();
		toast.show({ message: `${cut ? "Cut" : "Copied"}: ${clipSummary(clip, clipLabel(clip))}` });
	};
	const copy = async (clip: LayoutClip | null, cut?: () => void) => {
		if (!clip) return;
		try {
			await navigator.clipboard.writeText(clipText(clip));
		} catch {
			toast.show({ message: "Couldn't copy to the clipboard: try Ctrl+C.", tone: "error" });
			return;
		}
		copied(clip, cut);
	};
	type Anchor = { path: LayoutPath | null; tab: TabRef | null };
	/** Where a paste goes: a tab into a tab group (after the anchor's tab); anything else as a palette click would add it. */
	const pasteTarget = (clip: LayoutClip, at: { list: LayoutList; index: number } | undefined, anchor: Anchor): { group: LayoutPath; index: number } | { list: LayoutList; index: number } => {
		if (clip.tab && !at) {
			if (anchor.tab) return { group: anchor.tab.group, index: anchor.tab.tab + 1 };
			const n = anchor.path ? nodeAt(base, anchor.path) : null;
			if (n?.kind === "tabs") return { group: anchor.path!, index: n.tabs.length };
			if (anchor.path && anchor.path.length >= 2 && nodeAt(base, [anchor.path[0]])?.kind === "tabs") return { group: [anchor.path[0]], index: anchor.path[1] + 1 };
		}
		if (at) return at;
		return insertionPoint(base, anchor.tab ? anchor.tab.group : anchor.path, clipNodes(clip)[0], (g) => (anchor.tab && pk(anchor.tab.group) === pk(g) ? anchor.tab.tab : openTab(g)));
	};
	/**
	 * Paste a copy: its fields matched to this type's (by key, then label). Fields the type doesn't have can be added
	 * with it, and fields already placed moved here; when there's that to decide, a dialog asks. One undo step.
	 */
	const paste = (clip: LayoutClip, opts: { at?: { list: LayoutList; index: number }; anchor?: Anchor; duplicate?: boolean } = {}) => {
		const plan = planPaste(clip, type, base);
		const target = pasteTarget(clip, opts.at, opts.anchor ?? { path: sel, tab: selTab });
		const label = clipLabel(clip);
		const place = ({ add, move }: { add: boolean; move: boolean }) => {
			const ready = preparePaste(clip, plan, { add, move });
			const moveKeys = move ? plan.placed : [];
			const addFields = add ? plan.missing : undefined;
			if ("group" in target && ready.tab) {
				const tab = opts.duplicate ? { ...ready.tab, caption: `${ready.tab.caption} copy` } : ready.tab;
				const r = placeTab(base, target.group, target.index, tab, moveKeys);
				if (r) commit(r.layout, { tab: { group: r.group, tab: r.tab }, focus: true, addFields });
				return;
			}
			const node: LayoutNode | undefined = ready.node ?? (ready.tab ? { kind: "tabs", tabs: [ready.tab] } : undefined);
			if (!node) {
				toast.show({ message: opts.duplicate ? "A field can only be placed once, so there's nothing to duplicate." : `Nothing to paste: ${plan.placed.map(label).join(", ")} ${plan.placed.length === 1 ? "is" : "are"} already in the layout.` });
				return;
			}
			const at = "group" in target ? insertionPoint(base, null, node) : target;
			const r = placeNode(base, at.list, at.index, node, moveKeys);
			if (!r) return toast.show({ message: "That can't go here.", tone: "error" });
			commit(r.layout, { select: r.path, focus: true, addFields });
		};
		if (plan.missing.length || (plan.placed.length && !opts.duplicate)) setPasting({ summary: clipSummary(clip, label), plan, run: place });
		else place({ add: false, move: false });
	};
	const pasteText = (text: string, anchor: Anchor) => {
		const clip = readClip(text);
		if (clip) paste(clip, { anchor });
		else toast.show({ message: "The clipboard doesn't hold a copied part of a layout." });
	};
	const pasteFromClipboard = async (anchor: Anchor) => {
		let text: string;
		try {
			text = await navigator.clipboard.readText();
		} catch {
			toast.show({ message: "The browser wouldn't share the clipboard: press Ctrl+V on the layout instead." });
			return;
		}
		pasteText(text, anchor);
	};
	/** A copy right after the part (fields already placed are left out of it). */
	const duplicate = (path: LayoutPath | null, t: TabRef | null) => {
		const clip = clipAt(path, t);
		if (!clip) return;
		if (t) paste(clip, { anchor: { path: null, tab: t }, duplicate: true });
		else if (path) {
			const { list, index } = parentList(base, path);
			paste(clip, { at: { list, index: index + 1 }, duplicate: true });
		}
	};
	const saveAsComponent = (clip: LayoutClip | null) => {
		if (!clip) return;
		const n = clip.node;
		const name = clip.tab?.caption ?? (n?.kind === "frame" ? n.caption : n?.kind === "heading" ? n.text : "") ?? "";
		const icon = clip.tab?.icon ?? (n?.kind === "frame" ? n.icon : undefined) ?? "package";
		setNaming({
			title: "Save as component",
			init: { name, icon },
			summary: clipSummary(clip, clipLabel(clip)),
			save: (v) => void components.save({ ...v, clip }).then(() => toast.show({ message: `Saved “${v.name}”: it's under Saved in the palette.` })),
		});
	};
	const componentItems = (c: SavedComponent): PopupItem[] => {
		const cur = selectedClip();
		return [
			{ label: "Rename or change icon…", icon: "pencil", onSelect: () => setNaming({ title: "Change component", init: { name: c.name, icon: c.icon }, summary: clipSummary(c.clip), save: (v) => components.change(c.id, v) }) },
			{ label: "Replace with the selection", icon: "replace", disabled: !cur, onSelect: () => cur && components.change(c.id, { clip: cur }) },
			{ label: "Copy", icon: "copy", onSelect: () => void copy(c.clip) },
			"separator",
			{ label: "Delete", icon: "trash-2", danger: true, onSelect: () => components.remove(c) },
		];
	};
	/** Copy, Cut, Paste, Duplicate and Save as component, for a part's or a tab's menu. */
	const clipboardItems = (path: LayoutPath | null, t: TabRef | null, cut: () => void): PopupItem[] => [
		{ label: "Copy", icon: "copy", onSelect: () => void copy(clipAt(path, t)) },
		{ label: "Cut", icon: "scissors", onSelect: () => void copy(clipAt(path, t), cut) },
		{ label: "Paste", icon: "clipboard-paste", onSelect: () => void pasteFromClipboard({ path, tab: t }) },
		{ label: "Duplicate", icon: "copy-plus", onSelect: () => duplicate(path, t) },
		{ label: "Save as component…", icon: "package-plus", onSelect: () => saveAsComponent(clipAt(path, t)) },
		"separator",
	];
	/** Keyboard copy, cut and paste on the layout (the browser's own events: no permission needed). */
	const typing = (el: EventTarget | null) => el instanceof HTMLElement && !!el.closest("input, textarea, select, [contenteditable]");
	const onCopyCut = (e: React.ClipboardEvent, cut: boolean) => {
		if (typing(e.target) || mode !== "design") return;
		const clip = selectedClip();
		if (!clip) return;
		e.preventDefault();
		e.clipboardData.setData("text/plain", clipText(clip));
		copied(clip, cut ? () => (selTab ? dropTab(selTab, false) : sel && remove(sel)) : undefined);
	};
	const onPaste = (e: React.ClipboardEvent) => {
		if (typing(e.target) || mode !== "design") return;
		e.preventDefault();
		pasteText(e.clipboardData.getData("text/plain"), { path: sel, tab: selTab });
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
			...clipboardItems(path, null, () => remove(path)),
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
			...clipboardItems(null, t, () => dropTab(t, false)),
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

	// ---- dragging (pointer events, so it works with a mouse, pen or touch: on touch, hold to start)
	const [dragging, setDragging] = useState<DragSource | null>(null);
	const [drop, setDrop] = useState<DropTarget | null>(null);
	const drag = useRef<{
		src: DragSource;
		el: HTMLElement;
		x0: number;
		y0: number;
		x: number;
		y: number;
		dx: number;
		dy: number;
		touch: boolean;
		active: boolean;
		timer: number;
		ghost: HTMLElement | null;
		frame: number;
		scroller: HTMLElement | null;
		/** a tab header being hovered (it opens after a moment) */
		hover: string | null;
		hoverTimer: number;
	} | null>(null);
	/** set just after a drag, so the click that ends it doesn't select or add */
	const justDragged = useRef(false);
	const paletteRef = useRef<HTMLElement>(null);

	const targetAt = (x: number, y: number): DropTarget | null => {
		const d = drag.current;
		const canvas = canvasRef.current;
		if (!d || !canvas) return null;
		const hit = document.elementFromPoint(x, y);
		if (!hit) return null;
		const src = d.src;
		if (src.from === "canvas" && paletteRef.current?.contains(hit)) return { remove: true };
		if (!canvas.contains(hit)) return null;
		if (src.from === "tab") {
			const strip = hit.closest<HTMLElement>("[data-ld-strip]");
			if (!strip) return null;
			const heads = [...strip.querySelectorAll<HTMLElement>(":scope > [data-ld-tabhead]")];
			let index = heads.length;
			for (let i = 0; i < heads.length; i++) {
				const r = heads[i].getBoundingClientRect();
				if (x < r.left + r.width / 2) {
					index = i;
					break;
				}
			}
			return { strip: strip.dataset.ldStrip!.split(".").map(Number), index };
		}
		const fits = (l: LayoutList) => canHold(base, l, src.node) && !(src.from === "canvas" && isWithin(l.at, src.path));
		// On a tab header: into that tab, at the end.
		const head = hit.closest<HTMLElement>("[data-ld-tabhead]");
		if (head) {
			const [g, t] = head.dataset.ldTabhead!.split(":");
			const l: LayoutList = { at: g.split(".").map(Number), slot: Number(t) };
			if (fits(l)) return { list: l, index: listItems(base, l).length };
		}
		let listEl = hit.closest<HTMLElement>("[data-ld-list]");
		while (listEl && canvas.contains(listEl)) {
			const list = parseListKey(listEl.dataset.ldList!);
			if (list && fits(list)) {
				const kids = [...listEl.querySelectorAll<HTMLElement>(":scope > [data-ld-path]")];
				let index = kids.length;
				for (let i = 0; i < kids.length; i++) {
					const r = kids[i].getBoundingClientRect();
					if (y < r.top + r.height / 2) {
						index = i;
						break;
					}
				}
				return { list, index };
			}
			listEl = listEl.parentElement?.closest<HTMLElement>("[data-ld-list]") ?? null;
		}
		return null;
	};
	const setTarget = (t: DropTarget | null) => setDrop((cur) => (JSON.stringify(cur) === JSON.stringify(t) ? cur : t));

	// Near the top or bottom of the page while dragging: scroll it.
	const autoScroll = () => {
		const d = drag.current;
		if (!d?.active) return;
		const sc = d.scroller;
		if (sc) {
			const r = sc.getBoundingClientRect();
			const edge = 48;
			const before = sc.scrollTop;
			if (d.y < r.top + edge) sc.scrollTop -= Math.ceil(((edge - Math.max(0, d.y - r.top)) / edge) * 16);
			else if (d.y > r.bottom - edge) sc.scrollTop += Math.ceil(((edge - Math.max(0, r.bottom - d.y)) / edge) * 16);
			if (sc.scrollTop !== before) setTarget(targetAt(d.x, d.y));
		}
		d.frame = requestAnimationFrame(autoScroll);
	};
	const startDrag = () => {
		const d = drag.current;
		if (!d || d.active) return;
		d.active = true;
		const r = d.el.getBoundingClientRect();
		const ghost = d.el.cloneNode(true) as HTMLElement;
		ghost.classList.add("ts-ld-ghost");
		ghost.classList.remove("is-selected");
		ghost.removeAttribute("data-ld-path");
		ghost.removeAttribute("data-ld-tabhead");
		ghost.style.width = `${Math.min(r.width, 360)}px`;
		ghost.style.left = `${d.x - Math.min(d.dx, 340)}px`;
		ghost.style.top = `${d.y - d.dy}px`;
		document.body.appendChild(ghost);
		d.ghost = ghost;
		let sc: HTMLElement | null = canvasRef.current;
		while (sc && !(sc.scrollHeight > sc.clientHeight && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
		d.scroller = sc ?? (document.scrollingElement as HTMLElement | null);
		window.getSelection()?.removeAllRanges();
		setDragging(d.src);
		setTarget(targetAt(d.x, d.y));
		d.frame = requestAnimationFrame(autoScroll);
	};
	const endDrag = (commitDrop: boolean) => {
		const d = drag.current;
		const target = commitDrop && d?.active ? targetAt(d.x, d.y) : null;
		drag.current = null;
		document.removeEventListener("pointermove", onMove);
		document.removeEventListener("pointerup", onUp);
		document.removeEventListener("pointercancel", onCancel);
		document.removeEventListener("touchmove", blockTouch);
		document.removeEventListener("keydown", onDragKey, true);
		if (!d) return;
		window.clearTimeout(d.timer);
		window.clearTimeout(d.hoverTimer);
		cancelAnimationFrame(d.frame);
		d.ghost?.remove();
		if (d.active) {
			justDragged.current = true;
			window.setTimeout(() => (justDragged.current = false), 0);
			setDragging(null);
			setDrop(null);
		}
		if (!target) return;
		const src = d.src;
		if ("remove" in target) {
			if (src.from === "canvas") remove(src.path);
		} else if ("strip" in target) {
			if (src.from === "tab") shiftTab(src, { group: target.strip, index: target.index });
		} else if (src.from === "canvas") move(src.path, target.list, target.index);
		else if (src.from === "palette") add(src.node, target);
		else if (src.from === "saved") {
			const c = components.list.find((x) => x.id === src.id);
			if (c) paste(c.clip, { at: target });
		}
	};
	const onMove = (e: PointerEvent) => {
		const d = drag.current;
		if (!d) return;
		d.x = e.clientX;
		d.y = e.clientY;
		if (!d.active) {
			const far = Math.hypot(d.x - d.x0, d.y - d.y0);
			if (d.touch) {
				if (far > 8) endDrag(false);
			} else if (far > 5) startDrag();
			return;
		}
		if (d.ghost) {
			d.ghost.style.left = `${d.x - Math.min(d.dx, 340)}px`;
			d.ghost.style.top = `${d.y - d.dy}px`;
		}
		// Hovering over a tab header while dragging something opens that tab after a moment.
		if (d.src.from !== "tab") {
			const head = document.elementFromPoint(d.x, d.y)?.closest<HTMLElement>("[data-ld-tabhead]")?.dataset.ldTabhead ?? null;
			if (head !== d.hover) {
				window.clearTimeout(d.hoverTimer);
				d.hover = head;
				if (head) {
					const [g, t] = head.split(":");
					d.hoverTimer = window.setTimeout(() => setOpenTabs((o) => ({ ...o, [g]: Number(t) })), 500);
				}
			}
		}
		setTarget(targetAt(d.x, d.y));
	};
	const onUp = () => endDrag(true);
	const onCancel = () => endDrag(false);
	const blockTouch = (e: TouchEvent) => {
		if (drag.current?.active) e.preventDefault();
	};
	const onDragKey = (e: globalThis.KeyboardEvent) => {
		if (e.key !== "Escape" || !drag.current?.active) return;
		e.preventDefault();
		e.stopPropagation();
		endDrag(false);
	};
	// The listeners are this render's functions: end a drag left running when the designer goes.
	const ender = useRef(endDrag);
	ender.current = endDrag;
	useEffect(() => () => ender.current(false), []);

	const startPointer = (e: PointerEvent_<HTMLElement>, src: DragSource) => {
		if (e.button !== 0 || (e.target as HTMLElement).closest("input, textarea, select, .ts-ld-more, .ts-ld-addtab")) return;
		e.stopPropagation();
		if (drag.current) endDrag(false);
		const rect = e.currentTarget.getBoundingClientRect();
		const touch = e.pointerType === "touch";
		const d = { src, el: e.currentTarget, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx: e.clientX - rect.left, dy: e.clientY - rect.top, touch, active: false, timer: 0, ghost: null, frame: 0, scroller: null, hover: null, hoverTimer: 0 };
		drag.current = d;
		if (touch) d.timer = window.setTimeout(startDrag, 350);
		document.addEventListener("pointermove", onMove);
		document.addEventListener("pointerup", onUp);
		document.addEventListener("pointercancel", onCancel);
		document.addEventListener("touchmove", blockTouch, { passive: false });
		document.addEventListener("keydown", onDragKey, true);
	};
	const listDrop = drop && "list" in drop ? drop : null;
	const dropCls = (list: LayoutList, i: number, count: number) => {
		if (!listDrop || !sameList(listDrop.list, list)) return "";
		if (listDrop.index === i) return " is-drop-before";
		if (i === count - 1 && listDrop.index === count) return " is-drop-after";
		return "";
	};
	const listCls = (list: LayoutList, count: number) => (listDrop && sameList(listDrop.list, list) && count === 0 ? " is-drop-target" : "");
	const isDragged = (p: LayoutPath) => dragging?.from === "canvas" && pk(dragging.path) === pk(p);

	// ---- sample record
	const samples = useMemo(() => (data?.rows ?? []).filter((r) => r.type.key === type.key).sort((a, b) => a.name.localeCompare(b.name)), [data, type.key]);
	const sample: ViewRow | undefined = samples.find((r) => r.path === sampleId) ?? samples[0];
	// A View part being started (a new one, or `path` again) or set up.
	const [viewStart, setViewStart] = useState<{ path?: LayoutPath } | null>(null);
	const [viewEdit, setViewEdit] = useState<LayoutPath | null>(null);
	const viewEditNode = viewEdit ? nodeAt(base, viewEdit) : null;
	const viewEditing = viewEdit && viewEditNode?.kind === "view" ? { path: viewEdit, part: viewEditNode } : null;
	/** A View part in words: what it shows, and its filter ("Notes · Project links to any of this record"). */
	const viewText = (part: LayoutView): string => {
		const shown = sourceTypes(part.def, def.types).map((t) => t.plural || t.name);
		const cols = new Map(viewFilterColumns(part.def, { types: def.types, groups: def.groups }).map((c) => [c.col.id, c.col]));
		const filter = filterText(part.def.filters, cols, (id) => {
			const c = columnFromId(id);
			return labelOf(c.kind === "field" ? c.key : id);
		});
		return [shown.join(", ") || "Any record", filter].filter(Boolean).join(" · ");
	};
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
	const nodeProps = (path: LayoutPath, node: LayoutNode, cls: string, label: string, at: { list: LayoutList; i: number; count: number }) => ({
		"data-ld-path": pk(path),
		"data-kind": node.kind,
		tabIndex: 0,
		role: "group",
		"aria-label": label,
		className: `ts-ld-node ${cls}${isSel(path) ? " is-selected" : ""}${isDragged(path) ? " is-dragging" : ""}${dropCls(at.list, at.i, at.count)}`,
		"aria-current": isSel(path) ? ("true" as const) : undefined,
		onFocus: (e: React.FocusEvent) => {
			e.stopPropagation();
			if (e.target === e.currentTarget) selectNode(path);
		},
		onClick: (e: MouseEvent) => {
			e.stopPropagation();
			if (!justDragged.current) selectNode(path);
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
		<div className={`ts-ld-list ${cls}${listCls(list, nodes.length)}`} data-ld-list={listKey(list)}>
			{nodes.map((n, i) => renderNode(n, childPath(list, i), { list, i, count: nodes.length }))}
			{!nodes.length && <div className="ts-ld-empty">{empty}</div>}
		</div>
	);

	const renderNode = (n: LayoutNode, path: LayoutPath, at: { list: LayoutList; i: number; count: number }): ReactNode => {
		const key = pk(path);
		const grab = (e: PointerEvent_<HTMLElement>) => startPointer(e, { from: "canvas", path, node: n });
		switch (n.kind) {
			case "field": {
				const f = fieldOf(n.key);
				const problem = problems.get(key);
				const label = n.caption || labelOf(n.key);
				const pos = slotLabel(n);
				const help = slotHelp(n, descOf(n.key));
				const value = problem ? "" : sampleText(n.key);
				return (
					<div key={key} {...nodeProps(path, n, `ts-ld-field is-label-${pos}${problem ? " has-problem" : ""}`, label, at)} title={problem} onPointerDown={grab}>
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
					<div key={key} {...nodeProps(path, n, `ts-ld-${n.kind}`, n.kind === "heading" ? "Heading" : "Text", at)} onPointerDown={grab}>
						<span className="ts-ld-textval">{n.text || <span className="ts-faint">{n.kind === "heading" ? "Empty heading" : "Empty text"}</span>}</span>
						{more(path, n.kind === "heading" ? "Heading" : "Text")}
					</div>
				);
			case "view": {
				const cols = n.def.columns.map((c) => resolveColumn(c, n.def, { types: def.types, groups: def.groups }).label);
				return (
					<section key={key} {...nodeProps(path, n, "ts-ld-frame ts-ld-view", n.caption ? `View ${n.caption}` : "View", at)}>
						<div className="ts-ld-head" onPointerDown={grab}>
							<Icon name="grip-vertical" size={14} className="ts-ld-grip" />
							<Icon name={VIEW_KIND_ICON[n.def.kind]} size={14} />
							<span className="ts-ld-caption">{n.caption || <span className="ts-faint">View</span>}</span>
							{whenBadge(n.when)}
							{more(path, n.caption || "View")}
						</div>
						<div className="ts-ld-view-body">
							<span>{viewText(n)}</span>
							{n.def.kind === "table" && (
								<span className="ts-ld-view-cols" aria-hidden>
									{cols.map((c, i) => (
										<span key={i}>{c}</span>
									))}
								</span>
							)}
						</div>
					</section>
				);
			}
			case "columns": {
				const inner = placeOf(base, { at: path, slot: 0 }) === "inner-column";
				return (
					<div key={key} {...nodeProps(path, n, "ts-ld-columns", `${n.columns.length} columns`, at)}>
						<div className="ts-ld-head" onPointerDown={grab}>
							<Icon name="grip-vertical" size={14} className="ts-ld-grip" />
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
					<section key={key} {...nodeProps(path, n, `ts-ld-frame${n.style ? ` is-${n.style}` : ""}${n.color ? " has-accent" : ""}${n.header ? " has-header" : ""}`, n.caption ? `Frame ${n.caption}` : "Frame", at)} style={style}>
						<div className="ts-ld-head" onPointerDown={grab}>
							<Icon name="grip-vertical" size={14} className="ts-ld-grip" />
							{n.collapsible && <Icon name={n.collapsed ? "chevron-right" : "chevron-down"} size={14} />}
							{n.icon && <Icon name={n.icon} size={14} />}
							<span className="ts-ld-caption">{n.caption || <span className="ts-faint">No caption</span>}</span>
							{whenBadge(n.when)}
							{n.create === false && (
								<span className="ts-ld-badge" title="Left out of the create dialog">
									<Icon name="eye-off" size={12} /> Not when creating
								</span>
							)}
							{more(path, n.caption || "Frame")}
						</div>
						{renderList({ at: path }, n.items, "ts-ld-rows", "Fields, columns or text go here")}
					</section>
				);
			}
			case "tabs": {
				const cur = Math.min(openTab(path), n.tabs.length - 1);
				const stripDrop = drop && "strip" in drop && pk(drop.strip) === key ? drop : null;
				return (
					<div key={key} {...nodeProps(path, n, "ts-ld-tabs", "Tabs", at)}>
						<div className="ts-ld-head" onPointerDown={grab}>
							<Icon name="grip-vertical" size={14} className="ts-ld-grip" />
							<Icon name={TABS_ICON} size={14} />
							<span className="ts-ld-head-text">Tabs</span>
							{more(path, "Tabs")}
						</div>
						<div className="ts-ld-strip" data-ld-strip={key} role="tablist" aria-label="Tabs">
							{n.tabs.map((t, ti) => {
								const ref = { group: path, tab: ti };
								const isSelTab = !!selTab && pk(selTab.group) === key && selTab.tab === ti;
								const dragged = dragging?.from === "tab" && pk(dragging.group) === key && dragging.tab === ti;
								const line = stripDrop ? (stripDrop.index === ti ? " is-drop-before" : ti === n.tabs.length - 1 && stripDrop.index === n.tabs.length ? " is-drop-after" : "") : "";
								return (
									<button
										key={ti}
										type="button"
										role="tab"
										aria-selected={ti === cur}
										tabIndex={ti === cur ? 0 : -1}
										data-ld-tabhead={`${key}:${ti}`}
										className={`ts-ld-tabhead${ti === cur ? " is-open" : ""}${isSelTab ? " is-selected" : ""}${dragged ? " is-dragging" : ""}${line}`}
										onPointerDown={(e) => startPointer(e, { from: "tab", group: path, tab: ti })}
										onClick={(e) => {
											e.stopPropagation();
											if (!justDragged.current) selectTab(ref);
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
										{t.create === false && (
											<span className="ts-ld-tab-when" title="Left out of the create dialog">
												<Icon name="eye-off" size={12} />
											</span>
										)}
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
				title={at ? "Placed: click to find it" : "Drag onto the layout, or click to add it"}
				onPointerDown={at ? undefined : (e) => startPointer(e, { from: "palette", node: { kind: "field", key: k } })}
				aria-label={at ? `${labelOf(k)} (placed)` : `Add ${labelOf(k)}`}
				onClick={() => {
					if (justDragged.current) return;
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
		viewText,
		setUpView: (p) => setViewEdit(p),
		startViewAgain: (p) => setViewStart({ path: p }),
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
		<div
			className={`ts-ld${dragging ? " is-dragging" : ""}`}
			onCopy={(e) => onCopyCut(e, false)}
			onCut={(e) => onCopyCut(e, true)}
			onPaste={onPaste}
			onKeyDown={(e) => {
				// Ctrl+D: duplicate the selection (not the browser's bookmark).
				if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "d" && !typing(e.target) && mode === "design" && (sel || selTab)) {
					e.preventDefault();
					duplicate(selTab ? null : sel, selTab);
				}
			}}
		>
			<aside ref={paletteRef} className={`ts-ld-palette${drop && "remove" in drop ? " is-drop-remove" : ""}`} aria-label="Add to the layout">
				{dragging?.from === "canvas" && (
					<div className="ts-ld-remove-hint">
						<Icon name="trash-2" size={14} /> Drop here to remove
					</div>
				)}
				<section className="ts-ld-pal-section">
					<h3>
						Fields <span className="ts-faint">{type.fields.length ? (fieldsLeft ? `${fieldsLeft} not placed` : "all placed") : ""}</span>
					</h3>
					{type.fields.length ? type.fields.filter((f) => f.key).map((f) => paletteItem(f.key)) : <p className="ts-faint">No fields yet.</p>}
				</section>
				<section className="ts-ld-pal-section">
					<h3>Record</h3>
					{[...properties, ...about].map(paletteItem)}
				</section>
				<section className="ts-ld-pal-section">
					<h3>Layout</h3>
					{COMPONENTS.map((c) => (
						<button key={c.kind} type="button" className="ts-ld-pal-item is-component" data-component={c.kind} title={`${c.desc}. Drag onto the layout, or click to add it.`} aria-label={`Add ${c.label.toLowerCase()}`} onPointerDown={(e) => startPointer(e, { from: "palette", node: blankNode(c.kind) })} onClick={() => !justDragged.current && add(blankNode(c.kind))}>
							<Icon name={c.icon} size={14} />
							<span className="ts-ld-pal-label">{c.label}</span>
						</button>
					))}
					<button type="button" className="ts-ld-pal-item is-component" data-component="view" title="Records shown as a table, board or calendar, such as those linked to the record. Click to choose what it shows." aria-label="Add view" disabled={!data} onClick={() => setViewStart({})}>
						<Icon name="table" size={14} />
						<span className="ts-ld-pal-label">View</span>
					</button>
				</section>
				<section className="ts-ld-pal-section" aria-label="Saved components">
					<h3>Saved</h3>
					{components.list.map((c) => (
						<div key={c.id} className="ts-ld-pal-saved">
							<button
								type="button"
								className="ts-ld-pal-item is-component is-saved"
								data-saved={c.id}
								title={`${clipSummary(c.clip)}. Drag onto the layout, or click to add it.`}
								aria-label={`Add ${c.name}`}
								onPointerDown={(e) => startPointer(e, { from: "saved", id: c.id, node: clipNodes(c.clip)[0] })}
								onClick={() => !justDragged.current && paste(c.clip)}
								onContextMenu={(e) => {
									e.preventDefault();
									popup.open({ x: e.clientX, y: e.clientY }, componentItems(c), c.name);
								}}
							>
								<Icon name={c.icon} size={14} />
								<span className="ts-ld-pal-label">{c.name}</span>
							</button>
							<button type="button" className="ts-icon-btn ts-ld-pal-more" aria-label={`${c.name}: options`} onClick={(e) => popup.open(below(e.currentTarget), componentItems(c), c.name)}>
								<Icon name="ellipsis" size={14} />
							</button>
						</div>
					))}
					{!components.list.length && <p className="ts-faint ts-ld-note">Your own frames, columns and tabs to reuse in any type: choose one on the layout, then ⋯ → Save as component.</p>}
				</section>
			</aside>

			<div className="ts-ld-main">
				<div className="ts-ld-toolbar">
					<Segmented
						label="Show"
						value={mode}
						options={[
							{ value: "design", label: "Design" },
							{ value: "page", label: "Record page" },
							{ value: "create", label: "Create dialog" },
						]}
						onChange={setMode}
					/>
					{samples.length > 0 && mode !== "create" && (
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
					{mode === "design" && (
						<button type="button" className="ts-btn is-small" title="Paste a copied part of a layout (Ctrl+V)" onClick={() => void pasteFromClipboard({ path: sel, tab: selTab })}>
							<Icon name="clipboard-paste" size={14} /> Paste
						</button>
					)}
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
				{mode === "page" ? (
					<Preview type={type} sample={sample} data={data} layout={layout} />
				) : mode === "create" ? (
					<div className="ts-ld-canvas ts-ld-preview" role="region" aria-label="Preview">
						{data ? <CreateForm key={JSON.stringify(type)} type={type} data={data} preview /> : null}
					</div>
				) : (
					<div
						ref={canvasRef}
						className={`ts-ld-canvas ts-ld-list${listCls({ at: [] }, base.items.length)}`}
						data-ld-list={listKey({ at: [] })}
						role="region"
						aria-label="Layout"
						onClick={(e) => {
							if (e.target === e.currentTarget) selectNode(null);
						}}
					>
						{base.items.map((n, i) => renderNode(n, [i], { list: { at: [] }, i, count: base.items.length }))}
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
				<div className="ts-ld-hint ts-faint">Drag to place and move (back onto the palette to remove) · ↑/↓ to move between parts · Alt+↑/↓ moves the selected part (Alt+←/→ for tabs) · Delete removes it · right-click or ⋯ for more · Ctrl+Z undoes</div>
			</div>

			<aside className="ts-ld-settings" aria-label="Selected part">
				<LayoutSettings env={env} />
			</aside>
			{popup.menu}
			{pasting && <PasteDialog summary={pasting.summary} typeName={type.plural || type.name || "this type"} plan={pasting.plan} labelOf={labelOf} onPaste={pasting.run} onClose={() => setPasting(null)} />}
			{naming && <ComponentDialog title={naming.title} init={naming.init} summary={naming.summary} onSave={naming.save} onClose={() => setNaming(null)} />}
			{viewStart && data && (
				<NewViewDialog
					type={type}
					data={data}
					again={!!viewStart.path}
					onClose={() => setViewStart(null)}
					onPick={(vdef, caption) => {
						const path = viewStart.path;
						if (path) change(path, (n) => ({ ...(n as LayoutView), def: vdef }));
						else add({ kind: "view", id: newViewId(base), caption, def: vdef });
					}}
				/>
			)}
			{viewEditing && data && (
				<ViewPartEditor part={viewEditing.part} type={type} sample={sample} data={data} onDef={(vdef) => change(viewEditing.path, (n) => ({ ...(n as LayoutView), def: vdef }), `view:${pk(viewEditing.path)}`)} onClose={() => setViewEdit(null)} />
			)}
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
