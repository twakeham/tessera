/**
 * "Show only when" / "Required when": conditions on a record's own values, all or any of which must hold. Each row is
 * a field, an operator that suits it, and a value (a choice's options, a date, a record…). Rows that can't be used yet
 * say why; they're ignored until they're fixed.
 */
import { choiceColor, statusColorAmong } from "@tessera/core/colors";
import { todayDays, whenColumns } from "@tessera/core/formConditions";
import { whenParts, type LayoutCondition, type LayoutWhen } from "@tessera/core/formLayout";
import { asArray } from "@tessera/core/links";
import { typeMatchesTarget, type EntityTypeDef, type GroupDef } from "@tessera/core/types";
import { conditionIssue, dateValue, NEEDS_VALUE, NO_THIS_NOTE, OPERATORS, THIS_NOTE, thisValue, thisValueColumn, type Condition, type ResolvedColumn, type ValueKind } from "@tessera/core/views";
import { isoDateAdapter, type DateAdapter } from "@tessera/core/dates";
import { useMemo, useRef, useState, type ReactNode } from "react";
import type { AppData } from "../../lib/records";
import { Icon } from "../Icon";
import { useDismiss } from "../useDismiss";

type OpValue = (typeof OPERATORS)[keyof typeof OPERATORS][number]["value"];

export function WhenEditor({
	when,
	type,
	types,
	groups,
	data,
	exclude,
	addText = "Add a condition",
	lead = "Only when",
	onChange,
}: {
	when: LayoutWhen | undefined;
	type: EntityTypeDef;
	types: EntityTypeDef[];
	groups: GroupDef[];
	data?: AppData;
	/** a field that can't be tested (the field a "required when" is on) */
	exclude?: string;
	addText?: string;
	/** words before "all / any of these" */
	lead?: string;
	/** undefined once the last condition goes */
	onChange: (w: LayoutWhen | undefined) => void;
}) {
	const columns = useMemo(() => whenColumns(type, { types, groups }).filter((c) => !c.invalid && !(exclude && c.field?.key === exclude)), [type, types, groups, exclude]);
	const byId = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
	const { mode, items } = when ? whenParts(when) : { mode: "all" as const, items: [] };
	const put = (m: "all" | "any", list: LayoutCondition[]) => onChange(list.length ? (m === "all" ? { all: list } : { any: list }) : undefined);
	const first = (): LayoutCondition => {
		const col = columns[0];
		return { field: col?.id ?? "", op: col ? OPERATORS[col.kind][0].op : "" };
	};
	const dates = { dates: data?.ctx.dates ?? isoDateAdapter, today: data?.ctx.today ?? todayDays() };

	if (!columns.length) return <span className="ts-faint">The type has no fields to test.</span>;
	return (
		<div className="ts-when">
			{items.length > 1 && (
				<div className="ts-when-head">
					<span>{lead}</span>
					<select className="ts-input is-narrow" aria-label="Match all or any" value={mode} onChange={(e) => put(e.target.value as "all" | "any", items)}>
						<option value="all">all</option>
						<option value="any">any</option>
					</select>
					<span>of these hold:</span>
				</div>
			)}
			{items.map((c, i) => (
				<ConditionRow
					key={i}
					label={`Condition ${i + 1}`}
					cond={c}
					columns={columns}
					byId={byId}
					typeKeys={[type.key]}
					data={data}
					dates={dates}
					onChange={(next) => put(mode, next ? items.map((x, j) => (j === i ? next : x)) : items.filter((_, j) => j !== i))}
				/>
			))}
			<button type="button" className="ts-btn is-small" onClick={() => put(mode, [...items, first()])}>
				<Icon name="plus" size={14} />
				{items.length ? "Add another" : addText}
			</button>
		</div>
	);
}

/**
 * One condition: a field (grouped under headings when `columns` have them), a test that suits it, and a value.
 * `label` names it for screen readers ("Condition 2"); `typeKeys`: the types whose records' values are offered (null:
 * any); `thisRecord`: links can be to "this record" (in a roll-up's filter, the record it's on); `host`: the columns of
 * the record a view is shown on (a form's), whose values can be used ("this record's Start").
 */
