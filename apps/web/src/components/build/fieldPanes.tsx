/**
 * A field's settings beyond General: its kind's own (choices, a relation's targets, a roll-up, a formula), how it's
 * shown (display formats), and validation rules. Each takes the field and a `set` that changes it in the draft.
 */
import { isEmptyValue } from "@tessera/core/frontmatter";
import { hasValues, pruneValues } from "@tessera/core/choiceValues";
import { autoText, defaultKinds, linkedTypes, nextAutoNumber, type DefaultFrom } from "@tessera/core/defaults";
import { BOOLEAN_FORMATS, datePresetLabels, FIELD_DATE_PRESETS, FIELD_NUMBER_PRESETS, formattedKind, formatValue, showDate, urlText, type FormatEnv } from "@tessera/core/fieldFormats";
import { todayDays } from "@tessera/core/formConditions";
import { compile, FormulaError, FTYPE_LABEL, FTYPES, toDisplay, toStored, type FType } from "@tessera/core/formula";
import { boundDays, DATE_COMPARE_LABELS, ruleGroups, takesUnique, type DateCompareOp, type FieldRules } from "@tessera/core/rules";
import { isCalculated, storedFields, type EntityTypeDef, type FieldDef, type FieldKind, type GroupDef } from "@tessera/core/types";
import { AGG_FIELD_KINDS, calcCell, calcInfo, fieldColumn, formatCell, formulaRefColumns, linkTyping, resolveColumn, rollupFilterColumns, rollupSources, ROLLUP_AGGS, typeViewDef, type Cell, type ResolvedColumn, type RollupAgg, type RollupDef, type ViewRow } from "@tessera/core/views";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AppData } from "../../lib/records";
import { Icon } from "../Icon";
import { FilterEditor } from "../views/FilterEditor";
import { Setting } from "./controls";
import { ChoicesInput, NumberBox, Segmented, TargetPicker, Toggle } from "./fieldControls";
import { FormulaEditor, type FormulaCheck } from "./FormulaEditor";
import { WhenEditor } from "./WhenEditor";

/** What a field pane works with. */
export interface FieldEnv {
	type: EntityTypeDef;
	types: EntityTypeDef[];
	groups: GroupDef[];
	field: FieldDef;
	index: number;
	/** change the field (and, with `t`, its type) in the draft; changes with the same tag are one undo step */
	set: (fn: (f: FieldDef, t: EntityTypeDef) => void, tag?: string) => void;
	problems: (what: string) => string[];
	data?: AppData;
	/** a record of the type, for previews */
	sample?: ViewRow;
}

export const KIND_INFO: Record<FieldKind, { label: string; icon: string; desc: string }> = {
	text: { label: "Text", icon: "type", desc: "A single line of text" },
	textarea: { label: "Long text", icon: "align-left", desc: "Several lines of text" },
	number: { label: "Number", icon: "hash", desc: "A number, such as a budget" },
	date: { label: "Date", icon: "calendar", desc: "A date" },
	select: { label: "Choice", icon: "list-checks", desc: "One value from a fixed list" },
	multiselect: { label: "Multiple choice", icon: "list-todo", desc: "Several values from a fixed list" },
	list: { label: "List", icon: "list", desc: "Several free values" },
	boolean: { label: "Checkbox", icon: "square-check", desc: "Yes or no" },
	url: { label: "Link (URL)", icon: "globe", desc: "A web address or email" },
	relation: { label: "Relation", icon: "link", desc: "Links to other records" },
	rollup: { label: "Roll-up", icon: "sigma", desc: "Worked out from linked records: a count, a total, the latest date…" },
	formula: { label: "Formula", icon: "square-function", desc: "Worked out from this record's fields" },
};
export const KIND_ORDER: FieldKind[] = ["text", "textarea", "number", "date", "select", "multiselect", "list", "boolean", "url", "relation", "rollup", "formula"];

/** The tab for a kind's own settings ("Choices", "Relation"…), or null when it has none. */
export const kindPane = (kind: FieldKind): string | null => (kind === "select" || kind === "multiselect" ? "Choices" : kind === "relation" ? "Relation" : kind === "rollup" ? "Roll-up" : kind === "formula" ? "Formula" : null);

/** The kind a calculated field's result is formatted as, if it has one. */
export function calcFormatAs(t: EntityTypeDef, f: FieldDef, types: EntityTypeDef[], groups: GroupDef[]): FieldKind | undefined {
	if (!f.key) return undefined;
	const info = calcInfo(t, f, { types, groups });
	const kind = info && !info.invalid ? info.kind : null;
	return kind === "number" ? "number" : kind === "date" ? "date" : kind === "bool" ? "boolean" : undefined;
}

