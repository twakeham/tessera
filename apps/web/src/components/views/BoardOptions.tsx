/** The View panel for a board: what the buckets are, what cards show, and hidden buckets. */
import { boardOf, BUCKET_NONE, bucketColumns, cardFieldIds } from "@tessera/core/board";
import type { FilterColumn } from "@tessera/core/viewFilters";
import { type BoardDef, type ViewDef } from "@tessera/core/views";
import { useMemo } from "react";
import type { AppData } from "../../lib/records";
import { Icon } from "../Icon";
import { OptionGroup } from "./ViewOptions";

const SIZES: { value: BoardDef["cardSize"]; label: string }[] = [
	{ value: "small", label: "Small" },
	{ value: undefined, label: "Medium" },
	{ value: "large", label: "Large" },
];

export function BoardOptions({ def, shown, columns, data, onDef }: { def: ViewDef; /** the view with the board's defaults */ shown: ViewDef; columns: FilterColumn[]; data: AppData; onDef: (d: ViewDef) => void }) {
	const lookup = useMemo(() => ({ types: data.ctx.types, groups: data.ctx.groups }), [data]);
	const board = boardOf(def);
	const current = boardOf(shown);
	const choices = useMemo(() => bucketColumns(shown, lookup), [shown, lookup]);
	const set = (patch: Partial<BoardDef>) => {
		const next: BoardDef = { ...board, ...patch };
		for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k as keyof BoardDef];
		onDef({ ...def, board: next });
	};
	const fields = cardFieldIds(shown);
	const bucketLabel = (key: string) => (key === BUCKET_NONE ? "No value" : key === "yes" ? "Yes" : key === "no" ? "No" : (data.byId.get(key)?.name ?? key));
	const lane = shown.group[0] ? columns.find((c) => c.col.id === shown.group[0].by)?.col.label : undefined;

	return (
		<div className="ts-view-options">
			<OptionGroup title="Buckets">
				{choices.length ? (
					<select className="ts-input ts-view-option-wide" aria-label="Buckets" value={current.buckets ?? ""} onChange={(e) => set({ buckets: e.target.value, order: {}, bucketOrder: undefined, collapsedBuckets: [], hiddenBuckets: [], limits: {} })}>
						{choices.map((c) => (
							<option key={c.id} value={c.id}>
								{c.label}
								{c.def.kind === "builtin" && c.def.key !== "status" ? " (can't be changed)" : ""}
							</option>
						))}
					</select>
				) : (
					<p className="ts-faint">The view's types have no status, choice, yes/no or single-link field.</p>
				)}
				<p className="ts-view-option-note is-flush ts-faint">{lane ? `Swimlanes: ${lane}, the view's first grouping level.` : "Group the view to split the board into swimlanes."}</p>
			</OptionGroup>
			<OptionGroup title="Cards show">
				<div className="ts-board-fields ts-view-option-wide" role="group" aria-label="Fields on cards">
					{columns
						.filter((c) => c.col.id !== "name")
						.map((c) => (
							<label key={c.col.id} className="ts-check-row">
								<input
									type="checkbox"
									checked={fields.includes(c.col.id)}
									onChange={(e) => set({ cardFields: e.target.checked ? [...fields, c.col.id] : fields.filter((id) => id !== c.col.id) })}
								/>
								{c.col.label}
							</label>
						))}
				</div>
				{board.cardFields && (
					<button type="button" className="ts-btn is-small" onClick={() => set({ cardFields: undefined })}>
						<Icon name="rotate-ccw" size={14} /> The table's first columns
					</button>
				)}
				<div className="ts-view-option-row">
					<span>Size</span>
					<div className="ts-segmented" role="radiogroup" aria-label="Card size">
						{SIZES.map((s) => (
							<button key={s.label} type="button" role="radio" aria-checked={board.cardSize === s.value} className={board.cardSize === s.value ? "is-on" : undefined} onClick={() => set({ cardSize: s.value })}>
								{s.label}
							</button>
						))}
					</div>
				</div>
				<label className="ts-check-row">
					<input type="checkbox" checked={!!board.cardLabels} onChange={(e) => set({ cardLabels: e.target.checked || undefined })} />
					Field names
				</label>
				<label className="ts-check-row">
					<input type="checkbox" checked={!!board.cardSubtitle} onChange={(e) => set({ cardSubtitle: e.target.checked || undefined })} />
					Subtitles
				</label>
			</OptionGroup>
			<OptionGroup title="Buckets shown">
				<label className="ts-check-row">
					<input type="checkbox" checked={!!board.hideEmpty} onChange={(e) => set({ hideEmpty: e.target.checked || undefined })} />
					Hide empty buckets
				</label>
				{board.hiddenBuckets.length > 0 && (
					<ul className="ts-board-hidden" aria-label="Hidden buckets">
						{board.hiddenBuckets.map((k) => (
							<li key={k}>
								<span>{bucketLabel(k)}</span>
								<button type="button" className="ts-link-btn" onClick={() => set({ hiddenBuckets: board.hiddenBuckets.filter((x) => x !== k) })}>
									Show
								</button>
							</li>
						))}
					</ul>
				)}
			</OptionGroup>
		</div>
	);
}
