import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { describeRelationship, incomingRelations, relationshipField, targetName, type RelationshipSpec } from "@tessera/core/typeEditing";
import { toKey, type EntityTypeDef, type FieldDef, type GroupDef } from "@tessera/core/types";
import { useLayoutEffect, useRef, useState } from "react";
import { Setting } from "../../components/build/controls";
import { recordWords, Segmented, TargetChips, TargetPicker, Toggle } from "../../components/build/fieldControls";
import { Icon } from "../../components/Icon";
import { BuildPage, useBuildPage } from "./common";
import { TypeBuildPage } from "./TypeBuildPage";

const route = getRouteApi("/authed/a/$app/edit/t/$type/relationships");

/** How a type links to the others: a diagram, its relation fields, other types' fields that link here; Add relationship. */
export function TypeRelationshipsPage() {
	const { app: appId, type: key } = route.useParams();
	const { draft, denied } = useBuildPage(appId);
	const navigate = useNavigate();
	const dialog = useRef<HTMLDialogElement>(null);
	if (denied) return <BuildPage title="Type" denied />;
	if (!draft) return null;
	const def = draft.design.definition;
	const index = def.types.findIndex((t) => t.key === key);
	const t = def.types[index];
	if (!t)
		return (
			<p className="ts-muted ts-pad">
				This type isn't in the draft. <Link to="/a/$app/edit" params={{ app: appId }}>App settings</Link>
			</p>
		);
	const outgoing = t.fields.filter((f) => f.kind === "relation");
	const incoming = incomingRelations(t.key, t.group, def.types);
	const specific = incoming.filter((x) => !x.generic);
	const generic = incoming.filter((x) => x.generic);
	const openField = (type: string, field: string) => void navigate({ to: "/a/$app/edit/t/$type/fields", params: { app: appId, type }, search: { field } });
	const plural = t.plural || t.name || "this type";

	return (
		<TypeBuildPage appId={appId} type={t} wide>
			<section className="ts-rel-section">
				<header className="ts-rel-head">
					<div>
						<h2>Connections</h2>
						<p className="ts-faint">How this type links to the others. Arrows point from the record that holds the link.</p>
					</div>
					<button type="button" className="ts-btn is-small is-primary" onClick={() => dialog.current?.showModal()}>
						<Icon name="plus" size={14} /> Add relationship
					</button>
				</header>
				<Diagram type={t} outgoing={outgoing} incoming={specific} types={def.types} groups={def.groups} onOpen={(k) => k !== t.key && navigate({ to: "/a/$app/edit/t/$type/relationships", params: { app: appId, type: k } })} />
			</section>

			<section className="ts-rel-section" aria-label={`Links from ${plural}`}>
				<h2>Links from {plural}</h2>
				<p className="ts-faint">Relation fields on this type.</p>
				{outgoing.length === 0 ? (
					<p className="ts-muted">No relation fields yet.</p>
				) : (
					<div className="ts-rel-list">
						{outgoing.map((f) => (
							<button key={f.key} type="button" className="ts-rel-row" onClick={() => openField(t.key, f.key)}>
								<span className="ts-rel-name">{f.label || "Untitled"}</span>
								<Icon name={f.symmetric ? "arrow-left-right" : "arrow-right"} size={14} className="ts-faint" />
								<TargetChips targets={f.targets} types={def.types} groups={def.groups} />
								<span className="ts-faint ts-rel-note">
									{f.symmetric ? "reads both ways" : f.inverse ? `shown there as “${f.inverse}”` : "no name on the other side"}
									{f.labelled ? " · each link labelled" : f.multiple ? " · many" : " · one"}
								</span>
								<Icon name="chevron-right" size={14} className="ts-faint" />
							</button>
						))}
					</div>
				)}
			</section>

			<section className="ts-rel-section" aria-label={`Links to ${plural}`}>
				<h2>Links to {plural}</h2>
				<p className="ts-faint">Relation fields on other types that can point here. They show on these records under the name given.</p>
				{specific.length === 0 ? (
					<p className="ts-muted">No other type links here specifically.</p>
				) : (
					<div className="ts-rel-list">
						{specific.map(({ type, field }) => (
							<IncomingRow key={`${type.key}.${field.key}`} type={type} field={field} onOpen={() => openField(type.key, field.key)} />
						))}
					</div>
				)}
				{generic.length > 0 && (
					<details className="ts-rel-generic">
						<summary>
							{generic.length} more field{generic.length === 1 ? "" : "s"} can link to any record or any {def.groups.find((g) => g.key === t.group)?.name ?? t.group} record
						</summary>
						<div className="ts-rel-list">
							{generic.map(({ type, field }) => (
								<IncomingRow key={`${type.key}.${field.key}`} type={type} field={field} onOpen={() => openField(type.key, field.key)} />
							))}
						</div>
					</details>
				)}
			</section>
			<AddRelationshipDialog ref={dialog} type={t} types={def.types} groups={def.groups} onAdd={(f) => {
				draft.change((d) => void d.definition.types[index].fields.push(f));
				openField(t.key, f.key);
			}} />
		</TypeBuildPage>
	);
}