/** A field changed to another kind: settings the new kind can't use go; a calculated one gets a starting set-up. */
export function changeKind(x: FieldDef, kind: FieldKind, t: EntityTypeDef, types: EntityTypeDef[], groups: GroupDef[]) {
	x.kind = kind;
	delete x.default;
	delete x.format;
	if (kind === "list") x.multiple = true;
	if (kind === "relation" && !x.targets) x.targets = ["*"];
	if ((kind === "select" || kind === "multiselect") && !x.options) x.options = [];
	if (kind !== "select" && kind !== "multiselect") {
		delete x.colors;
		delete x.valued;
		delete x.values;
		delete x.showValues;
	}
	if (kind !== "relation") {
		delete x.targets;
		delete x.inverse;
		delete x.symmetric;
		delete x.labelled;
		if (kind !== "list") delete x.multiple;
	}
	if (isCalculated(x)) {
		delete x.required;
		delete x.options;
		delete x.defaultFrom;
		if (kind === "rollup") {
			delete x.formula;
			delete x.formulaType;
			const first = rollupSources(typeViewDef(t), { types, groups })[0];
			x.rollup ??= { via: first?.via ?? "", agg: "count" };
		} else {
			delete x.rollup;
			x.formula ??= "";
		}
	} else {
		delete x.rollup;
		delete x.formula;
		delete x.formulaType;
	}
	if (x.defaultFrom && !defaultKinds(x).includes(x.defaultFrom.kind)) delete x.defaultFrom;
	// Prune rules the new kind can't use (ruleGroups decides by kind).
	if (x.rules) {
		const g = ruleGroups(x);
		const r = x.rules;
		const keep: FieldRules = {};
		if (g.number) Object.assign(keep, { min: r.min, max: r.max, integer: r.integer });
		if (g.text) Object.assign(keep, { minLength: r.minLength, maxLength: r.maxLength, pattern: r.pattern, patternMessage: r.patternMessage });
		if (g.date) Object.assign(keep, { earliest: r.earliest, latest: r.latest, compare: r.compare });
		if (g.items) Object.assign(keep, { minItems: r.minItems, maxItems: r.maxItems });
		if (takesUnique(kind)) keep.unique = r.unique;
		if (!isCalculated(x)) keep.requiredWhen = r.requiredWhen;
		for (const k of Object.keys(keep) as (keyof FieldRules)[]) if (keep[k] === undefined || keep[k] === false) delete keep[k];
		if (Object.keys(keep).length) x.rules = keep;
		else delete x.rules;
	}
	// Relations can't be in the subtitle.
	if (kind === "relation" && t.card?.subtitle) t.card.subtitle = t.card.subtitle.filter((k) => k !== x.key);
}

// ---------------------------------------------------------------- defaults

const DEFAULT_LABELS: Record<"none" | "fixed" | DefaultFrom["kind"], string> = { none: "None", fixed: "A fixed value", relative: "Relative to today", linked: "From a linked record", auto: "The next number" };

