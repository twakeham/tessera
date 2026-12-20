import { evalWhen, type WhenContext } from "@tessera/core/formConditions";
import { isNoteItem, isWorkflowItem, NOTE_ITEMS, readableOn, resolveLayout, slotHelp, slotLabel, type FormLayout, type LayoutField, type LayoutFrame, type LayoutNode, type LayoutTabs, type LayoutWhen } from "@tessera/core/formLayout";
import type { FieldProblem } from "@tessera/core/form";
import { isEmptyValue } from "@tessera/core/frontmatter";
import { columnFromId, emptyView, fieldColumn, NAME_COLUMN, runView, type Cell, type ResolvedColumn, type ViewDef, type ViewRow } from "@tessera/core/views";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { AppData } from "../../lib/records";
import { Icon } from "../Icon";
import { CellEditor } from "../table/CellEditor";
import { CellView, editTarget } from "../table/CellView";
import { FormView } from "./FormView";

/** What every part of a record's form needs. */
export interface FormEnv {
	row: ViewRow;
	data: AppData;
	cells: Record<string, Cell>;
	columns: Map<string, ResolvedColumn>;
	problems: Map<string, FieldProblem[]>;
	editing: string | null;
	setEditing(key: string | null): void;
	write(key: string, value: unknown): void;
	visible(when: LayoutWhen | undefined): boolean;
	/** fields left out (empty ones, when the type hides them) */
	hidden?: Set<string>;
	/** shown only (the designer's preview): nothing can be edited */
	readOnly?: boolean;
	/** the create dialog: frames and tabs left out of it are skipped (unless showing everything), and so are fields that aren't placed */
	create?: { all: boolean };
	/** the create dialog's Name box, where the layout places the record's name */
	renderName?: (slot: LayoutField) => ReactNode;
}

/** The column behind a slot's key: a field, or status / tags. */
const columnId = (key: string) => (key === "status" || key === "tags" ? key : fieldColumn(key).id);

/**
 * A record's values laid out as its type's form says: frames, columns, tabs, headings and text around the field slots.
 * Without a layout, the fields in order. Fields the layout doesn't place follow under "Other fields" (unless it says
 * to leave them out), then tags.
 */
export function RecordForm({ env, layout }: { env: FormEnv; layout?: FormLayout }) {
	const type = env.row.type;
	const resolved = resolveLayout(layout ?? { items: type.fields.map((f) => ({ kind: "field", key: f.key })) }, type);
	const others = layout && !layout.hideUnplaced && (!env.create || env.create.all) ? resolved.unplaced : [];
	return (
		<div className="ts-form">
			<Nodes nodes={resolved.items} env={env} />
			{others.length > 0 && (
				<section className="ts-frame">
					<h2 className="ts-frame-caption">Other fields</h2>
					<div className="ts-frame-body">
						<Nodes nodes={others.map((key) => ({ kind: "field", key }))} env={env} />
					</div>
				</section>
			)}
			{resolved.unplacedBuiltins.includes("tags") && <Slot slot={{ kind: "field", key: "tags" }} env={env} />}
		</div>
	);
}

function Nodes({ nodes, env }: { nodes: LayoutNode[]; env: FormEnv }) {
	return (
		<>
			{nodes.map((n, i) => (
				<Node key={i} node={n} env={env} />
			))}
		</>
	);
}

function Node({ node, env }: { node: LayoutNode; env: FormEnv }) {
	switch (node.kind) {
		case "field":
			return <Slot slot={node} env={env} />;
		case "heading":
			return <h3 className="ts-form-heading">{node.text}</h3>;
		case "text":
			return <p className="ts-form-text">{node.text}</p>;
		case "columns":
			return (
				<div className="ts-form-cols" style={{ gridTemplateColumns: node.columns.map((_, i) => `minmax(0, ${node.widths?.[i] ?? 1}fr)`).join(" ") }}>
					{node.columns.map((col, i) => (
						<div key={i} className="ts-form-col">
							<Nodes nodes={col} env={env} />
						</div>
					))}
				</div>
			);
		case "frame":
			return env.visible(node.when) && inCreate(node, env) ? <Frame frame={node} env={env} /> : null;
		case "tabs":
			return <Tabs node={node} env={env} />;
		case "view":
			// Not in the create dialog: a new record has nothing linked to it yet.
			return env.create || !env.visible(node.when) ? null : <FormView part={node} row={env.row} data={env.data} preview={env.readOnly} />;
	}
}

