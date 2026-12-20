/**
 * Conditional formatting: the Format panel's rules (in priority order: dragged, switched off, duplicated, deleted,
 * each with how many rows it matches), and the dialog a rule is made or changed in (the view shows it as you go).
 */
import { HIGHLIGHT_KIND_LABEL, moveRule, newHighlightRule, ruleLook, scalable } from "@tessera/core/highlights";
import type { FilterColumn } from "@tessera/core/viewFilters";
import { filterText, HIGHLIGHT_COLORS, HIGHLIGHT_ICONS, ROW_TARGET, type HighlightColor, type HighlightKind, type HighlightRule, type HighlightStyle, type ResolvedColumn, type ScaleBound, type ViewDef } from "@tessera/core/views";
import type { ReactNode } from "react";
import { paint } from "../../lib/highlight";
import type { AppData } from "../../lib/records";
import { Setting } from "../build/controls";
import { Toggle } from "../build/fieldControls";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { FilterEditor } from "./FilterEditor";
import { Levels } from "./SortGroupPanels";

const KINDS: HighlightKind[] = ["highlight", "bar", "scale"];
const ICON_NAMES: Record<string, string> = {
	"alert-triangle": "Warning",
	"alert-circle": "Alert",
	"check-circle": "Tick",
	clock: "Clock",
	flag: "Flag",
	star: "Star",
	flame: "Flame",
	"circle-dot": "Dot",
	"x-circle": "Cross",
	lock: "Lock",
};
const rowsText = (n: number) => (n === 1 ? "1 row" : `${n} rows`);

/** A rule's colour, for its swatch in the list. */
function swatchOf(rule: HighlightRule): string {
	if (rule.kind === "bar") return paint(rule.bar?.color ?? "blue");
	if (rule.kind === "scale") {
		const cs = (rule.scale?.colors ?? ["red", "yellow", "green"]).map(paint);
		return `linear-gradient(to right, ${cs.join(", ")})`;
	}
	return paint(rule.style.fill ?? rule.style.text ?? "grey");
}

/** The Format panel: the view's rules, and buttons to add one of each kind. */
export function FormatPanel({
	def,
	counts,
	known,
	columns,
	onDef,
	onEdit,
	onAdd,
}: {
	def: ViewDef;
	/** per rule: how many shown rows its conditions match */
	counts: number[];
	known: Map<string, ResolvedColumn>;
	/** the table's shown columns (data bars and colour scales go on number and date ones) */
	columns: ResolvedColumn[];
	onDef: (d: ViewDef) => void;
	onEdit: (index: number) => void;
	onAdd: (kind: HighlightKind) => void;
}) {
	const rules = def.highlight;
	const set = (highlight: HighlightRule[]) => onDef({ ...def, highlight });
	const labelOf = (id: string) => known.get(id)?.label ?? id;
	const canScale = columns.some(scalable);
	return (
		<div className="ts-levels-panel ts-format-panel">
			{rules.length === 0 && <p className="ts-faint">No formatting yet. Highlight rows or cells that match conditions, or add data bars and colour scales to number and date columns.</p>}
			<Levels count={rules.length} name={(i) => `rule ${i + 1}`} onMove={(a, b) => set(moveRule(rules, a, b))}>
				{(i) => {
					const rule = rules[i];
					const look = ruleLook(rule, labelOf);
					return (
						<>
							<Toggle label={`${look}: on`} value={!rule.off} onChange={(on) => set(rules.map((r, j) => (j === i ? (on ? (({ off: _, ...rest }) => rest)(r) : { ...r, off: true }) : r)))} />
							<button type="button" className={`ts-rule${rule.off ? " is-off" : ""}`} aria-label={`Edit rule ${i + 1}: ${look}`} onClick={() => onEdit(i)}>
								<span className="ts-rule-swatch" style={{ background: swatchOf(rule) }} />
								<span className="ts-rule-text">
									<span className="ts-rule-look">{rule.name || look}</span>
									<span className="ts-faint">{rule.when.items.length ? `When ${filterText(rule.when, known)}` : "Every row"}</span>
								</span>
							</button>
							<span className="ts-rule-count ts-faint" title="Rows shown that its conditions match">
								{rowsText(counts[i] ?? 0)}
							</span>
							<button type="button" className="ts-icon-btn" aria-label={`Duplicate rule ${i + 1}`} title="Duplicate" onClick={() => set([...rules.slice(0, i + 1), structuredClone(rule), ...rules.slice(i + 1)])}>
								<Icon name="copy" size={14} />
							</button>
							<button type="button" className="ts-icon-btn" aria-label={`Delete rule ${i + 1}`} title="Delete" onClick={() => set(rules.filter((_, j) => j !== i))}>
								<Icon name="trash-2" size={14} />
							</button>
						</>
					);
				}}
			</Levels>
			{rules.length > 1 && <p className="ts-faint ts-format-note">Rules apply in this order: the first that matches a row or cell wins.</p>}
			<div className="ts-filter-foot">
				<button type="button" className="ts-btn is-small" onClick={() => onAdd("highlight")}>
					<Icon name="highlighter" size={14} /> Highlight
				</button>
				<button type="button" className="ts-btn is-small" disabled={!canScale} title={canScale ? undefined : "Needs a number or date column"} onClick={() => onAdd("bar")}>
					<Icon name="chart-bar" size={14} /> Data bar
				</button>
				<button type="button" className="ts-btn is-small" disabled={!canScale} title={canScale ? undefined : "Needs a number or date column"} onClick={() => onAdd("scale")}>
					<Icon name="palette" size={14} /> Colour scale
				</button>
			</div>
		</div>
	);
}