/** A field's default for new records: a fixed value, a date relative to today, a linked record's value, or the next number. */
export function DefaultSetting({ env }: { env: FieldEnv }) {
	const { field: f, type, types, set, data } = env;
	const kinds = defaultKinds(f);
	if (!kinds.length) return null;
	const options: (keyof typeof DEFAULT_LABELS)[] = kinds.includes("fixed") ? kinds : ["none", ...kinds];
	const kind = f.defaultFrom?.kind ?? (kinds.includes("fixed") ? "fixed" : "none");
	const relations = type.fields.filter((x) => x !== f && x.kind === "relation" && x.key);
	const setFrom = (d: DefaultFrom | undefined) =>
		set((x) => {
			delete x.default;
			if (d) x.defaultFrom = d;
			else delete x.defaultFrom;
		});
	const choose = (k: keyof typeof DEFAULT_LABELS) =>
		setFrom(
			k === "relative"
				? { kind: "relative", spec: "today" }
				: k === "linked"
					? { kind: "linked", via: relations[0]?.key ?? "", field: "" }
					: k === "auto"
						? f.kind === "text"
							? { kind: "auto", pattern: `${(type.name || "N").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase() || "N"}-{n}`, pad: 4 }
							: { kind: "auto" }
						: undefined,
		);
	const d = f.defaultFrom;
	let detail: ReactNode = null;
	if (!d) {
		if (kinds.includes("fixed")) detail = <FixedDefault env={env} />;
	} else if (d.kind === "relative") {
		const days = data ? boundDays(d.spec, todayDays(), data.ctx.dates) : null;
		detail = (
			<div className="ts-inline">
				<input className="ts-input is-mono" aria-label="Days from today" value={d.spec} placeholder="today+14d" aria-invalid={days === null} onChange={(e) => setFrom({ ...d, spec: e.target.value.trim() })} />
				{days !== null && data && <span className="ts-faint">Today that's {showDate(days, data.env.dateFormat, data.env)}</span>}
			</div>
		);
	} else if (d.kind === "linked") {
		const via = relations.find((x) => x.key === d.via);
		const seen = new Set<string>();
		const fields = (via ? linkedTypes(via, types) : []).flatMap((t) => storedFields(t)).filter((x) => !seen.has(x.key) && seen.add(x.key));
		detail = (
			<div className="ts-inline">
				<select className="ts-input" aria-label="Through the relation field" value={d.via} onChange={(e) => setFrom({ ...d, via: e.target.value })}>
					{!via && <option value="">Choose a relation field…</option>}
					{relations.map((x) => (
						<option key={x.key} value={x.key}>
							{x.label || x.key}
						</option>
					))}
				</select>
				<span className="ts-faint">record's</span>
				<select className="ts-input" aria-label="Field to copy" value={d.field} onChange={(e) => setFrom({ ...d, field: e.target.value })}>
					{!fields.some((x) => x.key === d.field) && <option value="">{d.field ? `${d.field} (not found)` : "Choose a field…"}</option>}
					{fields.map((x) => (
						<option key={x.key} value={x.key}>
							{x.label || x.key}
						</option>
					))}
				</select>
			</div>
		);
	} else {
		const used = (data?.rows ?? []).filter((r) => r.type.key === type.key).map((r) => r.frontmatter[f.key]);
		detail = (
			<div className="ts-inline">
				{f.kind === "text" && <input className="ts-input is-mono" aria-label="Pattern" value={d.pattern ?? ""} placeholder="{n}" aria-invalid={!!d.pattern && !d.pattern.includes("{n}")} onChange={(e) => setFrom({ ...d, pattern: e.target.value || undefined })} />}
				{f.kind === "text" && <NumberBox label="Digits" value={d.pad} whole placeholder="Digits" onChange={(v) => setFrom({ ...d, pad: v && v > 0 ? Math.min(v, 12) : undefined })} />}
				<span className="ts-faint">Next: {autoText(d, nextAutoNumber(f, d, used))}</span>
			</div>
		);
	}
	const hint =
		d?.kind === "relative"
			? "today, or today ± days, weeks, months or years: today+14d, today-1w, today+1m."
			: d?.kind === "linked"
				? "Copied when a new record links to a record through that field, unless this one is already filled in."
				: d?.kind === "auto"
					? f.kind === "text"
						? "One more than the highest number the type's records use. Put {n} where the number goes."
						: "One more than the highest number the type's records use."
					: "Filled in for new records.";
	return (
		<Setting label="Default" hint={hint} problems={env.problems("default")}>
			<div className="ts-inline">
				{options.length > 1 && (
					<select className="ts-input" aria-label="Kind of default" value={kind} onChange={(e) => choose(e.target.value as keyof typeof DEFAULT_LABELS)}>
						{options.map((k) => (
							<option key={k} value={k} disabled={k === "linked" && !relations.length && kind !== "linked"}>
								{DEFAULT_LABELS[k]}
								{k === "linked" && !relations.length ? " (needs a relation field)" : ""}
							</option>
						))}
					</select>
				)}
				{detail}
			</div>
		</Setting>
	);
}

/** A fixed default, with a control that suits the kind. */
function FixedDefault({ env }: { env: FieldEnv }) {
	const { field: f, set } = env;
	const put = (v: unknown) =>
		set((x) => {
			if (isEmptyValue(v)) delete x.default;
			else x.default = v;
		}, `default:${env.index}`);
	switch (f.kind) {
		case "boolean":
			return <Toggle label="Default" value={f.default === true} onChange={(v) => put(v || undefined)} />;
		case "select":
			return (
				<select className="ts-input" aria-label="Default" value={typeof f.default === "string" ? f.default : ""} onChange={(e) => put(e.target.value)}>
					<option value="">None</option>
					{(f.options ?? []).map((o) => (
						<option key={o} value={o}>
							{o}
						</option>
					))}
				</select>
			);
		case "multiselect":
			return (
				<div className="ts-checks" role="group" aria-label="Default">
					{(f.options ?? []).map((o) => {
						const cur = Array.isArray(f.default) ? (f.default as string[]) : [];
						return (
							<label key={o}>
								<input type="checkbox" checked={cur.includes(o)} onChange={() => put(cur.includes(o) ? cur.filter((x) => x !== o) : (f.options ?? []).filter((x) => x === o || cur.includes(x)))} />
								{o}
							</label>
						);
					})}
				</div>
			);
		case "list":
			return <input className="ts-input" aria-label="Default" placeholder="Comma-separated" value={Array.isArray(f.default) ? (f.default as string[]).join(", ") : ""} onChange={(e) => put(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} />;
		case "number":
			return <NumberBox label="Default" value={typeof f.default === "number" ? f.default : undefined} placeholder="None" onChange={put} />;
		case "date":
			return <input type="date" className="ts-input" aria-label="Default" value={typeof f.default === "string" ? f.default : ""} onChange={(e) => put(e.target.value)} />;
		default:
			return <input className="ts-input" aria-label="Default" placeholder="None" value={typeof f.default === "string" ? f.default : ""} onChange={(e) => put(e.target.value)} />;
	}
}

// ---------------------------------------------------------------- the kind's own settings

/** Choices: the list (colours, values), whether choices have values, and whether pills show them. */
export function ChoicesPane({ env }: { env: FieldEnv }) {
	const { field: f, set } = env;
	return (
		<>
			<Setting label="Choices" hint="Renaming a choice doesn't change records that use it: they show a problem until they're changed." problems={env.problems("options")}>
				<ChoicesInput
					label="Choices"
					values={f.options ?? []}
					colors={f.colors}
					numbers={
						f.valued
							? {
									of: f.values,
									set: (choice, n) =>
										set((x) => {
											const next = { ...(x.values ?? {}) };
											if (n === undefined) delete next[choice];
											else next[choice] = n;
											x.values = Object.keys(next).length ? next : undefined;
										}, `values:${env.index}:${choice}`),
								}
							: undefined
					}
					onChange={(options, colors, renamed) =>
						set((x) => {
							x.options = options;
							if (colors) x.colors = colors;
							else delete x.colors;
							if (renamed && x.values?.[renamed.from] !== undefined) x.values = { ...x.values, [renamed.to]: x.values[renamed.from] };
							x.values = pruneValues(x.values, options);
							if (!x.values) delete x.values;
						})
					}
				/>
			</Setting>
			<Setting label="Each choice has a value" hint={f.kind === "select" ? "A number for each choice (Low 1, Medium 2, High 3): formulas, roll-ups, sorting and summaries use it." : "A number for each choice: formulas, roll-ups, sorting and summaries use the total of those chosen."}>
				<Toggle
					label="Each choice has a value"
					value={!!f.valued}
					onChange={(v) =>
						set((x) => {
							if (v) x.valued = true;
							else {
								delete x.valued;
								delete x.showValues;
							}
						})
					}
				/>
			</Setting>
			{hasValues(f) && (
				<Setting label="Show values on pills" hint="Pills read “High: 3” rather than “High”.">
					<Toggle label="Show values on pills" value={!!f.showValues} onChange={(v) => set((x) => (v ? (x.showValues = true) : delete x.showValues))} />
				</Setting>
			)}
		</>
	);
}

/** A relation: what it links to, its name on the other side, how many, both ways, labelled links. */
export function RelationPane({ env }: { env: FieldEnv }) {
	const { field: f, set, types, groups, type } = env;
	return (
		<>
			<Setting label="Links to" problems={env.problems("targets")}>
				<TargetPicker label="Links to" values={f.targets ?? []} types={types} groups={groups} onChange={(v) => set((x) => void (x.targets = v.length ? v : ["*"]))} />
			</Setting>
			<Setting label="Shown on the other record as" hint={f.symmetric ? "Optional: the link reads the same both ways." : `Such as “Members” for a “Member of” field. Empty: “${f.label || "Field"} (from ${type.name || "type"})”.`}>
				<input className="ts-input" aria-label="Shown on the other record as" value={f.inverse ?? ""} onChange={(e) => set((x) => (e.target.value.trim() ? (x.inverse = e.target.value) : delete x.inverse), `inverse:${env.index}`)} />
			</Setting>
			<Setting label="How many links">
				<Segmented
					label="How many links"
					value={f.multiple || f.labelled ? "many" : "one"}
					disabled={f.labelled}
					options={[
						{ value: "one", label: "One" },
						{ value: "many", label: "Many" },
					]}
					onChange={(v) => set((x) => (v === "many" ? (x.multiple = true) : delete x.multiple))}
				/>
			</Setting>
			<Setting label="Reads both ways" hint="Like partners: if A is B's partner, B is A's partner.">
				<Toggle label="Reads both ways" value={!!f.symmetric} onChange={(v) => set((x) => (v ? (x.symmetric = true) : delete x.symmetric))} />
			</Setting>
			<Setting label="Each link has its own label" hint="Like contacts: Ada, account owner; Grace, technical lead.">
				<Toggle
					label="Each link has its own label"
					value={!!f.labelled}
					onChange={(v) =>
						set((x) => {
							if (v) {
								x.labelled = true;
								x.multiple = true;
							} else delete x.labelled;
						})
					}
				/>
			</Setting>
		</>
	);
}

export const RESULT_TEXT: Record<string, string> = { number: "a number", date: "a date", bool: "true or false", multi: "a list", links: "links", text: "text", choice: "text" };
export const AGG_TEXT: Record<RollupAgg, string> = {
	count: "Count",
	list: "Names",
	unique: "Unique values of a field",
	sum: "Sum of a field",
	avg: "Average of a field",
	min: "Smallest value of a field",
	max: "Largest value of a field",
	earliest: "Earliest date of a field",
	latest: "Latest date of a field",
	"percent-done": "% done (by status)",
	"count-by-status": "Count by status",
};

/** A roll-up or formula: what it works out, what it gives, and its value for a record of the type. */
export function CalcPane({ env }: { env: FieldEnv }) {
	const { field: f, type: t, types, groups, set, data, sample } = env;
	const lookup = { types, groups };
	const info = f.key ? calcInfo(t, f, lookup) : null;
	const preview = useMemo(() => {
		if (!f.key || !sample || !data) return null;
		const ctx = { ...data.ctx, types };
		const row = { ...sample, type: t };
		const cell = calcCell(row, f, ctx);
		const col = resolveColumn(fieldColumn(f.key), typeViewDef(t), ctx);
		return { cell, text: previewText(cell, col, ctx) };
	}, [f, t, types, data, sample]);

	let rows: ReactNode;
	if (f.kind === "rollup") {
		const sources = rollupSources(typeViewDef(t), lookup);
		const r: RollupDef = f.rollup ?? { via: sources[0]?.via ?? "", agg: "count" };
		const source = sources.find((s) => s.via === r.via);
		const need = AGG_FIELD_KINDS[r.agg];
		const fields: { key: string; label: string }[] = [];
		for (const lt of source?.linked ?? [])
			for (const lf of lt.fields) {
				const kind = isCalculated(lf) ? calcInfo(lt, lf, lookup).kind : hasValues(lf) ? "number" : lf.kind;
				if ((need === "any" || (need && need.includes(kind))) && !fields.some((x) => x.key === lf.key)) fields.push({ key: lf.key, label: `${lf.label || lf.key}${(source?.linked.length ?? 0) > 1 ? ` (${lt.name})` : ""}` });
			}
		const setRollup = (next: Partial<RollupDef>) => set((x) => void (x.rollup = { ...r, ...next }));
		const choices = rollupFilterColumns(source?.linked ?? [], lookup);
		rows = !sources.length ? (
			<Setting label="From">
				<span className="ts-muted">This type has no relationships to roll up. Add a relation field here, or one on another type that links to {t.plural || "this type"}.</span>
			</Setting>
		) : (
			<>
				<Setting label="From" hint="Which linked records: this type's relation fields, or records of other types that link here." problems={env.problems("calc")}>
					<select className="ts-input" aria-label="Roll up from" value={source ? r.via : ""} onChange={(e) => setRollup({ via: e.target.value, field: undefined, where: undefined })}>
						{!source && <option value="">Choose…</option>}
						{sources.map((s) => (
							<option key={s.via} value={s.via}>
								{s.via.startsWith("in:") ? `${s.label} (linking here)` : s.label}
							</option>
						))}
					</select>
				</Setting>
				<Setting label="Calculate">
					<select className="ts-input" aria-label="Calculate" value={r.agg} onChange={(e) => setRollup({ agg: e.target.value as RollupAgg, field: undefined })}>
						{ROLLUP_AGGS.map((a) => (
							<option key={a} value={a}>
								{AGG_TEXT[a]}
							</option>
						))}
					</select>
				</Setting>
				{need && (
					<Setting label="Of field" hint={fields.length ? undefined : `The linked records have no ${need === "any" ? "" : `${need.join(" or ")} `}fields.`}>
						<select className="ts-input" aria-label="Of field" value={r.field ?? ""} onChange={(e) => setRollup({ field: e.target.value || undefined })}>
							<option value="">Choose…</option>
							{fields.map((x) => (
								<option key={x.key} value={x.key}>
									{x.label}
								</option>
							))}
						</select>
					</Setting>
				)}
				{source && (
					<Setting label="Only include" hint="Leave it empty to include every linked record. “This record” is the record the roll-up is on.">
						<FilterEditor
							filter={r.where ?? { mode: "all", items: [] }}
							columns={choices}
							typeKeys={source.linked.map((x) => x.key)}
							data={data}
							thisRecord
							empty="Every linked record."
							onChange={(g) => setRollup({ where: g.items.length ? g : undefined })}
						/>
					</Setting>
				)}
			</>
		);
	} else {
		return <FormulaPane env={env} />;
	}
	const kind = info && !info.invalid ? info.kind : null;
	return (
		<>
			{rows}
			{kind && (
				<Setting label="Gives">
					<span className="ts-muted">{RESULT_TEXT[kind] ?? kind}</span>
				</Setting>
			)}
			{preview && sample && (
				<Setting label="Preview" hint={`For “${sample.name}”.`}>
					<span className={preview.cell.error ? "ts-error" : undefined}>{preview.cell.error ? `— ${preview.cell.error}` : preview.text || "(empty)"}</span>
				</Setting>
			)}
		</>
	);
}

/**
 * A formula field: the editor (fields by their labels in [ ], stored by key, so renaming a field keeps it working),
 * its result type, and what it gives for the type's first records. Changes save into the draft as you type.
 */
function FormulaPane({ env }: { env: FieldEnv }) {
	const { field: f, type: t, types, groups, set, data } = env;
	const lookup = useMemo(() => ({ types, groups }), [types, groups]);
	const own = fieldColumn(f.key).id;
	const refCols = useMemo(() => formulaRefColumns(typeViewDef(t), lookup).filter((c) => c.id !== own), [t, lookup, own]);
	const value = f.formula ? toDisplay(f.formula, refCols) : "";
	const check = (src: string): FormulaCheck => {
		try {
			const c = compile(src, refCols, { links: linkTyping(typeViewDef(t), lookup) });
			// What the field as a whole makes of it: loops through other calculated fields, and the like.
			const probe: FieldDef = { ...f, formula: toStored(src, refCols) };
			const withProbe: EntityTypeDef = { ...t, fields: t.fields.map((x) => (x === f ? probe : x)) };
			const info = calcInfo(withProbe, probe, { types: types.map((x) => (x.key === t.key ? withProbe : x)), groups });
			if (info.invalid) return { error: { message: info.invalid, from: 0, to: src.length } };
			return { gives: GIVES[f.formulaType ?? c.type] };
		} catch (e) {
			return e instanceof FormulaError ? { error: { message: e.message, from: e.from, to: e.to } } : { error: { message: String(e), from: 0, to: src.length } };
		}
	};
	// The type's first records, with the formula as it stands.
	const written = !!f.formula?.trim();
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const broken = useMemo(() => written && !!check(value).error, [written, value, refCols, t, types]);
	const preview = useMemo(() => {
		if (!data || !f.key || !written || broken) return [];
		const ctx = { ...data.ctx, types };
		const col = resolveColumn(fieldColumn(f.key), typeViewDef(t), ctx);
		return data.rows
			.filter((r) => r.type.key === t.key)
			.slice(0, 5)
			.map((r) => {
				const cell = calcCell({ ...r, type: t }, f, ctx);
				return { name: r.name, error: cell.error, text: previewText(cell, col, ctx) };
			});
	}, [data, f, t, types, written, broken]);

	return (
		<>
			{/* A broken formula is explained under the editor, so its problem isn't repeated here. */}
			<Setting label="Formula" problems={broken ? [] : env.problems("calc")}>
				<FormulaEditor
					label="Formula"
					value={value}
					columns={refCols}
					check={check}
					same={(a, b) => toStored(a, refCols) === toStored(b, refCols)}
					onChange={(src) => set((x) => void (x.formula = toStored(src, refCols)), `formula:${env.index}`)}
				/>
			</Setting>
			<Setting label="Result type" hint="Automatic works it out from the formula. Choose one to be sure, so a number column sorts and totals as numbers.">
				<select className="ts-input" aria-label="Result type" value={f.formulaType ?? ""} onChange={(e) => set((x) => (e.target.value ? (x.formulaType = e.target.value as FType) : delete x.formulaType))}>
					<option value="">Automatic</option>
					{FTYPES.map((ft) => (
						<option key={ft} value={ft}>
							{FTYPE_LABEL[ft]}
						</option>
					))}
				</select>
			</Setting>
			<Setting label="Preview" hint={preview.length ? `The first ${preview.length === 1 ? "record" : `${preview.length} records`} of the type.` : undefined}>
				{preview.length === 0 ? (
					<span className="ts-faint">{broken ? "Fix the formula to see what it gives." : written ? `No ${(t.plural || "records").toLowerCase()} yet.` : "What it gives appears here."}</span>
				) : (
					<table className="ts-fx-preview">
						<tbody>
							{preview.map((p, i) => (
								<tr key={i}>
									<td>{p.name}</td>
									<td className={p.error ? "ts-error" : undefined}>{p.error ? `– ${p.error}` : p.text || <span className="ts-faint">(empty)</span>}</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</Setting>
		</>
	);
}

/** A calculated value as preview text. Tables show true/false as a checkbox, and an unticked one has no text, so say "No". */
function previewText(cell: Cell, col: ResolvedColumn, ctx: Parameters<typeof formatCell>[3]): string {
	if (typeof cell.value === "boolean") return cell.value ? "Yes" : "No";
	return formatCell(cell, col, undefined, ctx).text;
}

export const GIVES: Record<FType, string> = { number: "a number", text: "text", bool: "true or false", date: "a date", list: "a list", links: "links", any: "a value" };

// ---------------------------------------------------------------- display

/** A value to show format examples with: the sample record's, else a made-up one. */
function exampleValue(kind: FieldKind, sampled: unknown): unknown {
	const has = !isEmptyValue(sampled);
	switch (kind) {
		case "number":
			return has && Number.isFinite(Number(sampled)) ? Number(sampled) : 1240.5;
		case "date":
			return has && typeof sampled === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sampled) ? sampled : new Date().toISOString().slice(0, 10);
		case "boolean":
			return true;
		case "url":
			return has ? String(sampled) : "https://www.example.com/page";
		default:
			return sampled;
	}
}

/** How a number, date, checkbox or URL (or a calculated field giving one) is shown; the stored value never changes. */
export function FormatPane({ env }: { env: FieldEnv }) {
	const { field: f, type, types, groups, set, data, sample } = env;
	const as = isCalculated(f) ? calcFormatAs(type, f, types, groups) : f.kind;
	const kind = as ? formattedKind(as) : null;
	const fmt = f.format;
	const [custom, setCustom] = useState(() => (kind === "url" ? (urlText(fmt) ?? "Website") : fmt && kind && !FIELD_DATE_PRESETS.includes(fmt) ? fmt : kind === "date" ? "ddd D MMM YYYY" : "#,##0.00"));
	if (!kind || !as || !data) return <p className="ts-muted">This field has no display options.</p>;
	const env2: FormatEnv = data.env;
	let sampled: unknown = sample?.frontmatter[f.key];
	if (isCalculated(f) && sample) {
		const cell = calcCell({ ...sample, type }, f, { ...data.ctx, types });
		sampled = as === "date" && typeof cell.value === "number" ? new Date(cell.value * 86_400_000).toISOString().slice(0, 10) : cell.value;
	}
	const value = exampleValue(as, sampled);
	const show = (format: string | undefined) => {
		try {
			return formatValue({ kind: as, format }, value, env2) || "—";
		} catch {
			return "—";
		}
	};
	const put = (format: string | undefined) => set((x) => (format === undefined ? delete x.format : (x.format = format)), `format:${env.index}`);
	let options: [string, string][];
	let choice: string;
	switch (kind) {
		case "date":
			options = [["", `Default (${show(undefined)})`], ...datePresetLabels((p) => show(p)).map((p): [string, string] => [p.pattern, p.label]), ["custom", "Custom…"]];
			choice = fmt === undefined ? "" : FIELD_DATE_PRESETS.includes(fmt) ? fmt : "custom";
			break;
		case "number":
			options = [["", `As typed (${show(undefined)})`], ...FIELD_NUMBER_PRESETS.map((p): [string, string] => [p.format, `${p.label} (${show(p.format)})`]), ["custom", "Custom…"]];
			choice = fmt === undefined ? "" : fmt.startsWith("currency") ? "currency" : FIELD_NUMBER_PRESETS.some((p) => p.format === fmt) ? fmt : "custom";
			break;
		case "boolean":
			options = BOOLEAN_FORMATS.map((b): [string, string] => [b.format === "checkbox" ? "" : b.format, b.label]);
			choice = fmt === undefined || fmt === "checkbox" ? "" : fmt;
			break;
		case "url":
			options = [["", `Full address (${show(undefined)})`], ["domain", `Domain only (${show("domain")})`], ["custom", "Custom text…"]];
			choice = fmt === undefined || fmt === "full" ? "" : fmt === "domain" ? "domain" : "custom";
			break;
	}
	const customFormat = (text: string) => (kind === "url" ? `text:${text}` : text);
	return (
		<Setting label="Display format" hint="How the value is shown. Records keep the plain value." problems={env.problems("format")}>
			<select className="ts-input" aria-label="Display format" value={choice} onChange={(e) => put(e.target.value === "" ? undefined : e.target.value === "custom" ? customFormat(custom) : e.target.value)}>
				{options.map(([v, text]) => (
					<option key={v || "default"} value={v}>
						{text}
					</option>
				))}
			</select>
			{choice === "currency" && (
				<input className="ts-input is-mono" aria-label="Currency code" placeholder={data.env.currency} value={fmt?.startsWith("currency:") ? fmt.slice(9) : ""} onChange={(e) => put(e.target.value.trim() ? `currency:${e.target.value.trim().toUpperCase()}` : "currency")} />
			)}
			{choice === "custom" && (
				<input
					className={`ts-input${kind === "url" ? "" : " is-mono"}`}
					aria-label={kind === "url" ? "Text to show" : "Custom format"}
					value={custom}
					onChange={(e) => {
						setCustom(e.target.value);
						put(customFormat(e.target.value));
					}}
				/>
			)}
			{(choice === "custom" || choice === "currency") && <span className="ts-faint">Preview: {show(fmt)}</span>}
		</Setting>
	);
}

// ---------------------------------------------------------------- validation

/** Required, then the limits that suit the kind, a pattern, comparing dates, unique values; and "required when" in words. */
export function ValidationPane({ env }: { env: FieldEnv }) {
	const { field: f, type, set, data, groups } = env;
	const g = ruleGroups(f);
	const r = f.rules ?? {};
	const [testText, setTestText] = useState("");
	const setRule = <K extends keyof FieldRules>(k: K, v: FieldRules[K] | undefined) =>
		set((x) => {
			const next: FieldRules = { ...(x.rules ?? {}) };
			if (v === undefined || v === false || v === "") delete next[k];
			else next[k] = v;
			if (Object.keys(next).length) x.rules = next;
			else delete x.rules;
		}, `rule:${env.index}:${k}`);
	const range = (what: string, lo: keyof FieldRules, hi: keyof FieldRules, whole: boolean) => (
		<div className="ts-inline">
			<NumberBox label={`${what}: at least`} value={r[lo] as number | undefined} whole={whole} onChange={(v) => setRule(lo, v)} />
			<span className="ts-faint">to</span>
			<NumberBox label={`${what}: at most`} value={r[hi] as number | undefined} whole={whole} onChange={(v) => setRule(hi, v)} />
		</div>
	);
	const dateFields = type.fields.filter((x) => x !== f && x.kind === "date" && x.key);
	let patternTest: string | null = null;
	if (r.pattern && testText) {
		try {
			patternTest = new RegExp(r.pattern, "u").test(testText) ? "ok" : r.patternMessage?.trim() || "Doesn't match";
		} catch {
			patternTest = null;
		}
	}
	const today = todayDays();
	const bound = (which: "earliest" | "latest") => {
		const spec = r[which];
		const days = spec && data ? boundDays(spec, today, data.ctx.dates) : null;
		return <input className="ts-input is-mono" aria-label={which === "earliest" ? "Earliest date" : "Latest date"} value={spec ?? ""} placeholder="No limit" aria-invalid={!!spec && days === null} onChange={(e) => setRule(which, e.target.value.trim() || undefined)} />;
	};
	return (
		<>
			<p className="ts-muted ts-pane-note">Values that break a rule are still saved, and show as problems on the record.</p>
			<Setting label="Required" hint="Records where it's empty show a warning.">
				<Toggle label="Required" value={!!f.required} onChange={(v) => set((x) => (v ? (x.required = true) : delete x.required))} />
			</Setting>
			{g.number && (
				<>
					<Setting label="Range" hint="Leave a box empty for no limit.">
						{range("Range", "min", "max", false)}
					</Setting>
					<Setting label="Whole numbers only">
						<Toggle label="Whole numbers only" value={!!r.integer} onChange={(v) => setRule("integer", v || undefined)} />
					</Setting>
				</>
			)}
			{g.text && (
				<>
					<Setting label="Length" hint="Characters. Leave a box empty for no limit.">
						{range("Length", "minLength", "maxLength", true)}
					</Setting>
					<Setting label="Pattern" hint="A regular expression the value must match, such as ^[A-Z]{3}-\d+$">
						<input className="ts-input is-mono" aria-label="Pattern" value={r.pattern ?? ""} placeholder="None" onChange={(e) => setRule("pattern", e.target.value || undefined)} />
						{r.pattern && (
							<>
								<input className="ts-input" aria-label="Message when it doesn't match" value={r.patternMessage ?? ""} placeholder={`Doesn't match the pattern ${r.pattern}`} onChange={(e) => setRule("patternMessage", e.target.value || undefined)} />
								<div className="ts-inline">
									<input className="ts-input" aria-label="Test it" value={testText} placeholder="Type a value to test it" onChange={(e) => setTestText(e.target.value)} />
									{patternTest && (
										<span className={patternTest === "ok" ? "ts-ok" : "ts-error"}>
											<Icon name={patternTest === "ok" ? "check" : "x"} size={14} /> {patternTest === "ok" ? "Matches" : patternTest}
										</span>
									)}
								</div>
							</>
						)}
					</Setting>
				</>
			)}
			{g.date && (
				<>
					<Setting label="Dates allowed" hint="A date (YYYY-MM-DD), or relative to today: today, today+14d, today-1y (d days, w weeks, m months, y years).">
						<div className="ts-inline">
							<span className="ts-faint">From</span>
							{bound("earliest")}
							<span className="ts-faint">to</span>
							{bound("latest")}
						</div>
					</Setting>
					<Setting label="Compared with another date" hint={dateFields.length ? "Such as a due date on or after the start date. Skipped while the other date is empty." : "The type has no other date fields."}>
						<div className="ts-inline">
							<select className="ts-input" aria-label="How it compares" value={r.compare?.op ?? "not-before"} disabled={!r.compare} onChange={(e) => r.compare && setRule("compare", { ...r.compare, op: e.target.value as DateCompareOp })}>
								{(Object.keys(DATE_COMPARE_LABELS) as DateCompareOp[]).map((op) => (
									<option key={op} value={op}>
										{DATE_COMPARE_LABELS[op]}
									</option>
								))}
							</select>
							<select className="ts-input" aria-label="Compared with" value={r.compare?.field ?? ""} disabled={!dateFields.length && !r.compare} onChange={(e) => setRule("compare", e.target.value ? { op: r.compare?.op ?? "not-before", field: e.target.value } : undefined)}>
								<option value="">Not compared</option>
								{dateFields.map((x) => (
									<option key={x.key} value={x.key}>
										{x.label || x.key}
									</option>
								))}
							</select>
						</div>
					</Setting>
				</>
			)}
			{g.items && (
				<Setting label="How many items" hint="Leave a box empty for no limit.">
					{range("Items", "minItems", "maxItems", true)}
				</Setting>
			)}
			{takesUnique(f.kind) && (
				<Setting label="Unique" hint={`No two ${(type.plural || "records").toLowerCase()} can have the same value (ignoring case).`}>
					<Toggle label="Unique" value={!!r.unique} onChange={(v) => setRule("unique", v || undefined)} />
				</Setting>
			)}
			{!isCalculated(f) && (
				<Setting label="Required when" hint={f.required ? "It's always required, so this has no effect while Required is on." : "Required only for records that meet these conditions."} problems={env.problems("rules")}>
					<WhenEditor when={r.requiredWhen} type={type} types={env.types} groups={groups} data={data} exclude={f.key} lead="Required when" onChange={(w) => setRule("requiredWhen", w)} />
				</Setting>
			)}
			{isCalculated(f) && env.problems("rules").length > 0 && <Setting label="Problems" problems={env.problems("rules")}>{null}</Setting>}
		</>
	);
}