/** A captioned box: bordered, filled or plain, with an accent and a header bar; collapsible ones fold by their caption. */
function Frame({ frame, env }: { frame: LayoutFrame; env: FormEnv }) {
	const [collapsed, setCollapsed] = useState(!!frame.collapsible && !!frame.collapsed);
	const accent = frame.color === "type" ? env.row.type.color : frame.color;
	const bar = frame.header ? (accent ?? env.row.type.color) : undefined;
	const style = {
		...(accent ? { "--ts-accent": accent } : {}),
		...(bar ? (frame.header === "solid" ? { "--ts-bar": bar, "--ts-bar-text": readableOn(bar) } : { "--ts-bar": `color-mix(in srgb, ${bar} 16%, transparent)` }) : {}),
	} as CSSProperties;
	const caption =
		frame.caption || frame.icon ? (
			<>
				{frame.icon && <Icon name={frame.icon} size={15} />}
				<span>{frame.caption}</span>
			</>
		) : null;
	return (
		<section className={["ts-frame", frame.style ? `is-${frame.style}` : "", accent ? "has-accent" : "", frame.header ? "has-header" : ""].filter(Boolean).join(" ")} style={style}>
			{caption &&
				(frame.collapsible ? (
					<button type="button" className="ts-frame-caption is-toggle" aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)}>
						<Icon name={collapsed ? "chevron-right" : "chevron-down"} size={14} />
						{caption}
					</button>
				) : (
					<h2 className="ts-frame-caption">{caption}</h2>
				))}
			{!collapsed && (
				<div className="ts-frame-body">
					<Nodes nodes={frame.items} env={env} />
				</div>
			)}
		</section>
	);
}

/** A tab group: the tabs whose conditions hold, one shown at a time. */
function Tabs({ node, env }: { node: LayoutTabs; env: FormEnv }) {
	const tabs = node.tabs.filter((t) => env.visible(t.when) && inCreate(t, env));
	const [open, setOpen] = useState(0);
	const current = tabs[Math.min(open, tabs.length - 1)];
	if (!current) return null;
	return (
		<div className="ts-tabs">
			<div className="ts-tab-bar" role="tablist">
				{tabs.map((t, i) => (
					<button key={i} type="button" role="tab" aria-selected={t === current} className={`ts-tab${t === current ? " is-active" : ""}`} onClick={() => setOpen(i)}>
						{t.icon && <Icon name={t.icon} size={14} />}
						{t.caption}
					</button>
				))}
			</div>
			<div className="ts-tab-panel" role="tabpanel">
				<Nodes nodes={current.items} env={env} />
			</div>
		</div>
	);
}

/**
 * After a value's editor closes, back to the value (unless something else took the focus), so the keyboard carries on
 * from there (and Escape in a dialog reaches it).
 */
function refocus(key: string) {
	requestAnimationFrame(() => {
		if (document.activeElement && document.activeElement !== document.body) return;
		document.querySelector<HTMLElement>(`.ts-slot[data-key="${CSS.escape(key)}"] .ts-slot-value[tabindex]`)?.focus();
	});
}

/** One value on the form: its label (above, beside or hidden), the value (click to edit), help and problems. */
function Slot({ slot, env }: { slot: LayoutField; env: FormEnv }) {
	const { row, data } = env;
	if (!env.visible(slot.when) || isWorkflowItem(slot.key) || (env.hidden?.has(slot.key) && env.editing !== slot.key)) return null;
	if (isNoteItem(slot.key)) return <NoteItem slot={slot} env={env} />;
	const col = env.columns.get(columnId(slot.key));
	if (!col) return null;
	const field = row.type.fields.find((f) => f.key === slot.key);
	const target = (slot.readOnly && !env.create) || env.readOnly ? null : editTarget(col, row);
	const toggle = target?.field?.kind === "boolean" ? (on: boolean) => env.write(target.key, on) : undefined;
	const editable = !!target && !toggle;
	const editing = env.editing === slot.key && !!target;
	const cell = env.cells[col.id];
	const issues = target ? (env.problems.get(target.key) ?? []) : [];
	const label = slotLabel(slot);
	const caption = slot.caption || col.label;
	const help = slotHelp(slot, field?.description);
	const empty = !cell || (isEmptyValue(cell.value) && !cell.text);
	const long = field?.kind === "textarea";
	const open = () => editable && !editing && env.setEditing(slot.key);

	return (
		<div className={`ts-slot is-label-${label}`} data-key={slot.key}>
			{label !== "hidden" && <div className="ts-slot-label">{caption}</div>}
			<div className="ts-slot-main">
				<div
					className={["ts-slot-value", editable ? "is-editable" : "", editing ? "is-editing" : "", long ? "is-long" : ""].filter(Boolean).join(" ")}
					role={editable && !editing ? "button" : undefined}
					tabIndex={editable && !editing ? 0 : undefined}
					aria-label={editable && !editing ? `${caption}: ${cell?.text || "empty"}` : undefined}
					style={long && slot.rows ? ({ "--ts-rows": slot.rows } as CSSProperties) : undefined}
					onClick={open}
					onKeyDown={(e) => {
						if (!editing && (e.key === "Enter" || e.key === "F2")) {
							e.preventDefault();
							open();
						}
					}}
				>
					{editing && target ? (
						<CellEditor
							target={target}
							row={row}
							data={data}
							label={caption}
							onWrite={env.write}
							onClose={() => {
								env.setEditing(null);
								refocus(slot.key);
							}}
						/>
					) : empty && !toggle ? (
						<span className="ts-faint">{slot.placeholder || "Empty"}</span>
					) : (
						<CellView col={col} cell={cell} row={row} ctx={data.ctx} onToggle={toggle} />
					)}
				</div>
				{help && <div className="ts-slot-help">{help}</div>}
				{!editing &&
					issues.map((p, i) => (
						<div key={i} className={`ts-cell-problem is-${p.severity}`}>
							{p.message}
						</div>
					))}
			</div>
		</div>
	);
}

