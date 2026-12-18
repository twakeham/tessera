import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import type { FieldProblem } from "@tessera/core/form";
import { resolveLayout } from "@tessera/core/formLayout";
import { columnFromId, fieldColumn, hierarchyOf, incomingLabel, NAME_COLUMN, runView, emptyView, type LinkValue, type ViewDef } from "@tessera/core/views";
import { useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { Menu } from "../components/Menu";
import { RecordForm, whenChecker, type FormEnv } from "../components/record/RecordForm";
import { CellEditor } from "../components/table/CellEditor";
import { CellView, RecordChip } from "../components/table/CellView";
import { changeOf, useAppData, useRecordActions, type AppData } from "../lib/records";

const route = getRouteApi("/authed/a/$app/r/$id");

/** A record on its own page: its name and status, its type's form, and what it links to and from. */
export function RecordPage() {
	const { app: appId, id } = route.useParams();
	const { data, error } = useAppData(appId);
	if (error) return <p className="ts-error ts-pad">{error.message}</p>;
	if (!data) return null;
	const row = data.byId.get(id);
	if (!row)
		return (
			<div className="ts-pad">
				<h1>Not found</h1>
				<p className="ts-muted">This record doesn't exist. It may have been deleted.</p>
			</div>
		);
	return <RecordView key={id} id={id} data={data} />;
}

function RecordView({ id, data }: { id: string; data: AppData }) {
	const row = data.byId.get(id)!;
	const type = row.type;
	const actions = useRecordActions(data.app.id);
	const navigate = useNavigate();
	const [editing, setEditing] = useState<string | null>(null);

	// The record as a one-row view: every field's cell, worked out (and formatted) as the table does.
	const def = useMemo<ViewDef>(() => ({ ...emptyView([type.key]), columns: [NAME_COLUMN, columnFromId("status"), columnFromId("tags"), ...type.fields.map((f) => fieldColumn(f.key))] }), [type]);
	const result = useMemo(() => runView(def, [row], data.ctx), [def, row, data]);
	const problems = useMemo(() => {
		const byKey = new Map<string, FieldProblem[]>();
		for (const p of data.problems(row)) byKey.set(p.key, [...(byKey.get(p.key) ?? []), p]);
		return byKey;
	}, [row, data]);
	const cells = result.rows[0]?.cells ?? {};
	const write = (key: string, value: unknown) => actions.update(row.path, changeOf(key, value));
	const [showEmpty, setShowEmpty] = useState(false);
	// Fields with nothing in them (and nothing wrong), left out when the type hides empty fields.
	const emptyKeys = type.form?.hideEmpty && !showEmpty ? type.fields.filter((f) => !cells[fieldColumn(f.key).id]?.text && !problems.has(f.key) && f.kind !== "boolean").map((f) => f.key) : [];
	const env: FormEnv = { row, data, cells, columns: result.known, problems, editing, setEditing, write, visible: whenChecker(row, data), hidden: new Set(emptyKeys) };
	const layout = type.form?.layout;
	const statusPlaced = !!layout && resolveLayout(layout, type).placesStatus;
	const status = result.known.get("status")!;
	const ancestors = hierarchyOf(row, data.ctx).reverse();

	return (
		<div className="ts-record">
			<header className="ts-record-head">
				<div className="ts-record-path">
					<Link to="/a/$app/t/$type" params={{ app: data.app.id, type: type.key }} className="ts-record-type">
						<Icon name={type.icon} size={14} color={type.color} />
						{type.plural || type.name}
					</Link>
					{ancestors.map((a) => (
						<span key={a.path} className="ts-record-crumb">
							<Icon name="chevron-right" size={12} className="ts-faint" />
							<Link to="/a/$app/r/$id" params={{ app: data.app.id, id: a.path }}>
								{a.name}
							</Link>
						</span>
					))}
				</div>
				<div className="ts-record-title">
					{editing === "name" ? (
						<div className="ts-record-name is-editing">
							<CellEditor target={{ key: "name" }} row={row} data={data} label="Name" onWrite={write} onClose={() => setEditing(null)} />
						</div>
					) : (
						<h1 className="ts-record-name">
							<button type="button" className="ts-record-name-btn" title="Rename" onClick={() => setEditing("name")}>
								{row.name}
							</button>
						</h1>
					)}
					{!statusPlaced && (
						<div className="ts-record-status ts-slot-value is-editable" role={editing === "status" ? undefined : "button"} tabIndex={editing === "status" ? undefined : 0} aria-label={editing === "status" ? undefined : `Status: ${row.status ?? "none"}`} onClick={() => editing !== "status" && setEditing("status")} onKeyDown={(e) => editing !== "status" && e.key === "Enter" && setEditing("status")}>
							{editing === "status" ? <CellEditor target={{ key: "status" }} row={row} data={data} label="Status" onWrite={write} onClose={() => setEditing(null)} /> : <CellView col={status} cell={cells.status} row={row} ctx={data.ctx} />}
						</div>
					)}
					<Menu label="Record actions" className="ts-icon-btn" align="end" button={<Icon name="ellipsis" />}>
						{(close) => (
							<button
								type="button"
								className="ts-menu-item is-danger"
								role="menuitem"
								onClick={() => {
									close();
									actions.remove({ id: row.path, name: row.name });
									void navigate({ to: "/a/$app/t/$type", params: { app: data.app.id, type: type.key } });
								}}
							>
								<Icon name="trash-2" />
								<span>Delete</span>
							</button>
						)}
					</Menu>
				</div>
				{row.subtitle && <p className="ts-record-subtitle">{row.subtitle}</p>}
				{(problems.get("status") ?? []).map((p, i) => (
					<div key={i} className={`ts-cell-problem is-${p.severity}`}>
						{p.message}
					</div>
				))}
			</header>
			<div className="ts-record-body">
				<div>
					<RecordForm env={env} layout={layout} />
					{type.form?.hideEmpty && (emptyKeys.length > 0 || showEmpty) && (
						<button type="button" className="ts-btn is-small ts-show-empty" onClick={() => setShowEmpty((s) => !s)}>
							{showEmpty ? "Hide empty fields" : `Show ${emptyKeys.length === 1 ? "1 empty field" : `${emptyKeys.length} empty fields`}`}
						</button>
					)}
				</div>
				<LinksPanel id={id} data={data} cells={cells} />
			</div>
		</div>
	);
}

/** What the record links to (its relation fields), and what links to it (other records' relation fields), by field. */
function LinksPanel({ id, data, cells }: { id: string; data: AppData; cells: Record<string, { value: unknown }> }) {
	const row = data.byId.get(id)!;
	const outgoing = row.type.fields
		.filter((f) => f.kind === "relation")
		.map((f) => ({ key: f.key, label: f.label, links: ((cells[fieldColumn(f.key).id]?.value as LinkValue[] | undefined) ?? []).filter((l) => l.path) }))
		.filter((g) => g.links.length > 0);
	const incoming = new Map<string, { label: string; links: LinkValue[] }>();
	for (const e of data.ctx.incoming(id)) {
		const source = data.byId.get(e.source);
		if (!source) continue;
		const key = `${e.sourceType}.${e.fieldKey}`;
		const sourceType = data.ctx.types.find((t) => t.key === e.sourceType);
		const field = sourceType?.fields.find((f) => f.key === e.fieldKey);
		const group = incoming.get(key) ?? { label: e.fieldKey === "related" ? "Related" : incomingLabel(sourceType, field, e.fieldKey), links: [] };
		if (!group.links.some((l) => l.path === source.path)) group.links.push({ path: source.path, linktext: source.path, name: source.name });
		incoming.set(key, group);
	}
	const groups = (list: { label: string; links: LinkValue[] }[]) =>
		list.map((g) => (
			<div key={g.label} className="ts-links-group">
				<div className="ts-links-label">
					{g.label} <span className="ts-faint">{g.links.length}</span>
				</div>
				<div className="ts-chips">
					{[...g.links]
						.sort((a, b) => a.name.localeCompare(b.name))
						.map((l, i) => (
							<RecordChip key={`${l.path}:${i}`} link={l} ctx={data.ctx} open />
						))}
				</div>
			</div>
		));
	return (
		<aside className="ts-links" aria-label="Links">
			<section aria-label="Linked from here">
				<h2>Linked from here</h2>
				{outgoing.length ? groups(outgoing) : <p className="ts-faint">Nothing yet.</p>}
			</section>
			<section aria-label="Links to here">
				<h2>Links to here</h2>
				{incoming.size ? groups([...incoming.values()]) : <p className="ts-faint">Nothing links here yet.</p>}
			</section>
		</aside>
	);
}