function IncomingRow({ type, field, onOpen }: { type: EntityTypeDef; field: FieldDef; onOpen: () => void }) {
	return (
		<button type="button" className="ts-rel-row" onClick={onOpen}>
			<span className="ts-chip">
				<Icon name={type.icon} size={13} color={type.color} />
				{type.name}
			</span>
			<span className="ts-rel-name">{field.label}</span>
			<Icon name={field.symmetric ? "arrow-left-right" : "arrow-right"} size={14} className="ts-faint" />
			<span className="ts-faint ts-rel-note">shown here as “{field.symmetric ? field.inverse || field.label : field.inverse || `${field.label} (from ${type.name})`}”</span>
			<Icon name="chevron-right" size={14} className="ts-faint" />
		</button>
	);
}

const NODE_H = 30;
const NODE_GAP = 12;
interface DiagramNode {
	id: string;
	name: string;
	icon: string;
	color?: string;
	typeKey?: string;
}

/** This type in the middle, types linking here on the left, what it links to on the right. */
function Diagram({ type, outgoing, incoming, types, groups, onOpen }: { type: EntityTypeDef; outgoing: FieldDef[]; incoming: { type: EntityTypeDef; field: FieldDef }[]; types: EntityTypeDef[]; groups: GroupDef[]; onOpen: (key: string) => void }) {
	const box = useRef<HTMLDivElement>(null);
	const [w, setW] = useState(600);
	useLayoutEffect(() => {
		const el = box.current;
		if (!el) return;
		const ro = new ResizeObserver(() => setW(el.clientWidth));
		ro.observe(el);
		setW(el.clientWidth);
		return () => ro.disconnect();
	}, []);
	const nodeFor = (key: string): DiagramNode => {
		const t = types.find((x) => x.key === key);
		return t ? { id: key, name: t.name, icon: t.icon, color: t.color, typeKey: key } : { id: key, name: recordWords(targetName(key, types, false, groups)), icon: key.startsWith("@") ? "folder" : "asterisk" };
	};
	const right: { node: string; labels: string[] }[] = [];
	for (const f of outgoing)
		for (const k of f.targets?.length ? f.targets : ["*"]) {
			const l = right.find((x) => x.node === k);
			if (l) l.labels.push(f.label);
			else right.push({ node: k, labels: [f.label] });
		}
	const left: { node: string; labels: string[] }[] = [];
	for (const { type: src, field } of incoming) {
		const l = left.find((x) => x.node === src.key);
		if (l) l.labels.push(field.label);
		else left.push({ node: src.key, labels: [field.label] });
	}
	const rows = Math.max(1, left.length, right.length);
	const height = rows * (NODE_H + NODE_GAP) + 8;
	const colW = Math.min(170, w * 0.24);
	const cx = w / 2;
	const yAt = (i: number, n: number) => height / 2 + (i - (n - 1) / 2) * (NODE_H + NODE_GAP);
	const centerL = cx - (colW + 20) / 2;
	const centerR = cx + (colW + 20) / 2;
	const rightX = w - colW;
	const node = (n: DiagramNode, x: number, y: number, side: "left" | "right" | "center") => (
		<button
			key={`${side}-${n.id}`}
			type="button"
			className={`ts-node is-${side}`}
			style={{ left: x, top: y - NODE_H / 2, width: side === "center" ? colW + 20 : colW, height: NODE_H }}
			onClick={() => n.typeKey && onOpen(n.typeKey)}
			disabled={!n.typeKey || side === "center"}
			title={n.typeKey && side !== "center" ? `${n.name}'s relationships` : undefined}
		>
			<Icon name={n.icon} size={14} color={n.color} />
			<span>{n.name}</span>
		</button>
	);
	return (
		<div className="ts-diagram" ref={box} style={{ height }}>
			<svg width={w} height={height} className="ts-diagram-svg" aria-hidden>
				<defs>
					<marker id="ts-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
						<path d="M 0 0 L 10 5 L 0 10 z" />
					</marker>
				</defs>
				{left.map((l, i) => {
					const y = yAt(i, left.length);
					const x1 = colW;
					const mx = (x1 + centerL) / 2;
					return (
						<g key={`l${l.node}`}>
							<path d={`M ${x1} ${y} C ${mx} ${y}, ${mx} ${height / 2}, ${centerL - 2} ${height / 2}`} markerEnd="url(#ts-arrow)" />
							<text x={x1 + 8} y={y - 6} textAnchor="start">
								{l.labels.join(" · ")}
							</text>
						</g>
					);
				})}
				{right.map((l, i) => {
					const y = yAt(i, right.length);
					const mx = (centerR + rightX) / 2;
					return (
						<g key={`r${l.node}`}>
							<path d={`M ${centerR} ${height / 2} C ${mx} ${height / 2}, ${mx} ${y}, ${rightX - 2} ${y}`} markerEnd="url(#ts-arrow)" />
							<text x={rightX - 12} y={y - 6} textAnchor="end">
								{l.labels.join(" · ")}
							</text>
						</g>
					);
				})}
			</svg>
			{left.map((l, i) => node(nodeFor(l.node), 0, yAt(i, left.length), "left"))}
			{node({ id: type.key, name: type.name || "This type", icon: type.icon, color: type.color }, centerL, height / 2, "center")}
			{right.map((l, i) => node(nodeFor(l.node), rightX, yAt(i, right.length), "right"))}
			{left.length === 0 && <span className="ts-diagram-none is-left">Nothing links here yet</span>}
			{right.length === 0 && <span className="ts-diagram-none is-right">No links out yet</span>}
		</div>
	);
}

