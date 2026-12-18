import { Link } from "@tanstack/react-router";
import { cycleSort, emptyView, fieldColumn, NAME_COLUMN, columnFromId, runView, type SortLevel, type ViewDef } from "@tessera/core/views";
import type { FieldProblem } from "@tessera/core/form";
import type { EntityTypeDef } from "@tessera/core/types";
import { useMemo, useState, type KeyboardEvent } from "react";
import { changeOf, useRecordActions, type AppData } from "../../lib/records";
import { Icon } from "../Icon";
import { Menu } from "../Menu";
import { CellEditor } from "./CellEditor";
import { CellView, editTarget } from "./CellView";

/** A type's records as a table: every field, sortable by any column, searchable, edited in place. */
export function RecordTable({ type, data, search }: { type: EntityTypeDef; data: AppData; search: string }) {
	const [sort, setSort] = useState<SortLevel[]>([{ by: "name", dir: "asc" }]);
	const [editing, setEditing] = useState<{ row: string; col: string } | null>(null);
	const [adding, setAdding] = useState(false);
	const actions = useRecordActions(data.app.id);

	const def = useMemo<ViewDef>(() => ({ ...emptyView([type.key]), columns: [NAME_COLUMN, columnFromId("status"), ...type.fields.map((f) => fieldColumn(f.key))], sort }), [type, sort]);
	const result = useMemo(() => runView(def, data.rows, data.ctx, search), [def, data, search]);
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
									<button type="button" className="ts-th-btn" title={col.hint ?? "Sort (Shift: add a level)"} onClick={(e) => setSort((s) => cycleSort(s, col.id, e.shiftKey))}>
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
					{result.rows.map(({ row, cells }) => (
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
				</tbody>
				<tfoot>
					{adding ? (
						<NewRow type={type} columns={result.columns.length} onCreate={(name) => actions.create(type.key, name)} onDone={() => setAdding(false)} />
					) : (
						<tr className="ts-quick-add">
							<td colSpan={result.columns.length + 1}>
								<button type="button" className="ts-quick-add-btn" onClick={() => setAdding(true)}>
									<Icon name="plus" size={14} /> Add {type.name.toLowerCase() || "record"} by name
								</button>
							</td>
						</tr>
					)}
				</tfoot>
			</table>
			{result.rows.length === 0 && search && <p className="ts-faint ts-table-empty">{search ? "No records match." : `No ${(type.plural || type.name).toLowerCase()} yet.`}</p>}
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