/** A palette colour picker: a swatch per colour (and "None" when it's optional). */
function Swatches({ label, value, none, onChange }: { label: string; value: HighlightColor | undefined; none?: boolean; onChange: (c: HighlightColor | undefined) => void }) {
	return (
		<div className="ts-swatches" role="radiogroup" aria-label={label}>
			{none && (
				<button type="button" role="radio" aria-checked={!value} aria-label="None" title="None" className="ts-swatch is-none" onClick={() => onChange(undefined)}>
					<Icon name="ban" size={12} />
				</button>
			)}
			{HIGHLIGHT_COLORS.map((c) => (
				<button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} title={c} className="ts-swatch" style={{ background: paint(c) }} onClick={() => onChange(c)} />
			))}
		</div>
	);
}

type BoundMode = "auto" | "number" | "percentile" | "date";
const modeOf = (b: ScaleBound | undefined): BoundMode => (b === undefined || b === "auto" ? "auto" : typeof b === "number" ? "number" : /^p\d+(\.\d+)?$/.test(b) ? "percentile" : "date");

/** A data bar's or colour scale's end: automatic, a number (or date, for date columns), or a percentile. */
function BoundInput({ label, value, isDate, onChange }: { label: string; value: ScaleBound | undefined; isDate: boolean; onChange: (b: ScaleBound | undefined) => void }) {
	const mode = modeOf(value);
	const text = mode === "auto" ? "" : mode === "percentile" ? String(value).slice(1) : String(value);
	const set = (m: BoundMode, t: string) => {
		if (m === "auto") return onChange(undefined);
		if (m === "number") return onChange(t.trim() && Number.isFinite(Number(t)) ? Number(t) : 0);
		if (m === "percentile") return onChange(`p${Math.max(0, Math.min(100, Number(t) || 50))}`);
		onChange(t.trim() || "today");
	};
	return (
		<span className="ts-bound">
			<select className="ts-input is-narrow" aria-label={label} value={mode} onChange={(e) => set(e.target.value as BoundMode, e.target.value === mode ? text : "")}>
				<option value="auto">Automatic</option>
				<option value={isDate ? "date" : "number"}>{isDate ? "Date" : "Number"}</option>
				<option value="percentile">Percentile</option>
			</select>
			{mode !== "auto" && (
				<input
					className="ts-input ts-bound-value"
					aria-label={`${label}: ${mode}`}
					value={text}
					placeholder={mode === "date" ? "today, +30d, 2027-01-31" : mode === "percentile" ? "50" : "0"}
					onChange={(e) => set(mode, e.target.value)}
				/>
			)}
		</span>
	);
}

/**
 * A rule being made or changed: its kind, what it applies to, its conditions and its look. Every change goes to
 * `onChange` (the view shows it at once); Save keeps it, Cancel or Escape puts the view back.
 */