export function ConditionRow({
	label,
	cond,
	columns,
	byId,
	typeKeys,
	data,
	dates,
	thisRecord,
	host,
	autoFocus,
	onChange,
}: {
	label: string;
	cond: Condition;
	columns: (ResolvedColumn | { col: ResolvedColumn; group: string })[];
	byId: Map<string, ResolvedColumn>;
	typeKeys: string[] | null;
	data?: AppData;
	dates: { dates: DateAdapter; today: number };
	thisRecord?: boolean;
	host?: ResolvedColumn[];
	autoFocus?: boolean;
	onChange: (c: Condition | null) => void;
}) {
	const col = byId.get(cond.field);
	const ops = col ? OPERATORS[col.kind] : [];
	const op = ops.find((o) => o.op === cond.op);
	// In a roll-up, "this record" is always there.
	const checked = thisRecord && Array.isArray(cond.value) ? { ...cond, value: cond.value.map((v) => (v === THIS_NOTE ? "{record}" : v)) } : cond;
	const found = conditionIssue(checked, byId, dates);
	// On a form, so is the record its values come from.
	const issue = host && found === NO_THIS_NOTE ? null : found;
	const incomplete = issue === NEEDS_VALUE;
	const grouped = columns.map((c) => ("col" in c ? c : { col: c, group: "" }));
	const headings = [...new Set(grouped.map((c) => c.group))];
	const option = (c: ResolvedColumn) => (
		<option key={c.id} value={c.id}>
			{c.label}
		</option>
	);
	return (
		<div className={`ts-when-row${issue ? (incomplete ? " is-incomplete" : " is-invalid") : ""}`} role="group" aria-label={label}>
			<select
				className="ts-input"
				aria-label={`${label}: field`}
				value={col ? cond.field : ""}
				onChange={(e) => {
					const next = byId.get(e.target.value);
					if (next) onChange({ field: next.id, op: OPERATORS[next.kind][0].op });
				}}
			>
				{!col && <option value="">{cond.field ? `${cond.field} (missing)` : "Choose…"}</option>}
				{headings.length > 1 || headings[0]
					? headings.map((h) => (
							<optgroup key={h} label={h}>
								{grouped.filter((c) => c.group === h).map((c) => option(c.col))}
							</optgroup>
						))
					: grouped.map((c) => option(c.col))}
			</select>
			{col && (
				<select
					className="ts-input"
					aria-label={`${label}: test`}
					value={op ? cond.op : ""}
					onChange={(e) => {
						const same = ops.find((o) => o.op === e.target.value)?.value === op?.value;
						onChange({ field: cond.field, op: e.target.value, ...(same && cond.value !== undefined ? { value: cond.value } : {}) });
					}}
				>
					{!op && <option value="">{cond.op || "Choose…"}</option>}
					{ops.map((o) => (
						<option key={o.op} value={o.op}>
							{o.label}
						</option>
					))}
				</select>
			)}
			{col && op && <ValueInput kind={op.value} col={col} label={`${label}: value`} value={cond.value} typeKeys={typeKeys} data={data} dates={dates} thisRecord={thisRecord} host={host} autoFocus={autoFocus} onChange={(v) => onChange({ ...cond, value: v })} />}
			<button type="button" className="ts-icon-btn" aria-label={`Remove ${label.charAt(0).toLowerCase()}${label.slice(1)}`} onClick={() => onChange(null)}>
				<Icon name="x" size={14} />
			</button>
			{issue && (
				<div className="ts-when-issue" role="note">
					<Icon name={incomplete ? "info" : "triangle-alert"} size={13} />
					{issue} It's ignored until {incomplete ? "it has one" : "it's fixed"}.
				</div>
			)}
		</div>
	);
}

