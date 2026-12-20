/**
 * The Layout tab's settings for what's selected: a frame (caption, icon, colour, style, collapsing), a tab group or
 * tab, columns (how many, how wide), a field's slot (label, placeholder, help, height, read-only), a view (what it
 * shows, its height and toolbar), a heading or text; with nothing selected, the layout's own. Frames, tabs, views and
 * slots can show only when conditions hold.
 */
import { MAX_COLUMNS, MIN_COLUMNS, setColumnCount, slotLabel, isNoteItem, READ_ONLY_ITEMS, ungroupFrame, type FormLayout, type LabelPosition, type LayoutColumns, type LayoutField, type LayoutFrame, type LayoutNode, type LayoutPath, type LayoutTab, type LayoutView, type LayoutWhen } from "@tessera/core/formLayout";
import type { EntityTypeDef, FieldDef } from "@tessera/core/types";
import type { ReactNode } from "react";
import { Icon } from "../../Icon";
import { ColorPicker, IconPicker } from "../controls";
import { KIND_INFO } from "../fieldPanes";
import { Segmented, Toggle } from "../fieldControls";
import { BUILTIN_INFO, LocalText, pk, plural, TABS_ICON, type TabRef } from "./common";

export interface DesignerEnv {
	type: EntityTypeDef;
	base: FormLayout;
	layout: FormLayout | null;
	sel: LayoutPath | null;
	selTab: TabRef | null;
	selected: LayoutNode | null;
	selTabDef: LayoutTab | undefined;
	problems: Map<string, string>;
	unplacedFields: string[];
	commit: (next: FormLayout | null, opts?: { select?: LayoutPath | null; tab?: TabRef; focus?: boolean; tag?: string }) => void;
	change: (path: LayoutPath, fn: (n: LayoutNode) => LayoutNode, tag?: string) => void;
	changeTab: (t: TabRef, fn: (x: LayoutTab) => LayoutTab, tag?: string) => void;
	remove: (path: LayoutPath) => void;
	dropTab: (t: TabRef, keep: boolean) => void;
	shiftTab: (t: TabRef, to: { group: LayoutPath; index: number }) => void;
	ungroupTabs: (group: LayoutPath) => FormLayout;
	selectTab: (t: TabRef) => void;
	addTab: (group: LayoutPath) => void;
	labelOf: (k: string) => string;
	iconOf: (k: string) => string;
	descOf: (k: string) => string;
	fieldOf: (k: string) => FieldDef | undefined;
	whenEditor: (w: LayoutWhen | undefined, set: (w: LayoutWhen | undefined, tag: string) => void, tag: string) => ReactNode;
	onEditField: (key: string) => void;
	/** a View part in words: what it shows and its filter */
	viewText: (part: LayoutView) => string;
	/** open the dialog that sets a View part up */
	setUpView: (path: LayoutPath) => void;
	/** choose what a View part shows again (linked records, a copy, blank) */
	startViewAgain: (path: LayoutPath) => void;
}

