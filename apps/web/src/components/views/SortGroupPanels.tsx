/**
 * The Sort and Group panels: levels in order (drag or Alt+↑/↓ to reorder), each a column and a direction (sorting)
 * or, for dates, how to bunch them (grouping). Grouping has up to three levels, and what its headings show.
 */
import type { FilterColumn } from "@tessera/core/viewFilters";
import type { GroupBy, SortLevel, ViewDef } from "@tessera/core/views";
import { useState, type ReactNode } from "react";
import { Icon } from "../Icon";

const DRAG = "application/x-tessera-level";
export const MAX_GROUPS = 3;

/** A column chooser, under the columns' headings. */
function ColumnSelect({ label, value, columns, taken, onChange }: { label: string; value: string; columns: FilterColumn[]; taken: string[]; onChange: (id: string) => void }) {
	const headings = [...new Set(columns.map((c) => c.group))];
	const known = columns.some((c) => c.col.id === value);
	return (
		<select className="ts-input" aria-label={label} value={known ? value : ""} onChange={(e) => onChange(e.target.value)}>
			{!known && <option value="">{value ? `${value} (missing)` : "Choose…"}</option>}
			{headings.map((h) => (
				<optgroup key={h} label={h}>
					{columns
						.filter((c) => c.group === h && (c.col.id === value || !taken.includes(c.col.id)))
						.map((c) => (
							<option key={c.col.id} value={c.col.id}>
								{c.col.label}
							</option>
						))}
				</optgroup>
			))}
		</select>
	);
}

/** Rows that can be dragged into a new order (or moved with Alt+↑/↓ on their grip). */
function Levels({ count, name, onMove, children }: { count: number; name: (i: number) => string; onMove: (from: number, to: number) => void; children: (i: number) => ReactNode }) {
	const [over, setOver] = useState<number | null>(null);
	return (
		<ol className="ts-levels">
			{Array.from({ length: count }, (_, i) => (
				<li
					key={i}
					className={`ts-level${over === i ? " is-drop" : ""}`}
					draggable
					onDragStart={(e) => {
						e.dataTransfer.setData(DRAG, String(i));
						e.dataTransfer.effectAllowed = "move";
					}}
					onDragOver={(e) => {
						if (!e.dataTransfer.types.includes(DRAG)) return;
						e.preventDefault();
						setOver(i);
					}}
					onDragLeave={() => setOver(null)}
					onDrop={(e) => {
						e.preventDefault();
						setOver(null);
						const from = Number(e.dataTransfer.getData(DRAG));
						if (Number.isInteger(from) && from !== i) onMove(from, i);
					}}
				>
					<button
						type="button"
						className="ts-columns-grip"
						aria-label={`Move ${name(i)} (Alt+arrow keys)`}
						onKeyDown={(e) => {
							if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
							e.preventDefault();
							const to = i + (e.key === "ArrowUp" ? -1 : 1);
							if (to >= 0 && to < count) onMove(i, to);
						}}
					>
						<Icon name="grip-vertical" size={14} />
					</button>
					{children(i)}
				</li>
			))}
		</ol>
	);
}

const moved = <T,>(list: T[], from: number, to: number) => {
	const out = [...list];
	const [x] = out.splice(from, 1);
	out.splice(to, 0, x);
	return out;
};