const asNumber = (s: string): unknown => {
	const x = Number(s);
	return s.trim() !== "" && Number.isFinite(x) ? x : s;
};
const text = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/** The kinds of the record's columns whose values suit a value of this kind. */
const SUITS: Partial<Record<OpValue, ValueKind[]>> = { text: ["text", "choice"], number: ["number"], date: ["date"], choices: ["choice", "multi"], links: ["links"] };
/** The host record's columns whose values a condition of this kind can use. */
const ownOptions = (kind: OpValue, host: ResolvedColumn[] | undefined) => (host ?? []).filter((h) => SUITS[kind]?.includes(h.kind));
const ownLabel = (id: string, host: ResolvedColumn[] | undefined) => `This record's ${host?.find((h) => h.id === id)?.label ?? id}`;

/** A "this record's …" value standing in for a typed one: a chip, removed to type a value again. */
function OwnChip({ id, host, onRemove }: { id: string; host?: ResolvedColumn[]; onRemove: () => void }) {
	const name = ownLabel(id, host);
	return (
		<span className="ts-chip">
			<Icon name="locate" size={13} />
			<span className="ts-chip-name">{name}</span>
			<button type="button" className="ts-chip-remove" aria-label={`Remove ${name}`} onClick={onRemove}>
				<Icon name="x" size={12} />
			</button>
		</span>
	);
}

/** A menu of the record's own values to use (none when there are none that suit). */
function OwnPicker({ label, options, onPick }: { label: string; options: ResolvedColumn[]; onPick: (id: string) => void }) {
	if (!options.length) return null;
	return (
		<select className="ts-input is-narrow ts-when-own" aria-label={`${label}: this record's`} value="" onChange={(e) => e.target.value && onPick(e.target.value)}>
			<option value="">This record's…</option>
			{options.map((h) => (
				<option key={h.id} value={h.id}>
					{h.label}
				</option>
			))}
		</select>
	);
}

function ValueInput({
	kind,
	col,
	label,
	value,
	typeKeys,
	data,
	dates,
	thisRecord,
	host,
	autoFocus,
	onChange,
}: {
	kind: OpValue;
	col: ResolvedColumn;
	label: string;
	value: unknown;
	typeKeys: string[] | null;
	data?: AppData;
	dates: { dates: DateAdapter; today: number };
	thisRecord?: boolean;
	host?: ResolvedColumn[];
	autoFocus?: boolean;
	onChange: (v: unknown) => void;
}) {
	const own = ownOptions(kind, host);
	// One value (text, a number, a date) that's the record's own: shown as such.
	const ownId = thisValueColumn(value);
	if (ownId !== null && (kind === "text" || kind === "number" || kind === "date")) return <OwnChip id={ownId} host={host} onRemove={() => onChange(undefined)} />;
	const scalar = (input: ReactNode) =>
		own.length ? (
			<span className="ts-inline">
				{input}
				<OwnPicker label={label} options={own} onPick={(id) => onChange(thisValue(id))} />
			</span>
		) : (
			input
		);
	switch (kind) {
		case "none":
			return null;
		case "text":
			return scalar(<input className="ts-input" aria-label={label} value={text(value)} placeholder="Text" autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />);
		case "number":
			return scalar(<input className="ts-input is-number" inputMode="decimal" aria-label={label} value={text(value)} autoFocus={autoFocus} onChange={(e) => onChange(asNumber(e.target.value))} />);
		case "numrange": {
			const [a, b] = Array.isArray(value) ? value : [value, undefined];
			return (
				<span className="ts-inline">
					<input className="ts-input is-number" inputMode="decimal" aria-label={`${label} from`} placeholder="any" value={text(a)} onChange={(e) => onChange([asNumber(e.target.value), b ?? ""])} />
					<span className="ts-faint">and</span>
					<input className="ts-input is-number" inputMode="decimal" aria-label={`${label} to`} placeholder="any" value={text(b)} onChange={(e) => onChange([a ?? "", asNumber(e.target.value)])} />
				</span>
			);
		}
		case "date":
			return scalar(<DateInput label={label} value={value} dates={dates} autoFocus={autoFocus} onChange={onChange} />);
		case "range": {
			const [a, b] = Array.isArray(value) ? value : [value, undefined];
			return (
				<span className="ts-inline">
					<DateInput label={`${label} from`} value={a} dates={dates} onChange={(v) => onChange([v, b ?? ""])} />
					<span className="ts-faint">and</span>
					<DateInput label={`${label} to`} value={b} dates={dates} onChange={(v) => onChange([a ?? "", v])} />
				</span>
			);
		}
		case "bool":
			return (
				<select className="ts-input" aria-label={label} value={value === true || value === "true" ? "true" : value === false || value === "false" ? "false" : ""} onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value === "true")}>
					<option value="">Choose…</option>
					<option value="true">Yes</option>
					<option value="false">No</option>
				</select>
			);
		case "choices":
			return <ChoiceValues label={label} col={col} value={value} typeKeys={typeKeys} data={data} own={own} host={host} autoFocus={autoFocus} onChange={onChange} />;
		case "links":
			return <LinkValues label={label} col={col} value={value} data={data} thisRecord={thisRecord} own={own} host={host} autoFocus={autoFocus} onChange={onChange} />;
	}
	return null;
}