/** A labelled setting in the panel (stacked: the panel is narrow). */
function Row({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
	return (
		<div className="ts-ld-prop">
			<div className="ts-ld-prop-label">{label}</div>
			{children}
			{note && <div className="ts-ld-note">{note}</div>}
		</div>
	);
}

function SwitchRow({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
	return (
		<div className="ts-ld-prop is-switch">
			<span>{label}</span>
			<Toggle label={label} value={value} disabled={disabled} onChange={onChange} />
		</div>
	);
}

function When({ children }: { children: ReactNode }) {
	return (
		<div className="ts-ld-prop">
			<div className="ts-ld-prop-label">Show only when</div>
			{children}
		</div>
	);
}

export function LayoutSettings({ env }: { env: DesignerEnv }) {
	const { type, base, layout, sel, selTab, selected, selTabDef, commit, change } = env;

	if (selTab && selTabDef) {
		const t = selTab;
		const tab = selTabDef;
		return (
			<>
				<h3 className="ts-ld-props-title">
					<Icon name={tab.icon || TABS_ICON} size={16} /> Tab
				</h3>
				<Row label="Caption">
					<LocalText value={tab.caption} label="Tab caption" onChange={(v) => env.changeTab(t, (x) => ({ ...x, caption: v }), `tab:${pk(t.group)}:${t.tab}`)} />
				</Row>
				<Row label="Icon">
					<div className="ts-inline">
						<IconPicker label="Tab icon" value={tab.icon ?? ""} empty="No icon" onChange={(v) => env.changeTab(t, (x) => ({ ...x, icon: v }))} />
						{tab.icon && (
							<button type="button" className="ts-btn is-small" onClick={() => env.changeTab(t, (x) => ({ ...x, icon: undefined }))}>
								No icon
							</button>
						)}
					</div>
				</Row>
				<When>{env.whenEditor(tab.when, (w, tag) => env.changeTab(t, (x) => ({ ...x, when: w }), tag), `when:tab:${pk(t.group)}:${t.tab}`)}</When>
				<SwitchRow label="Show in the create dialog" value={tab.create !== false} onChange={(v) => env.changeTab(t, (x) => ({ ...x, create: v ? undefined : false }))} />
				<p className="ts-ld-note">Required fields are always asked for when creating a record.</p>
				<div className="ts-ld-buttons">
					<button type="button" className="ts-btn is-small" onClick={() => env.dropTab(t, true)}>
						<Icon name="ungroup" size={14} /> Remove tab, keep contents
					</button>
					<button type="button" className="ts-btn is-small is-danger" onClick={() => env.dropTab(t, false)}>
						<Icon name="trash-2" size={14} /> Remove with contents
					</button>
				</div>
			</>
		);
	}

	if (!sel || !selected) {
		return (
			<>
				<h3 className="ts-ld-props-title">Layout</h3>
				<p className="ts-faint">Select a frame, columns, tab or field on the layout to change it.</p>
				{layout && (
					<SwitchRow label="Hide fields that aren't placed" value={!!layout.hideUnplaced} onChange={(v) => commit({ ...base, ...(v ? { hideUnplaced: true as const } : { hideUnplaced: undefined }) })} />
				)}
				{layout && (
					<p className="ts-ld-note">
						{env.unplacedFields.length
							? layout.hideUnplaced
								? `${plural(env.unplacedFields.length, "field")} not placed: they don't show on the page (records keep their values).`
								: `${plural(env.unplacedFields.length, "field")} not placed: listed under “Other fields” at the end.`
							: "Every field is placed."}
					</p>
				)}
			</>
		);
	}

	const path = sel;
	const removeBtn = (label = "Remove") => (
		<button type="button" className="ts-btn is-small is-danger" onClick={() => env.remove(path)}>
			<Icon name="trash-2" size={14} /> {label}
		</button>
	);

	if (selected.kind === "frame") {
		const fr = selected;
		const kept = ungroupFrame(base, path);
		const setFrame = (patch: Partial<LayoutFrame>, tag?: string) => change(path, (n) => ({ ...(n as LayoutFrame), ...patch }), tag);
		return (
			<>
				<h3 className="ts-ld-props-title">
					<Icon name="square" size={16} /> Frame
				</h3>
				<Row label="Caption">
					<LocalText value={fr.caption ?? ""} placeholder="No caption" label="Caption" onChange={(v) => setFrame({ caption: v.trim() ? v : undefined }, `caption:${pk(path)}`)} />
				</Row>
				<SwitchRow label="Can be collapsed" value={!!fr.collapsible} onChange={(v) => setFrame({ collapsible: v ? true : undefined, collapsed: undefined })} />
				<SwitchRow label="Starts collapsed" value={!!fr.collapsed} disabled={!fr.collapsible} onChange={(v) => setFrame({ collapsed: v ? true : undefined })} />
				<SwitchRow label="Show in the create dialog" value={fr.create !== false} onChange={(v) => setFrame({ create: v ? undefined : false })} />
				<p className="ts-ld-note">Required fields are always asked for when creating a record.</p>
				<Row label="Icon">
					<div className="ts-inline">
						<IconPicker label="Frame icon" value={fr.icon ?? ""} empty="No icon" onChange={(v) => setFrame({ icon: v })} />
						{fr.icon && (
							<button type="button" className="ts-btn is-small" onClick={() => setFrame({ icon: undefined })}>
								No icon
							</button>
						)}
					</div>
				</Row>
				<Row label="Accent colour" note={fr.color === "type" ? "The type's colour." : undefined}>
					<div className="ts-inline">
						<button type="button" className={`ts-btn is-small${fr.color === "type" ? " is-on" : ""}`} aria-pressed={fr.color === "type"} onClick={() => setFrame({ color: fr.color === "type" ? undefined : "type" })}>
							<Icon name={type.icon} size={14} color={type.color} /> Type's colour
						</button>
					</div>
					<ColorPicker label="Accent colour" value={fr.color && fr.color !== "type" ? fr.color : null} none="No accent" onChange={(c) => setFrame({ color: c ?? undefined })} />
				</Row>
				<Row label="Style">
					<Segmented
						label="Frame style"
						value={fr.style ?? "box"}
						options={[
							{ value: "box", label: "Box" },
							{ value: "plain", label: "Plain" },
							{ value: "filled", label: "Filled" },
						]}
						onChange={(v) => setFrame({ style: v === "box" ? undefined : (v as "plain" | "filled") })}
					/>
				</Row>
				<Row label="Header" note={fr.header ? (fr.caption ? `In the accent colour${fr.color ? "" : " (none set: the type's colour)"}.` : "Give the frame a caption to show its header.") : undefined}>
					<Segmented
						label="Frame header"
						value={fr.header ?? "plain"}
						options={[
							{ value: "plain", label: "Plain" },
							{ value: "soft", label: "Soft" },
							{ value: "solid", label: "Solid" },
						]}
						onChange={(v) => setFrame({ header: v === "plain" ? undefined : (v as "soft" | "solid") })}
					/>
				</Row>
				<When>{env.whenEditor(fr.when, (w, tag) => setFrame({ when: w }, tag), `when:${pk(path)}`)}</When>
				<div className="ts-ld-buttons">
					<button type="button" className="ts-btn is-small" disabled={!kept} title={kept ? undefined : "Its columns can't go in a column"} onClick={() => kept && commit(kept, { select: fr.items.length ? path : null })}>
						<Icon name="ungroup" size={14} /> Remove frame, keep contents
					</button>
					{removeBtn("Remove with contents")}
				</div>
			</>
		);
	}

	if (selected.kind === "tabs") {
		const g = selected;
		return (
			<>
				<h3 className="ts-ld-props-title">
					<Icon name={TABS_ICON} size={16} /> Tabs
				</h3>
				<Row label="Tabs" note="Click a tab on the layout to change its caption, icon or conditions.">
					<div className="ts-ld-tablist">
						{g.tabs.map((t, ti) => (
							<div key={ti} className="ts-ld-tablist-row">
								<button type="button" className="ts-ld-tablist-name" onClick={() => env.selectTab({ group: path, tab: ti })}>
									{t.icon && <Icon name={t.icon} size={14} />}
									{t.caption}
								</button>
								<button type="button" className="ts-icon-btn" aria-label={`Move ${t.caption} up`} disabled={ti === 0} onClick={() => env.shiftTab({ group: path, tab: ti }, { group: path, index: ti - 1 })}>
									<Icon name="arrow-up" size={14} />
								</button>
								<button type="button" className="ts-icon-btn" aria-label={`Move ${t.caption} down`} disabled={ti === g.tabs.length - 1} onClick={() => env.shiftTab({ group: path, tab: ti }, { group: path, index: ti + 2 })}>
									<Icon name="arrow-down" size={14} />
								</button>
							</div>
						))}
					</div>
					<button type="button" className="ts-btn is-small" onClick={() => env.addTab(path)}>
						<Icon name="plus" size={14} /> Add tab
					</button>
				</Row>
				<div className="ts-ld-buttons">
					<button type="button" className="ts-btn is-small" onClick={() => commit(env.ungroupTabs(path), { select: null })}>
						<Icon name="ungroup" size={14} /> Remove tabs, keep contents
					</button>
					{removeBtn("Remove with contents")}
				</div>
			</>
		);
	}

	if (selected.kind === "columns") {
		const c = selected;
		const widths = c.widths ?? c.columns.map(() => 1);
		const setWidths = (w: number[]) => change(path, (n) => ({ ...(n as LayoutColumns), widths: new Set(w).size > 1 ? w : undefined }));
		return (
			<>
				<h3 className="ts-ld-props-title">
					<Icon name={`columns-${c.columns.length}`} size={16} /> Columns
				</h3>
				<Row label="Number of columns" note={c.columns.length > MIN_COLUMNS ? "With fewer, what's in the ones that go moves to the last column." : undefined}>
					<Segmented
						label="Number of columns"
						value={String(c.columns.length)}
						options={Array.from({ length: MAX_COLUMNS - MIN_COLUMNS + 1 }, (_, i) => ({ value: String(i + MIN_COLUMNS), label: String(i + MIN_COLUMNS) }))}
						onChange={(v) => change(path, (n) => setColumnCount(n as LayoutColumns, Number(v)))}
					/>
				</Row>
				<Row label="Relative widths" note="Such as 2 and 1: the first column is twice as wide. Columns stack on narrow screens.">
					<div className="ts-inline">
						{widths.map((w, i) => (
							<input
								key={i}
								type="number"
								className="ts-input is-number ts-ld-width"
								min={1}
								max={12}
								step={1}
								value={w}
								aria-label={`Column ${i + 1} width`}
								onChange={(e) => setWidths(widths.map((x, j) => (j === i ? Math.max(1, Math.min(12, Math.round(Number(e.target.value) || 1))) : x)))}
							/>
						))}
						{c.widths && (
							<button type="button" className="ts-btn is-small" onClick={() => setWidths(widths.map(() => 1))}>
								Equal
							</button>
						)}
					</div>
				</Row>
				<div className="ts-ld-buttons">{removeBtn("Remove with contents")}</div>
			</>
		);
	}

	if (selected.kind === "field") {
		const f = selected;
		const def = env.fieldOf(f.key);
		const problem = env.problems.get(pk(path));
		const setSlot = (patch: Partial<LayoutField>, tag?: string) => change(path, (n) => ({ ...(n as LayoutField), ...patch }), tag);
		const readOnlyItem = READ_ONLY_ITEMS.includes(f.key);
		const takesPlaceholder = def ? !["boolean", "date", "multiselect", "rollup", "formula", "relation"].includes(def.kind) : f.key === "tags";
		const desc = env.descOf(f.key);
		return (
			<>
				<h3 className="ts-ld-props-title">
					<Icon name={env.iconOf(f.key)} size={16} /> {env.labelOf(f.key)}
				</h3>
				<p className="ts-ld-note">
					{def ? `${KIND_INFO[def.kind].label} field` : readOnlyItem ? "About the record (shown, not edited)" : BUILTIN_INFO[f.key] ? "A property of every record" : "Not a field of this type"}
				</p>
				{problem && (
					<div className="ts-cell-problem is-error" role="alert">
						{problem}
					</div>
				)}
				<Row label="Label">
					<Segmented
						label="Label position"
						value={slotLabel(f)}
						options={[
							{ value: "above", label: "Above" },
							{ value: "beside", label: "Beside" },
							{ value: "hidden", label: "Hidden" },
						]}
						onChange={(v) => setSlot({ label: v === (isNoteItem(f.key) ? "hidden" : "above") ? undefined : (v as LabelPosition) })}
					/>
				</Row>
				<Row label="Custom label">
					<LocalText value={f.caption ?? ""} placeholder={env.labelOf(f.key)} label="Custom label" onChange={(v) => setSlot({ caption: v.trim() ? v : undefined }, `caption:${pk(path)}`)} />
				</Row>
				{takesPlaceholder && (
					<Row label="Placeholder" note="Shown while it's empty.">
						<LocalText value={f.placeholder ?? ""} placeholder="Empty" label="Placeholder" onChange={(v) => setSlot({ placeholder: v.trim() ? v : undefined }, `placeholder:${pk(path)}`)} />
					</Row>
				)}
				<Row label="Help text" note={f.help === "description" ? desc || "This field has no description yet (set it on the Fields tab)." : undefined}>
					<Segmented
						label="Help text"
						value={!f.help ? "none" : f.help === "description" ? "description" : "custom"}
						options={[
							{ value: "none", label: "None" },
							...(def ? [{ value: "description", label: "Description" }] : []),
							{ value: "custom", label: "Custom" },
						]}
						onChange={(v) => setSlot({ help: v === "none" ? undefined : v === "description" ? "description" : { text: typeof f.help === "object" ? f.help.text : desc || "Help text" } })}
					/>
					{typeof f.help === "object" && <LocalText multiline value={f.help.text} label="Custom help text" onChange={(v) => setSlot({ help: v.trim() ? { text: v } : "description" }, `help:${pk(path)}`)} />}
				</Row>
				{def?.kind === "textarea" && (
					<Row label="Height">
						<Segmented
							label="Height"
							value={String(f.rows ?? "auto")}
							options={[
								{ value: "auto", label: "Auto" },
								{ value: "3", label: "Short" },
								{ value: "6", label: "Medium" },
								{ value: "12", label: "Tall" },
							]}
							onChange={(v) => setSlot({ rows: v === "auto" ? undefined : Number(v) })}
						/>
					</Row>
				)}
				{!readOnlyItem && <SwitchRow label="Read-only on the record page" value={!!f.readOnly} onChange={(v) => setSlot({ readOnly: v ? true : undefined })} />}
				{f.readOnly && <p className="ts-ld-note">Shown but not editable on the record's page. Tables and the create dialog can still set it.</p>}
				<When>{env.whenEditor(f.when, (w, tag) => setSlot({ when: w }, tag), `when:${pk(path)}`)}</When>
				<div className="ts-ld-buttons">
					{def && (
						<button type="button" className="ts-btn is-small" onClick={() => env.onEditField(def.key)}>
							<Icon name="pencil" size={14} /> Edit field
						</button>
					)}
					{removeBtn("Remove from layout")}
				</div>
			</>
		);
	}

	if (selected.kind === "view") {
		const v = selected;
		const setView = (patch: Partial<LayoutView>, tag?: string) => change(path, (n) => ({ ...(n as LayoutView), ...patch }), tag);
		return (
			<>
				<h3 className="ts-ld-props-title">
					<Icon name="table" size={16} /> {v.caption || "View"}
				</h3>
				<Row label="Caption">
					<LocalText value={v.caption ?? ""} placeholder="No caption" label="Caption" onChange={(t) => setView({ caption: t.trim() ? t : undefined }, `caption:${pk(path)}`)} />
				</Row>
				<Row label="Shows" note="“This record” is the record the page is on.">
					<p className="ts-ld-view-shows">{env.viewText(v)}</p>
					<div className="ts-inline">
						<button type="button" className="ts-btn is-small is-primary" onClick={() => env.setUpView(path)}>
							<Icon name="sliders-horizontal" size={14} /> Set up the view…
						</button>
						<button type="button" className="ts-btn is-small" onClick={() => env.startViewAgain(path)}>
							<Icon name="list-restart" size={14} /> Start again…
						</button>
					</div>
				</Row>
				<Row label="Height" note="It fits its records up to this, then scrolls.">
					<Segmented
						label="Height"
						value={v.height ?? "medium"}
						options={[
							{ value: "short", label: "Short" },
							{ value: "medium", label: "Medium" },
							{ value: "tall", label: "Tall" },
						]}
						onChange={(h) => setView({ height: h === "medium" ? undefined : (h as "short" | "tall") })}
					/>
				</Row>
				<SwitchRow label="Toolbar" value={v.toolbar !== false} onChange={(on) => setView({ toolbar: on ? undefined : false })} />
				{v.toolbar === false && <p className="ts-ld-note">Without it, the view shows with just New: people can't search, filter, sort or group it.</p>}
				<When>{env.whenEditor(v.when, (w, tag) => setView({ when: w }, tag), `when:${pk(path)}`)}</When>
				<div className="ts-ld-buttons">{removeBtn("Remove from layout")}</div>
			</>
		);
	}

	const t = selected;
	return (
		<>
			<h3 className="ts-ld-props-title">
				<Icon name={t.kind === "heading" ? "heading" : "text"} size={16} /> {t.kind === "heading" ? "Heading" : "Text"}
			</h3>
			<Row label={t.kind === "heading" ? "Heading" : "Text"}>
				<LocalText multiline={t.kind === "text"} value={t.text} label={t.kind === "heading" ? "Heading" : "Text"} onChange={(v) => change(path, (n) => ({ ...(n as typeof t), text: v }), `text:${pk(path)}`)} />
			</Row>
			<div className="ts-ld-buttons">{removeBtn()}</div>
		</>
	);
}
