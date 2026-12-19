/**
 * The Columns panel: the view's columns in order (tick to show, drag or Alt+↑/↓ to move; Name stays first), then
 * the ones it could show, under headings. A search narrows both.
 */
import { hiddenColumns, hideColumn, moveColumn, showColumn } from "@tessera/core/viewColumns";
import { NAME_COLUMN, resolveColumn, type ViewContext, type ViewDef } from "@tessera/core/views";
import { useMemo, useState } from "react";
import { Icon } from "../Icon";

const DRAG = "application/x-tessera-column";

export function ColumnsPanel({ def, ctx, onDef, onCalc, onEdit }: { def: ViewDef; ctx: Pick<ViewContext, "types" | "groups">; onDef: (d: ViewDef) => void; /** add a formula or roll-up column */ onCalc?: (kind: "formula" | "rollup") => void; /** change one of the view's own columns */ onEdit?: (id: string) => void }) {
	const [query, setQuery] = useState("");
	const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
	const q = query.trim().toLowerCase();
	const shown = useMemo(() => def.columns.map((c) => ({ id: c.id, label: resolveColumn(c, def, ctx).label, own: c.kind === "formula" || c.kind === "rollup" })), [def, ctx]);
	const hidden = useMemo(() => hiddenColumns(def, ctx), [def, ctx]);
	const matches = (label: string) => !q || label.toLowerCase().includes(q);
	const move = (id: string, by: number) => {
		const at = def.columns.findIndex((c) => c.id === id);
		onDef(moveColumn(def, id, at + by));
	};
	const drop = (target: string, after: boolean, dragged: string) => {
		const from = def.columns.findIndex((c) => c.id === dragged);
		let to = def.columns.findIndex((c) => c.id === target) + (after ? 1 : 0);
		if (from < 0 || to < 0) return;
		if (from < to) to--;
		onDef(moveColumn(def, dragged, to));
	};

	return (
		<div className="ts-columns">
			<label className="ts-search ts-columns-search">
				<Icon name="search" size={14} className="ts-faint" />
				<input type="search" placeholder="Find a column" aria-label="Find a column" value={query} onChange={(e) => setQuery(e.target.value)} />
			</label>
			<h3 className="ts-columns-head">Shown</h3>
			<ul className="ts-columns-list" aria-label="Shown columns">
				{shown.filter((c) => matches(c.label)).map((c) => {
					const name = c.id === NAME_COLUMN.id;
					return (
						<li
							key={c.id}
							className={`ts-columns-item${over?.id === c.id ? (over.after ? " is-drop-after" : " is-drop-before") : ""}`}
							draggable={!name}
							onDragStart={(e) => {
								e.dataTransfer.setData(DRAG, c.id);
								e.dataTransfer.effectAllowed = "move";
							}}
							onDragOver={(e) => {
								if (!e.dataTransfer.types.includes(DRAG)) return;
								e.preventDefault();
								const r = e.currentTarget.getBoundingClientRect();
								const after = name || e.clientY > r.top + r.height / 2;
								if (over?.id !== c.id || over.after !== after) setOver({ id: c.id, after });
							}}
							onDragLeave={() => setOver(null)}
							onDrop={(e) => {
								e.preventDefault();
								setOver(null);
								const dragged = e.dataTransfer.getData(DRAG);
								if (dragged && dragged !== c.id) drop(c.id, name || (over?.after ?? false), dragged);
							}}
						>
							<button
								type="button"
								className="ts-columns-grip"
								aria-label={name ? "Name stays first" : `Move ${c.label} (Alt+arrow keys)`}
								disabled={name}
								onKeyDown={(e) => {
									if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
									e.preventDefault();
									move(c.id, e.key === "ArrowUp" ? -1 : 1);
								}}
							>
								<Icon name="grip-vertical" size={14} />
							</button>
							<label className="ts-check-row">
								<input type="checkbox" checked disabled={name} onChange={() => onDef(hideColumn(def, c.id))} />
								<span>{c.label}</span>
								{c.own && <span className="ts-faint"> · this view's own</span>}
							</label>
							{c.own && onEdit && (
								<button type="button" className="ts-icon-btn" aria-label={`Edit ${c.label}`} title="Edit" onClick={() => onEdit(c.id)}>
									<Icon name="pencil" size={13} />
								</button>
							)}
						</li>
					);
				})}
			</ul>
			{hidden.map((g) => {
				const cols = g.cols.filter((c) => matches(c.label));
				if (!cols.length) return null;
				return (
					<section key={g.group} aria-label={`More columns: ${g.group}`}>
						<h3 className="ts-columns-head">{g.group}</h3>
						<ul className="ts-columns-list">
							{cols.map((c) => (
								<li key={c.def.id} className="ts-columns-item">
									<span className="ts-columns-grip" aria-hidden />
									<label className="ts-check-row">
										<input type="checkbox" checked={false} onChange={() => onDef(showColumn(def, c.def))} />
										<span>{c.label}</span>
									</label>
								</li>
							))}
						</ul>
					</section>
				);
			})}
			{q && !shown.some((c) => matches(c.label)) && !hidden.some((g) => g.cols.some((c) => matches(c.label))) && <p className="ts-faint">No columns match.</p>}
			{onCalc && (
				<div className="ts-filter-foot ts-columns-calc">
					<button type="button" className="ts-btn is-small" onClick={() => onCalc("formula")}>
						<Icon name="function-square" size={14} /> Formula column
					</button>
					<button type="button" className="ts-btn is-small" onClick={() => onCalc("rollup")}>
						<Icon name="sigma" size={14} /> Roll-up column
					</button>
				</div>
			)}
		</div>
	);
}
