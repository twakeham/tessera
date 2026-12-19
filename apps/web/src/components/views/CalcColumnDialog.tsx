/**
 * A view's own calculated column: a formula over the view's columns, or a roll-up of linked records, with a label
 * and a preview from the view's first records. Nothing changes until Save.
 */
import { ownColumnId, putColumn } from "@tessera/core/viewColumns";
import { hasValues } from "@tessera/core/choiceValues";
import { compile, FormulaError, FTYPE_LABEL, FTYPES, toDisplay, toStored, type FType } from "@tessera/core/formula";
import { isCalculated } from "@tessera/core/types";
import { AGG_FIELD_KINDS, calcInfo, formulaRefColumns, linkTyping, resolveColumn, rollupFilterColumns, rollupSources, ROLLUP_AGGS, runView, type ColumnDef, type RollupAgg, type RollupDef, type ViewDef } from "@tessera/core/views";
import { useMemo, useState } from "react";
import type { AppData } from "../../lib/records";
import { Setting } from "../build/controls";
import { AGG_TEXT, GIVES, RESULT_TEXT } from "../build/fieldPanes";
import { FormulaEditor, type FormulaCheck } from "../build/FormulaEditor";
import { Modal } from "../Modal";
import { FilterEditor } from "./FilterEditor";

type Calc = Extract<ColumnDef, { kind: "formula" | "rollup" }>;