export function RuleDialog({
	rule,
	isNew,
	count,
	columns,
	shown,
	typeKeys,
	data,
	host,
	onChange,
	onSave,
	onClose,
}: {
	rule: HighlightRule;
	isNew: boolean;
	/** how many shown rows its conditions match */
	count: number;
	/** the columns conditions can test */
	columns: FilterColumn[];
	/** the table's shown columns */
	shown: ResolvedColumn[];
	typeKeys: string[];
	data: AppData;
	/** a view on a form: the columns of the record it's on ("this record", "this record's …") */
	host?: ResolvedColumn[];
	onChange: (r: HighlightRule) => void;
	onSave: () => void;
	onClose: () => void;
}) {
	const kind = rule.kind ?? "highlight";
	const targets = kind === "highlight" ? shown.filter((c) => !c.invalid) : shown.filter(scalable);
	const target = shown.find((c) => c.id === rule.target);
	const isDate = target?.kind === "date";
	const setStyle = (patch: Partial<HighlightStyle>) => {
		const style: HighlightStyle = { ...rule.style, ...patch };
		for (const k of Object.keys(patch) as (keyof HighlightStyle)[]) if (style[k] === undefined || style[k] === false) delete style[k];
		onChange({ ...rule, style });
	};
	const switchKind = (k: HighlightKind) => {
		if (k === kind) return;
		const keep = k === "highlight" ? rule.target : scalable(target ?? { kind: "text", invalid: undefined }) ? rule.target : (shown.find(scalable)?.id ?? rule.target);
		const next = newHighlightRule(k, keep, rule.when);
		onChange(rule.name ? { ...next, name: rule.name } : next);
	};
	const toggles: { key: "bold" | "italic" | "strike"; label: string; icon: string }[] = [
		{ key: "bold", label: "Bold", icon: "bold" },
		{ key: "italic", label: "Italic", icon: "italic" },
		{ key: "strike", label: "Strikethrough", icon: "strikethrough" },
	];
	let look: ReactNode;
	if (kind === "highlight")
		look = (
			<>
				<Setting label="Fill">
					<Swatches label="Fill" value={rule.style.fill} none onChange={(fill) => setStyle({ fill })} />
				</Setting>
				<Setting label="Text">
					<Swatches label="Text colour" value={rule.style.text} none onChange={(text) => setStyle({ text })} />
					<div className="ts-segmented ts-text-styles" role="group" aria-label="Text style">
						{toggles.map((t) => (
							<button key={t.key} type="button" aria-pressed={!!rule.style[t.key]} aria-label={t.label} title={t.label} className={rule.style[t.key] ? "is-on" : undefined} onClick={() => setStyle({ [t.key]: !rule.style[t.key] })}>
								<Icon name={t.icon} size={14} />
							</button>
						))}
					</div>
				</Setting>
				<Setting label="Icon" hint={rule.target === ROW_TARGET ? "A row's icon shows beside its name." : undefined}>
					<select className="ts-input" aria-label="Icon" value={rule.style.icon ?? ""} onChange={(e) => setStyle({ icon: e.target.value || undefined })}>
						<option value="">None</option>
						{HIGHLIGHT_ICONS.map((i) => (
							<option key={i} value={i}>
								{ICON_NAMES[i] ?? i}
							</option>
						))}
					</select>
				</Setting>
			</>
		);
	else if (kind === "bar") {
		const bar = rule.bar ?? {};
		const setBar = (patch: Partial<NonNullable<HighlightRule["bar"]>>) => {
			const next = { ...bar, ...patch };
			for (const k of Object.keys(patch) as (keyof typeof next)[]) if (next[k] === undefined || next[k] === false) delete next[k];
			onChange({ ...rule, bar: next });
		};
		look = (
			<>
				<Setting label="Colour">
					<Swatches label="Bar colour" value={bar.color ?? "blue"} onChange={(color) => setBar({ color })} />
				</Setting>
				{!isDate && (
					<Setting label="Below zero">
						<Swatches label="Negative colour" value={bar.negative ?? "red"} onChange={(negative) => setBar({ negative })} />
					</Setting>
				)}
				<Setting label="From">
					<BoundInput label="Bar starts at" value={bar.min} isDate={isDate} onChange={(min) => setBar({ min })} />
				</Setting>
				<Setting label="To">
					<BoundInput label="Bar ends at" value={bar.max} isDate={isDate} onChange={(max) => setBar({ max })} />
				</Setting>
				<label className="ts-check-row">
					<input type="checkbox" checked={!!bar.gradient} onChange={(e) => setBar({ gradient: e.target.checked })} />
					Fade towards the end
				</label>
				<label className="ts-check-row">
					<input type="checkbox" checked={!!bar.barOnly} onChange={(e) => setBar({ barOnly: e.target.checked })} />
					Show only the bar
				</label>
			</>
		);
	} else {
		const scale = rule.scale ?? { colors: ["red", "yellow", "green"] };
		const setScale = (patch: Partial<NonNullable<HighlightRule["scale"]>>) => {
			const next = { ...scale, ...patch };
			for (const k of Object.keys(patch) as (keyof typeof next)[]) if (next[k] === undefined) delete next[k];
			onChange({ ...rule, scale: next });
		};
		const three = scale.colors.length === 3;
		const setColor = (i: number, c: HighlightColor | undefined) => c && setScale({ colors: scale.colors.map((x, j) => (j === i ? c : x)) });
		look = (
			<>
				<Setting label="Low">
					<Swatches label="Low colour" value={scale.colors[0]} onChange={(c) => setColor(0, c)} />
					<BoundInput label="Low at" value={scale.min} isDate={isDate} onChange={(min) => setScale({ min })} />
				</Setting>
				<label className="ts-check-row">
					<input
						type="checkbox"
						checked={three}
						onChange={(e) => {
							const { mid: _, ...rest } = scale;
							onChange({ ...rule, scale: e.target.checked ? { ...rest, colors: [scale.colors[0], "yellow", scale.colors[scale.colors.length - 1]] } : { ...rest, colors: [scale.colors[0], scale.colors[scale.colors.length - 1]] } });
						}}
					/>
					A middle colour
				</label>
				{three && (
					<Setting label="Middle">
						<Swatches label="Middle colour" value={scale.colors[1]} onChange={(c) => setColor(1, c)} />
						<BoundInput label="Middle at" value={scale.mid} isDate={isDate} onChange={(mid) => setScale({ mid })} />
					</Setting>
				)}
				<Setting label="High">
					<Swatches label="High colour" value={scale.colors[scale.colors.length - 1]} onChange={(c) => setColor(scale.colors.length - 1, c)} />
					<BoundInput label="High at" value={scale.max} isDate={isDate} onChange={(max) => setScale({ max })} />
				</Setting>
			</>
		);
	}

	return (
		<Modal title={isNew ? "New format rule" : "Format rule"} onClose={onClose} className="ts-rule-dialog">
			<div className="ts-calc-body">
				<Setting label="Kind">
					<div className="ts-segmented" role="radiogroup" aria-label="Kind">
						{KINDS.map((k) => (
							<button
								key={k}
								type="button"
								role="radio"
								aria-checked={kind === k}
								className={kind === k ? "is-on" : undefined}
								disabled={k !== "highlight" && !shown.some(scalable)}
								onClick={() => switchKind(k)}
							>
								{HIGHLIGHT_KIND_LABEL[k]}
							</button>
						))}
					</div>
				</Setting>
				<Setting label={kind === "highlight" ? "Applies to" : "Column"}>
					<select className="ts-input" aria-label="Applies to" value={rule.target} onChange={(e) => onChange({ ...rule, target: e.target.value })}>
						{kind === "highlight" && <option value={ROW_TARGET}>The whole row</option>}
						{targets.map((c) => (
							<option key={c.id} value={c.id}>
								{kind === "highlight" ? `The ${c.label} cell` : c.label}
							</option>
						))}
					</select>
				</Setting>
				<Setting label={kind === "highlight" ? "When" : "Only on rows where"} hint={`Matches ${rowsText(count)} shown now.`}>
					<FilterEditor
						filter={rule.when}
						columns={columns}
						typeKeys={typeKeys}
						data={data}
						thisRecord={!!host}
						host={host}
						empty={kind === "highlight" ? "No conditions: every row." : "No conditions: every row with a value."}
						onChange={(when) => onChange({ ...rule, when })}
					/>
				</Setting>
				{look}
				<Setting label="Name" hint="Optional: shown in the Format panel instead of what the rule does.">
					<input className="ts-input" aria-label="Rule name" value={rule.name ?? ""} onChange={(e) => onChange(e.target.value ? { ...rule, name: e.target.value } : (({ name: _, ...rest }) => rest)(rule))} />
				</Setting>
			</div>
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button type="button" className="ts-btn is-primary" onClick={onSave}>
					{isNew ? "Add rule" : "Save"}
				</button>
			</footer>
		</Modal>
	);
}