/** A date, or relative to today ("today", "-7d", "+1m"), with what it means now. */
function DateInput({ label, value, dates, autoFocus, onChange }: { label: string; value: unknown; dates: { dates: DateAdapter; today: number }; autoFocus?: boolean; onChange: (v: string) => void }) {
	const t = text(value);
	const d = t ? dateValue(t, dates) : null;
	return (
		<span className="ts-when-date">
			<input className="ts-input" aria-label={label} value={t} placeholder="2026-01-31, today, -7d" autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
			{t && <span className={d === null ? "ts-error" : "ts-faint"}>{d === null ? "not a date" : dates.dates.format(d, "short")}</span>}
		</span>
	);
}

/** Options to tick: a choice field's, the statuses, or (lists and tags) the values records of `typeKeys` (null: any) have; and the record's own (`own`). */
function ChoiceValues({ label, col, value, typeKeys, data, own = [], host, autoFocus, onChange }: { label: string; col: ResolvedColumn; value: unknown; typeKeys: string[] | null; data?: AppData; own?: ResolvedColumn[]; host?: ResolvedColumn[]; autoFocus?: boolean; onChange: (v: string[]) => void }) {
	const chosen = asArray(value).map(String);
	const keys = typeKeys?.join("|");
	const options = useMemo(() => {
		if (col.options?.length) return col.options;
		const of = new Set(keys?.split("|"));
		const seen = new Set<string>();
		for (const r of data?.rows ?? []) if (keys === undefined || of.has(r.type.key)) for (const v of asArray(col.id === "tags" ? r.tags : r.frontmatter[col.field?.key ?? ""])) seen.add(String(v));
		return [...seen].sort((a, b) => a.localeCompare(b));
	}, [col, data, keys]);
	const status = col.def.kind === "builtin" && col.def.key === "status";
	const types = (data?.ctx.types ?? []).filter((t) => !typeKeys || typeKeys.includes(t.key));
	const tint = (o: string) => (status ? statusColorAmong(o, types, data?.ctx.groups ?? []) : choiceColor(col.field, o));
	const all = [...options, ...chosen.filter((c) => !options.includes(c) && thisValueColumn(c) === null)];
	return (
		<span className="ts-when-options" role="group" aria-label={label}>
			{all.length === 0 && !own.length && <span className="ts-faint">No values yet.</span>}
			{chosen
				.filter((c) => thisValueColumn(c) !== null)
				.map((c) => (
					<OwnChip key={c} id={thisValueColumn(c)!} host={host} onRemove={() => onChange(chosen.filter((x) => x !== c))} />
				))}
			{all.map((o, i) => {
				const on = chosen.includes(o);
				const c = tint(o);
				return (
					<button key={o} type="button" aria-pressed={on} autoFocus={autoFocus && i === 0} className={`ts-when-option${on ? " is-on" : ""}${c ? ` ts-c-${c}` : ""}`} onClick={() => onChange(on ? chosen.filter((x) => x !== o) : [...chosen, o])}>
						{on && <Icon name="check" size={12} />}
						{o}
					</button>
				);
			})}
			<OwnPicker label={label} options={own.filter((h) => !chosen.includes(thisValue(h.id)))} onPick={(id) => onChange([...chosen, thisValue(id)])} />
		</span>
	);
}

