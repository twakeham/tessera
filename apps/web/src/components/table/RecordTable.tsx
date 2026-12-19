import { Link } from "@tanstack/react-router";
import { cycleSort, flattenGroups, runView, type ResultRow, type ViewDef } from "@tessera/core/views";
import type { FieldProblem } from "@tessera/core/form";
import type { EntityTypeDef } from "@tessera/core/types";
import { Fragment, useMemo, useState, type KeyboardEvent } from "react";
import { changeOf, useRecordActions, type AppData } from "../../lib/records";
import { Icon } from "../Icon";
import { Menu } from "../Menu";
import { CellEditor } from "./CellEditor";
import { CellView, editTarget } from "./CellView";

/**
 * A view's records as a table: its columns, filters, sorting and grouping, searchable, edited in place. Clicking a
 * header sorts (Shift adds a level) through `onDef`. `newType`: the type the last row adds records of by name.
 */
export function RecordTable({ def, data, search, onDef, newType }: { def: ViewDef; data: AppData; search: string; onDef: (def: ViewDef) => void; newType?: EntityTypeDef }) {
	const [editing, setEditing] = useState<{ row: string; col: string } | null>(null);
	const [adding, setAdding] = useState(false);
	const actions = useRecordActions(data.app.id);
	const sort = def.sort;

	const result = useMemo(() => runView(def, data.rows, data.ctx, search), [def, data, search]);
	// Grouped: each innermost group's rows under the headings of it and its parents.
	const sections = useMemo(() => {
		if (!result.groups) return [{ heads: [], rows: result.rows }];
		const out: { heads: { key: string; label: string; by: string; level: number; count: number }[]; rows: ResultRow[] }[] = [];
		let heads: (typeof out)[number]["heads"] = [];
		for (const g of flattenGroups(result.groups)) {
			heads.push({ key: g.key, label: g.label, by: g.by, level: g.level, count: g.rows.length });
			if (!g.children) {
				out.push({ heads, rows: g.rows });
				heads = [];
			}
		}
		return out;
	}, [result]);
	const problems = useMemo(() => {
		const out = new Map<string, Map<string, FieldProblem[]>>();
		for (const { row } of result.rows) {
			const byKey = new Map<string, FieldProblem[]>();
			for (const p of data.problems(row)) byKey.set(p.key, [...(byKey.get(p.key) ?? []), p]);
			out.set(row.path, byKey);
		}
		return out;
	}, [result, data]);

	const write = (id: string, key: string, value: unknown) => actions.update(id, changeOf(key, value));
	const sortOf = (id: string) => sort.find((s) => s.by === id)?.dir;

	return (
		<div className="ts-table-wrap">
			<table className="ts-table">
				<thead>
					<tr>
						{result.columns.map((col) => {
							const dir = sortOf(col.id);
							return (
								<th key={col.id} scope="col" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined} className={col.kind === "number" ? "is-number" : undefined}>
									<button type="button" className="ts-th-btn" title={col.hint ?? "Sort (Shift: add a level)"} onClick={(e) => onDef({ ...def, sort: cycleSort(sort, col.id, e.shiftKey) })}>
										<span>{col.label}</span>
										{dir && <Icon name={dir === "asc" ? "arrow-up" : "arrow-down"} size={12} />}
									</button>
								</th>
							);
						})}
						<th className="ts-th-actions" aria-label="Actions" />
					</tr>
				</thead>
				<tbody>
					{sections.map((sec, si) => (
						<Fragment key={sec.heads[sec.heads.length - 1]?.key ?? si}>
							{sec.heads.map((h) => (
								<tr key={h.key} className="ts-group-row" data-level={h.level}>
									<th scope="rowgroup" colSpan={result.columns.length + 1} style={{ paddingLeft: `calc(var(--size-4-2) + ${h.level * 16}px)` }}>
										{def.groupFieldNames !== false && <span className="ts-faint">{result.known.get(h.by)?.label ?? h.by}: </span>}
										<span>{h.label || "(none)"}</span>
										<span className="ts-group-count">{h.count}</span>
									</th>
								</tr>
							))}
							{sec.rows.map(({ row, cells }) => (
						<tr key={row.path} data-id={row.path}>
							{result.columns.map((col) => {
								const target = editTarget(col, row);
								const isEditing = editing?.row === row.path && editing.col === col.id;
								const issues = target ? (problems.get(row.path)?.get(target.key) ?? []) : [];
								const toggle = target?.field?.kind === "boolean" ? (on: boolean) => write(row.path, target.key, on) : undefined;
								const editable = !!target && !toggle;
								const open = () => editable && setEditing({ row: row.path, col: col.id });
								return (
									<td
										key={col.id}
										data-col={col.id}
										className={[col.id === "name" ? "is-name" : "", col.kind === "number" ? "is-number" : "", editable ? "is-editable" : "", isEditing ? "is-editing" : "", issues.some((p) => p.severity === "error") ? "has-error" : issues.length ? "has-warning" : ""].filter(Boolean).join(" ")}
										tabIndex={editable && !isEditing ? 0 : undefined}
										aria-label={editable && !isEditing ? `${col.label}: ${cells[col.id]?.text || "empty"}` : undefined}
										onClick={isEditing ? undefined : open}
										onKeyDown={(e: KeyboardEvent) => {
											if (!isEditing && (e.key === "Enter" || e.key === "F2")) {
												e.preventDefault();
												open();
											}
										}}
									>
										{isEditing && target ? (
											<CellEditor target={target} row={row} data={data} label={col.label} onWrite={(key, v) => write(row.path, key, v)} onClose={() => setEditing(null)} />
										) : (
											<CellView col={col} cell={cells[col.id]} row={row} ctx={data.ctx} onToggle={toggle} />
										)}
										{col.id === "name" && !isEditing && (
											<Link to="/a/$app/r/$id" params={{ app: data.app.id, id: row.path }} className="ts-open" aria-label={`Open ${row.name}`} title="Open" onClick={(e) => e.stopPropagation()}>
												<Icon name="arrow-up-right" size={14} />
											</Link>
										)}
										{!isEditing &&
											issues.map((p, i) => (
												<div key={i} className={`ts-cell-problem is-${p.severity}`}>
													{p.message}
												</div>
											))}
									</td>
								);
							})}
							<td className="ts-td-actions">
								<Menu label={`Actions for ${row.name}`} className="ts-icon-btn" align="end" button={<Icon name="ellipsis" />}>
									{(close) => (
										<button
											type="button"
											className="ts-menu-item is-danger"
											role="menuitem"
											onClick={() => {
												close();
												actions.remove({ id: row.path, name: row.name });
											}}
										>
											<Icon name="trash-2" />
											<span>Delete</span>
										</button>
									)}
								</Menu>
							</td>
						</tr>
							))}
						</Fragment>
					))}
				</tbody>
				{newType && (
					<tfoot>
						{adding ? (
							<NewRow type={newType} columns={result.columns.length} onCreate={(name) => actions.create(newType.key, name)} onDone={() => setAdding(false)} />
						) : (
							<tr className="ts-quick-add">
								<td colSpan={result.columns.length + 1}>
									<button type="button" className="ts-quick-add-btn" onClick={() => setAdding(true)}>
										<Icon name="plus" size={14} /> Add {newType.name.toLowerCase() || "record"} by name
									</button>
								</td>
							</tr>
						)}
					</tfoot>
				)}
			</table>
			{result.rows.length === 0 && <p className="ts-faint ts-table-empty">{search || result.total ? "No records match." : "No records yet."}</p>}
		</div>
	);
}

/** The row for a quick new record: type its name and press Enter for another (Escape, or leaving it empty, stops). */
function NewRow({ type, columns, onCreate, onDone }: { type: EntityTypeDef; columns: number; onCreate: (name: string) => Promise<unknown>; onDone: () => void }) {
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const submit = async () => {
		if (!name.trim()) return onDone();
		setBusy(true);
		try {
			await onCreate(name.trim());
			setName("");
		} finally {
			setBusy(false);
		}
	};
	return (
		<tr className="ts-new-row">
			<td className="is-name is-editing">
				<input
					className="ts-cell-input"
					aria-label={`New ${type.name.toLowerCase()}'s name`}
					placeholder={`New ${type.name.toLowerCase()}…`}
					value={name}
					disabled={busy}
					autoFocus
					onChange={(e) => setName(e.target.value)}
					onBlur={() => !name.trim() && onDone()}
					onKeyDown={(e) => {
						if (e.key === "Escape") onDone();
						else if (e.key === "Enter") void submit();
					}}
				/>
			</td>
			<td colSpan={columns} className="ts-faint">
				{busy ? "Adding…" : "Press Enter to add it (and type another), Escape to stop"}
			</td>
		</tr>
	);
}