/** Things about the record itself a layout can place: its name, type, and when it was made and last changed. */
function NoteItem({ slot, env }: { slot: LayoutField; env: FormEnv }) {
	const { row } = env;
	const label = slotLabel(slot);
	const when = (ms: number | undefined) => (ms ? new Date(ms).toLocaleString() : "");
	let item: { caption: string; value: ReactNode } | null = null;
	if (slot.key === NOTE_ITEMS.type || slot.key === NOTE_ITEMS.typeSubtitle)
		item = {
			caption: "Type",
			value: (
				<>
					<span className="ts-chip">
						<Icon name={row.type.icon} size={13} color={row.type.color} />
						{row.type.name}
					</span>
					{slot.key === NOTE_ITEMS.typeSubtitle && row.subtitle && <span className="ts-muted"> · {row.subtitle}</span>}
				</>
			),
		};
	else if (slot.key === NOTE_ITEMS.subtitle) item = { caption: "Subtitle", value: row.subtitle ?? "" };
	else if (slot.key === NOTE_ITEMS.created) item = { caption: "Created", value: when(row.ctime) };
	else if (slot.key === NOTE_ITEMS.modified) item = { caption: "Modified", value: when(row.mtime) };
	else if (slot.key === NOTE_ITEMS.name) item = { caption: "Name", value: env.renderName ? env.renderName(slot) : row.name };
	if (!item) return null;
	return (
		<div className={`ts-slot is-label-${label}`}>
			{label !== "hidden" && <div className="ts-slot-label">{slot.caption || item.caption}</div>}
			<div className="ts-slot-main">
				<div className="ts-slot-value">{item.value}</div>
			</div>
		</div>
	);
}

/** Whether a frame or tab is on show: everywhere but the create dialog, it is; there, unless it's left out of it. */
export const inCreate = (part: { create?: false }, env: Pick<FormEnv, "create">) => !env.create || env.create.all || part.create !== false;

/** Whether "show only when" conditions hold for a record. */
export function whenChecker(row: ViewRow, data: AppData): (w: LayoutWhen | undefined) => boolean {
	const ctx: WhenContext = { types: data.ctx.types, groups: data.ctx.groups, dates: data.ctx.dates, today: data.ctx.today, resolve: (lp) => data.ctx.resolve(lp, row.path), view: data.ctx, path: row.path };
	return (w) => !w || evalWhen(w, row.type, row.frontmatter, ctx);
}

/** A record as a one-row view: every field's cell, worked out (and formatted) as the table does, and its problems by key. */
export function recordCells(row: ViewRow, data: AppData): { cells: Record<string, Cell>; columns: Map<string, ResolvedColumn>; problems: Map<string, FieldProblem[]> } {
	const def: ViewDef = { ...emptyView([row.type.key]), columns: [NAME_COLUMN, columnFromId("status"), columnFromId("tags"), ...row.type.fields.map((f) => fieldColumn(f.key))] };
	const result = runView(def, [row], data.ctx);
	const problems = new Map<string, FieldProblem[]>();
	for (const p of data.problems(row)) problems.set(p.key, [...(problems.get(p.key) ?? []), p]);
	return { cells: result.rows[0]?.cells ?? {}, columns: result.known, problems };
}

export const useRecordCells = (row: ViewRow, data: AppData) => useMemo(() => recordCells(row, data), [row, data]);