/** Records to link to: chips, and a search over the records the field can link to (and, on a form, the record's own links). */
function LinkValues({ label, col, value, data, thisRecord, own = [], host, autoFocus, onChange }: { label: string; col: ResolvedColumn; value: unknown; data?: AppData; thisRecord?: boolean; own?: ResolvedColumn[]; host?: ResolvedColumn[]; autoFocus?: boolean; onChange: (v: string[]) => void }) {
	const ids = asArray(value).map(String);
	const [query, setQuery] = useState("");
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLSpanElement>(null);
	useDismiss(ref, () => setOpen(false));
	const targets = col.def.kind === "incoming" ? [col.def.type] : col.field?.targets;
	const matches = useMemo(() => {
		const q = query.trim().toLowerCase();
		return (data?.rows ?? [])
			.filter((r) => typeMatchesTarget(r.type, targets) && !ids.includes(r.path) && (!q || r.name.toLowerCase().includes(q)))
			.sort((a, b) => a.name.localeCompare(b.name))
			.slice(0, 30);
	}, [data, targets, ids, query]);
	return (
		<span className="ts-when-links" ref={ref}>
			{ids.map((id) => {
				const ownId = thisValueColumn(id);
				if (ownId !== null) return <OwnChip key={id} id={ownId} host={host} onRemove={() => onChange(ids.filter((x) => x !== id))} />;
				if (id === THIS_NOTE)
					return (
						<span key={id} className="ts-chip">
							<Icon name="locate" size={13} />
							<span className="ts-chip-name">This record</span>
							<button type="button" className="ts-chip-remove" aria-label="Remove This record" onClick={() => onChange(ids.filter((x) => x !== id))}>
								<Icon name="x" size={12} />
							</button>
						</span>
					);
				const r = data?.byId.get(id);
				return (
					<span key={id} className={`ts-chip${r ? "" : " is-missing"}`}>
						{r && <Icon name={r.type.icon} size={13} color={r.type.color} />}
						<span className="ts-chip-name">{r?.name ?? id}</span>
						<button type="button" className="ts-chip-remove" aria-label={`Remove ${r?.name ?? id}`} onClick={() => onChange(ids.filter((x) => x !== id))}>
							<Icon name="x" size={12} />
						</button>
					</span>
				);
			})}
			<span className="ts-picker-wrap">
				<input className="ts-input" aria-label={label} placeholder={ids.length ? "Add…" : "Choose a record…"} value={query} autoFocus={autoFocus} onFocus={() => setOpen(true)} onChange={(e) => (setQuery(e.target.value), setOpen(true))} />
				{open && (
					<div className="ts-popover ts-picker" role="listbox" aria-label="Records">
						{thisRecord && !ids.includes(THIS_NOTE) && !query.trim() && (
							<button
								type="button"
								role="option"
								aria-selected={false}
								className="ts-popover-item"
								onClick={() => {
									onChange([...ids, THIS_NOTE]);
									setQuery("");
								}}
							>
								<Icon name="locate" size={14} />
								<span className="ts-picker-name">This record</span>
							</button>
						)}
						{!query.trim() &&
							own
								.filter((h) => !ids.includes(thisValue(h.id)))
								.map((h) => (
									<button
										key={h.id}
										type="button"
										role="option"
										aria-selected={false}
										className="ts-popover-item"
										onClick={() => {
											onChange([...ids, thisValue(h.id)]);
											setQuery("");
										}}
									>
										<Icon name="locate" size={14} />
										<span className="ts-picker-name">{ownLabel(h.id, host)}</span>
									</button>
								))}
						{matches.map((r) => (
							<button
								key={r.path}
								type="button"
								role="option"
								aria-selected={false}
								className="ts-popover-item"
								onClick={() => {
									onChange([...ids, r.path]);
									setQuery("");
								}}
							>
								<Icon name={r.type.icon} size={14} color={r.type.color} />
								<span className="ts-picker-name">{r.name}</span>
							</button>
						))}
						{matches.length === 0 && <p className="ts-faint ts-popover-note">{query ? "No records match." : "No records to choose."}</p>}
					</div>
				)}
			</span>
		</span>
	);
}