export function CalcColumnDialog({ kind, column, def, data, onSave, onClose }: { kind: "formula" | "rollup"; column?: Calc; def: ViewDef; data: AppData; onSave: (col: Calc) => void; onClose: () => void }) {
	const ctx = data.ctx;
	const lookup = useMemo(() => ({ types: ctx.types, groups: ctx.groups }), [ctx]);
	const editing = !!column;
	const id = useMemo(() => column?.id ?? ownColumnId(kind === "formula" ? "formula" : "rollup", def, lookup), [column, kind, def, lookup]);
	// Formulas can use the view's other columns and the types' fields.
	const refCols = useMemo(() => formulaRefColumns(def, lookup).filter((c) => c.id !== id), [def, lookup, id]);
	const sources = useMemo(() => rollupSources(def, lookup), [def, lookup]);

	const [label, setLabel] = useState(column?.label ?? "");
	const [formula, setFormula] = useState(column?.kind === "formula" ? toDisplay(column.formula, refCols) : "");
	const [ftype, setFtype] = useState<FType | undefined>(column?.kind === "formula" ? column.type : undefined);
	const [rollup, setRollup] = useState<RollupDef>(column?.kind === "rollup" ? column.rollup : { via: sources[0]?.via ?? "", agg: "count" });

	const build = (): Calc =>
		kind === "formula"
			? { kind: "formula", id, formula: toStored(formula, refCols), ...(label.trim() ? { label: label.trim() } : {}), ...(ftype ? { type: ftype } : {}) }
			: { kind: "rollup", id, rollup, ...(label.trim() ? { label: label.trim() } : {}) };
	const probe = build();
	const resolved = resolveColumn(probe, putColumn(def, probe), lookup);

	const check = (src: string): FormulaCheck => {
		try {
			const c = compile(src, refCols, { links: linkTyping(def, lookup) });
			const p: Calc = { kind: "formula", id, formula: toStored(src, refCols), ...(ftype ? { type: ftype } : {}) };
			const invalid = resolveColumn(p, putColumn(def, p), lookup).invalid;
			if (invalid) return { error: { message: invalid, from: 0, to: src.length } };
			return { gives: GIVES[ftype ?? c.type] };
		} catch (e) {
			return e instanceof FormulaError ? { error: { message: e.message, from: e.from, to: e.to } } : { error: { message: String(e), from: 0, to: src.length } };
		}
	};
	const problem = kind === "formula" ? (formula.trim() ? check(formula).error?.message : "Write a formula.") : resolved.invalid;

	// The view's first records, with the column as it stands.
	const preview = useMemo(() => {
		if (problem) return [];
		const res = runView({ ...putColumn(def, probe), group: [] }, data.rows, ctx);
		return res.rows.slice(0, 5).map((r) => {
			const cell = r.cells[id];
			return { name: r.row.name, error: cell?.error, text: typeof cell?.value === "boolean" ? (cell.value ? "Yes" : "No") : (cell?.text ?? "") };
		});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [problem, def, data, JSON.stringify(probe)]);

	// Roll-ups: the linked records' fields the calculation can use, and what "Only include" can test.
	const source = sources.find((s) => s.via === rollup.via);
	const need = AGG_FIELD_KINDS[rollup.agg];
	const fields: { key: string; label: string }[] = [];
	for (const lt of source?.linked ?? [])
		for (const lf of lt.fields) {
			const k = isCalculated(lf) ? calcInfo(lt, lf, lookup).kind : hasValues(lf) ? "number" : lf.kind;
			if ((need === "any" || (need && need.includes(k))) && !fields.some((x) => x.key === lf.key)) fields.push({ key: lf.key, label: `${lf.label || lf.key}${(source?.linked.length ?? 0) > 1 ? ` (${lt.name})` : ""}` });
		}
	const choices = useMemo(() => rollupFilterColumns(source?.linked ?? [], lookup), [source, lookup]);
	const set = (next: Partial<RollupDef>) => setRollup((r) => ({ ...r, ...next }));

	const title = `${editing ? "Edit" : "New"} ${kind === "formula" ? "formula" : "roll-up"} column`;
	return (
		<Modal title={title} onClose={onClose} className="ts-calc-dialog">
			<div className="ts-calc-body">
				<Setting label="Label">
					<input className="ts-input" aria-label="Label" value={label} placeholder={kind === "formula" ? "Formula" : resolved.label} autoFocus onChange={(e) => setLabel(e.target.value)} />
				</Setting>
				{kind === "formula" ? (
					<>
						<Setting label="Formula">
							<FormulaEditor label="Formula" value={formula} columns={refCols} check={check} same={(a, b) => toStored(a, refCols) === toStored(b, refCols)} onChange={setFormula} />
						</Setting>
						<Setting label="Result type" hint="Automatic works it out from the formula.">
							<select className="ts-input" aria-label="Result type" value={ftype ?? ""} onChange={(e) => setFtype((e.target.value || undefined) as FType | undefined)}>
								<option value="">Automatic</option>
								{FTYPES.map((t) => (
									<option key={t} value={t}>
										{FTYPE_LABEL[t]}
									</option>
								))}
							</select>
						</Setting>
					</>
				) : !sources.length ? (
					<p className="ts-muted">The view's types have no relationships to roll up.</p>
				) : (
					<>
						<Setting label="From" hint="Which linked records: the types' relation fields, or records of other types that link here.">
							<select className="ts-input" aria-label="Roll up from" value={source ? rollup.via : ""} onChange={(e) => set({ via: e.target.value, field: undefined, where: undefined })}>
								{!source && <option value="">Choose…</option>}
								{sources.map((s) => (
									<option key={s.via} value={s.via}>
										{s.via.startsWith("in:") ? `${s.label} (linking here)` : s.label}
									</option>
								))}
							</select>
						</Setting>
						<Setting label="Calculate">
							<select className="ts-input" aria-label="Calculate" value={rollup.agg} onChange={(e) => set({ agg: e.target.value as RollupAgg, field: undefined })}>
								{ROLLUP_AGGS.map((a) => (
									<option key={a} value={a}>
										{AGG_TEXT[a]}
									</option>
								))}
							</select>
						</Setting>
						{need && (
							<Setting label="Of field" hint={fields.length ? undefined : "The linked records have no fields it can use."}>
								<select className="ts-input" aria-label="Of field" value={rollup.field ?? ""} onChange={(e) => set({ field: e.target.value || undefined })}>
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
							<Setting label="Only include" hint="Leave it empty to include every linked record. “This record” is each row's record.">
								<FilterEditor filter={rollup.where ?? { mode: "all", items: [] }} columns={choices} typeKeys={source.linked.map((x) => x.key)} data={data} thisRecord empty="Every linked record." onChange={(g) => set({ where: g.items.length ? g : undefined })} />
							</Setting>
						)}
					</>
				)}
				{!problem && kind === "rollup" && (
					<Setting label="Gives">
						<span className="ts-muted">{RESULT_TEXT[resolved.kind] ?? resolved.kind}</span>
					</Setting>
				)}
				<Setting label="Preview" hint={preview.length ? `The view's first ${preview.length === 1 ? "record" : `${preview.length} records`}.` : undefined}>
					{problem ? (
						<span className={kind === "formula" && !formula.trim() ? "ts-faint" : "ts-error"}>{kind === "formula" && !formula.trim() ? "What it gives appears here." : problem}</span>
					) : preview.length === 0 ? (
						<span className="ts-faint">The view has no records.</span>
					) : (
						<table className="ts-fx-preview" aria-label="Preview">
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
			</div>
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button
					type="button"
					className="ts-btn is-primary"
					disabled={!!problem}
					onClick={() => {
						const col = build();
						onSave(column ? col : { ...col, id: ownColumnId(label.trim() || resolved.label, def, lookup) });
						onClose();
					}}
				>
					{editing ? "Save" : "Add column"}
				</button>
			</footer>
		</Modal>
	);
}