/** A guided way to make a relation field: what it links to, its names on both sides, how many, both ways, labelled. */
function AddRelationshipDialog({ ref, type: t, types, groups, onAdd }: { ref: React.RefObject<HTMLDialogElement | null>; type: EntityTypeDef; types: EntityTypeDef[]; groups: GroupDef[]; onAdd: (f: FieldDef) => void }) {
	const blank: RelationshipSpec = { label: "", targets: [], inverse: "", many: true, symmetric: false, labelled: false };
	const [spec, setSpec] = useState(blank);
	const set = (p: Partial<RelationshipSpec>) => setSpec((s) => ({ ...s, ...p }));
	const key = toKey(spec.label);
	const clash = !!key && t.fields.some((f) => f.key === key);
	const ready = !!spec.label.trim() && spec.targets.length > 0;
	const close = () => {
		ref.current?.close();
		setSpec(blank);
	};
	return (
		<dialog ref={ref} className="ts-dialog" aria-labelledby="ts-addrel-title" onClose={() => setSpec(blank)}>
			<header className="ts-dialog-head">
				<h2 id="ts-addrel-title">Add a relationship</h2>
				<button type="button" className="ts-icon-btn" aria-label="Close" onClick={close}>
					<Icon name="x" />
				</button>
			</header>
			<Setting label={`What can a ${t.name.toLowerCase() || "record"} link to?`}>
				<TargetPicker label="Links to" values={spec.targets} types={types} groups={groups} onChange={(v) => set({ targets: v })} />
			</Setting>
			<Setting label="What's the link called here?" hint={clash ? `This type already has a “${key}” field; the new one gets a numbered key.` : "Such as “Works for”, “Client” or “Located in”."}>
				<input className="ts-input" aria-label="Relationship name" value={spec.label} placeholder="Works for" onChange={(e) => set({ label: e.target.value })} />
			</Setting>
			<Setting label="What's it called on the other record?" hint={spec.symmetric ? "Optional for links that read both ways." : "Such as “People” for “Works for”."}>
				<input className="ts-input" aria-label="Name on the other record" value={spec.inverse} placeholder={spec.symmetric ? spec.label || "Same name" : "People"} onChange={(e) => set({ inverse: e.target.value })} />
			</Setting>
			<Setting label="How many?">
				<Segmented
					label="How many"
					value={spec.many || spec.labelled ? "many" : "one"}
					disabled={spec.labelled}
					options={[
						{ value: "one", label: "One" },
						{ value: "many", label: "Many" },
					]}
					onChange={(v) => set({ many: v === "many" })}
				/>
			</Setting>
			<Setting label="Reads both ways" hint="Like partners.">
				<Toggle label="Reads both ways" value={spec.symmetric} onChange={(v) => set({ symmetric: v })} />
			</Setting>
			<Setting label="Each link has its own label" hint="Like mentor or client.">
				<Toggle label="Each link has its own label" value={spec.labelled} onChange={(v) => set({ labelled: v })} />
			</Setting>
			<p className="ts-sentence">
				<Icon name="info" size={14} /> {recordWords(describeRelationship(spec, t.name || "record", types, groups))}
			</p>
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={close}>
					Cancel
				</button>
				<button
					type="button"
					className="ts-btn is-primary"
					disabled={!ready}
					onClick={() => {
						onAdd(relationshipField(spec, t.fields.map((f) => f.key)));
						close();
					}}
				>
					Add relationship
				</button>
			</footer>
		</dialog>
	);
}
