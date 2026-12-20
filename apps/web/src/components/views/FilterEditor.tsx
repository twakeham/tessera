/**
 * A filter: conditions, all or any of which must hold, and groups of them (one level; deeper ones, from imported
 * views, show in words and can be removed). Rows that can't be used say why and are left out of the filtering.
 */
import { todayDays } from "@tessera/core/formConditions";
import { isoDateAdapter } from "@tessera/core/dates";
import { blankCondition, type FilterColumn } from "@tessera/core/viewFilters";
import { filterText, isGroup, type Condition, type FilterGroup, type ResolvedColumn } from "@tessera/core/views";
import { useMemo } from "react";
import type { AppData } from "../../lib/records";
import { ConditionRow } from "../build/WhenEditor";
import { Icon } from "../Icon";

type Item = Condition | FilterGroup;

export function FilterEditor({
	filter,
	columns,
	typeKeys,
	data,
	thisRecord,
	host,
	focusLast,
	empty = "No conditions: every record shows.",
	onChange,
}: {
	filter: FilterGroup;
	columns: FilterColumn[];
	/** the types whose records' values are offered (null: any) */
	typeKeys: string[] | null;
	data?: AppData;
	/** links can be to "this record" (a roll-up's filter, or a view on a form) */
	thisRecord?: boolean;
	/** a view on a form: the columns of the record it's on, whose values conditions can use ("this record's Start") */
	host?: ResolvedColumn[];
	/** put the cursor in the last condition's value (it was just added) */
	focusLast?: boolean;
	empty?: string;
	onChange: (g: FilterGroup) => void;
}) {
	const byId = useMemo(() => new Map<string, ResolvedColumn>(columns.map((c) => [c.col.id, c.col])), [columns]);
	const dates = { dates: data?.ctx.dates ?? isoDateAdapter, today: data?.ctx.today ?? todayDays() };
	const first = (): Condition | null => (columns[0] ? blankCondition(columns[0].col) : null);
	const put = (items: Item[]) => onChange({ ...filter, items });
	const at = (i: number, next: Item | null) => put(next ? filter.items.map((x, j) => (j === i ? next : x)) : filter.items.filter((_, j) => j !== i));
	const top = filter.items;
	let groupNo = 0;
	let condNo = 0;

	const row = (c: Condition, label: string, onRow: (n: Condition | null) => void, focus: boolean) => (
		<ConditionRow key={label} label={label} cond={c} columns={columns} byId={byId} typeKeys={typeKeys} data={data} dates={dates} thisRecord={thisRecord} host={host} autoFocus={focus} onChange={onRow} />
	);
	const modeSelect = (g: FilterGroup, label: string, set: (m: "all" | "any") => void) => (
		<select className="ts-input is-narrow" aria-label={label} value={g.mode} onChange={(e) => set(e.target.value as "all" | "any")}>
			<option value="all">all</option>
			<option value="any">any</option>
		</select>
	);

	if (!columns.length) return <p className="ts-faint">There's nothing to filter on.</p>;
	return (
		<div className="ts-filter">
			{top.length > 1 && (
				<div className="ts-when-head">
					<span>Show records where</span>
					{modeSelect(filter, "Match all or any", (mode) => onChange({ ...filter, mode }))}
					<span>of these hold:</span>
				</div>
			)}
			{top.length === 0 && <p className="ts-faint ts-filter-empty">{empty}</p>}
			{top.map((item, i) => {
				if (!isGroup(item)) {
					condNo++;
					return row(item, `Condition ${condNo}`, (n) => at(i, n), !!focusLast && i === top.length - 1);
				}
				const g = ++groupNo;
				const inner = item.items;
				const setInner = (items: Item[]) => at(i, items.length ? { ...item, items } : null);
				let n = 0;
				return (
					<div key={`g${g}`} className="ts-filter-group" role="group" aria-label={`Group ${g}`}>
						<div className="ts-when-head">
							{modeSelect(item, `Group ${g}: match all or any`, (mode) => at(i, { ...item, mode }))}
							<span>of these hold:</span>
							<button type="button" className="ts-icon-btn ts-filter-group-remove" aria-label={`Remove group ${g}`} title="Remove the group" onClick={() => at(i, null)}>
								<Icon name="trash-2" size={14} />
							</button>
						</div>
						{inner.map((x, j) => {
							if (isGroup(x))
								return (
									<div key={`d${j}`} className="ts-filter-deep">
										<span>({filterText(x, byId, (id) => host?.find((h) => h.id === id)?.label ?? id)})</span>
										<button type="button" className="ts-icon-btn" aria-label={`Remove group ${g}, nested group`} onClick={() => setInner(inner.filter((_, k) => k !== j))}>
											<Icon name="x" size={14} />
										</button>
									</div>
								);
							n++;
							return row(x, `Group ${g}, condition ${n}`, (next) => setInner(next ? inner.map((y, k) => (k === j ? next : y)) : inner.filter((_, k) => k !== j)), false);
						})}
						<button
							type="button"
							className="ts-btn is-small"
							onClick={() => {
								const c = first();
								if (c) setInner([...inner, c]);
							}}
						>
							<Icon name="plus" size={14} /> Add to the group
						</button>
					</div>
				);
			})}
			<div className="ts-filter-foot">
				<button
					type="button"
					className="ts-btn is-small"
					onClick={() => {
						const c = first();
						if (c) put([...top, c]);
					}}
				>
					<Icon name="plus" size={14} /> Add condition
				</button>
				<button
					type="button"
					className="ts-btn is-small"
					onClick={() => {
						const c = first();
						if (c) put([...top, { mode: filter.mode === "all" ? "any" : "all", items: [c] }]);
					}}
				>
					<Icon name="plus" size={14} /> Add group
				</button>
				{top.length > 0 && (
					<button type="button" className="ts-btn is-small ts-filter-clear" onClick={() => put([])}>
						Clear all
					</button>
				)}
			</div>
		</div>
	);
}