export function SortPanel({ def, columns, onDef }: { def: ViewDef; columns: FilterColumn[]; onDef: (d: ViewDef) => void }) {
	const levels = def.sort;
	const labelOf = (id: string) => columns.find((c) => c.col.id === id)?.col.label ?? id;
	const set = (sort: SortLevel[]) => onDef({ ...def, sort });
	const free = columns.find((c) => !levels.some((l) => l.by === c.col.id));
	return (
		<div className="ts-levels-panel">
			{levels.length === 0 && <p className="ts-faint">Not sorted: records are in name order.</p>}
			<Levels count={levels.length} name={(i) => `sort level ${i + 1}`} onMove={(a, b) => set(moved(levels, a, b))}>
				{(i) => (
					<>
						<span className="ts-level-word">{i === 0 ? "Sort by" : "then by"}</span>
						<ColumnSelect label={`Sort level ${i + 1}: column`} value={levels[i].by} columns={columns} taken={levels.map((l) => l.by)} onChange={(by) => set(levels.map((l, j) => (j === i ? { ...l, by } : l)))} />
						<select className="ts-input is-narrow" aria-label={`Sort level ${i + 1}: direction`} value={levels[i].dir} onChange={(e) => set(levels.map((l, j) => (j === i ? { ...l, dir: e.target.value as "asc" | "desc" } : l)))}>
							<option value="asc">ascending</option>
							<option value="desc">descending</option>
						</select>
						<button type="button" className="ts-icon-btn" aria-label={`Remove sorting by ${labelOf(levels[i].by)}`} onClick={() => set(levels.filter((_, j) => j !== i))}>
							<Icon name="x" size={14} />
						</button>
					</>
				)}
			</Levels>
			<div className="ts-filter-foot">
				<button type="button" className="ts-btn is-small" disabled={!free} onClick={() => free && set([...levels, { by: free.col.id, dir: "asc" }])}>
					<Icon name="plus" size={14} /> Add a sort level
				</button>
				{levels.length > 0 && (
					<button type="button" className="ts-btn is-small ts-filter-clear" onClick={() => set([])}>
						Clear
					</button>
				)}
			</div>
		</div>
	);
}

export function GroupPanel({ def, columns, onDef }: { def: ViewDef; columns: FilterColumn[]; onDef: (d: ViewDef) => void }) {
	const levels = def.group;
	const labelOf = (id: string) => columns.find((c) => c.col.id === id)?.col.label ?? id;
	const set = (group: GroupBy[]) => onDef({ ...def, group });
	const free = columns.find((c) => !levels.some((l) => l.by === c.col.id));
	const flag = (key: "groupFieldNames" | "groupSummaries", on: boolean) => {
		const next = { ...def };
		if (on) delete next[key];
		else next[key] = false;
		onDef(next);
	};
	return (
		<div className="ts-levels-panel">
			{levels.length === 0 && <p className="ts-faint">Not grouped.</p>}
			<Levels count={levels.length} name={(i) => `group level ${i + 1}`} onMove={(a, b) => set(moved(levels, a, b))}>
				{(i) => {
					const col = columns.find((c) => c.col.id === levels[i].by)?.col;
					return (
						<>
							<span className="ts-level-word">{i === 0 ? "Group by" : "then by"}</span>
							<ColumnSelect label={`Group level ${i + 1}: column`} value={levels[i].by} columns={columns} taken={levels.map((l) => l.by)} onChange={(by) => set(levels.map((l, j) => (j === i ? { by } : l)))} />
							{col?.kind === "date" && (
								<select
									className="ts-input is-narrow"
									aria-label={`Group level ${i + 1}: by`}
									value={levels[i].date ?? ""}
									onChange={(e) => set(levels.map((l, j) => (j === i ? (e.target.value ? { by: l.by, date: e.target.value as "month" | "year" } : { by: l.by }) : l)))}
								>
									<option value="">day</option>
									<option value="month">month</option>
									<option value="year">year</option>
								</select>
							)}
							<button type="button" className="ts-icon-btn" aria-label={`Stop grouping by ${labelOf(levels[i].by)}`} onClick={() => set(levels.filter((_, j) => j !== i))}>
								<Icon name="x" size={14} />
							</button>
						</>
					);
				}}
			</Levels>
			<div className="ts-filter-foot">
				<button type="button" className="ts-btn is-small" disabled={!free || levels.length >= MAX_GROUPS} title={levels.length >= MAX_GROUPS ? `Up to ${MAX_GROUPS} levels` : undefined} onClick={() => free && set([...levels, { by: free.col.id }])}>
					<Icon name="plus" size={14} /> Add a group level
				</button>
				{levels.length > 0 && (
					<button type="button" className="ts-btn is-small ts-filter-clear" onClick={() => set([])}>
						Clear
					</button>
				)}
			</div>
			{levels.length > 0 && (
				<div className="ts-levels-options">
					<label className="ts-check-row">
						<input type="checkbox" checked={def.groupFieldNames !== false} onChange={(e) => flag("groupFieldNames", e.target.checked)} />
						Headings say the column ("Status: done")
					</label>
					<label className="ts-check-row">
						<input type="checkbox" checked={def.groupSummaries !== false} onChange={(e) => flag("groupSummaries", e.target.checked)} />
						Headings show the column summaries
					</label>
				</div>
			)}
		</div>
	);
}
