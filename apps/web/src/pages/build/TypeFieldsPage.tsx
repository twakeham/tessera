import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { isEmptyValue } from "@tessera/core/frontmatter";
import { renameFieldRefs, uniqueKey } from "@tessera/core/typeEditing";
import { isCalculated, RESERVED_KEYS, toKey, type EntityTypeDef, type FieldDef, type FieldKind } from "@tessera/core/types";
import { formattedKind } from "@tessera/core/fieldFormats";
import { useRef, useState, type DragEvent } from "react";
import { Setting } from "../../components/build/controls";
import { TargetChips } from "../../components/build/fieldControls";
import { CalcPane, calcFormatAs, changeKind, ChoicesPane, DefaultSetting, FormatPane, KIND_INFO, KIND_ORDER, kindPane, RelationPane, ValidationPane, type FieldEnv } from "../../components/build/fieldPanes";
import { Icon } from "../../components/Icon";
import { Menu } from "../../components/Menu";
import { useAppData } from "../../lib/records";
import { BuildPage, useBuildPage, useNavigateSoon } from "./common";
import { issuesOf } from "../../lib/draft";
import { TypeBuildPage } from "./TypeBuildPage";

const route = getRouteApi("/authed/a/$app/edit/t/$type/fields");

type Pane = "general" | "kind" | "display" | "validation";

/** A type's Fields tab: its fields in order (drag to reorder, add, delete), and the chosen one's settings. */
export function TypeFieldsPage() {
	const { app: appId, type: key } = route.useParams();
	const { field: wanted } = route.useSearch();
	const { draft, denied } = useBuildPage(appId);
	const { data } = useAppData(appId);
	const navigate = useNavigate();
	const [drag, setDrag] = useState<{ from: number; over: number | null } | null>(null);
	// The field last chosen: while a new field's key follows its label, the address briefly names its old key.
	const lastChosen = useRef(-1);
	if (denied) return <BuildPage title="Type" denied />;
	if (!draft) return null;
	const def = draft.design.definition;
	const index = def.types.findIndex((t) => t.key === key);
	const type = def.types[index];
	if (!type)
		return (
			<p className="ts-muted ts-pad">
				This type isn't in the draft. <Link to="/a/$app/edit" params={{ app: appId }}>App settings</Link>
			</p>
		);
	const fields = type.fields;
	const found = wanted !== undefined ? fields.findIndex((f) => f.key === wanted) : -1;
	const selected = wanted === undefined ? -1 : found >= 0 ? found : lastChosen.current < fields.length ? lastChosen.current : -1;
	lastChosen.current = selected;
	const select = (i: number | null) => void navigate({ to: "/a/$app/edit/t/$type/fields", params: { app: appId, type: key }, search: i === null ? {} : { field: fields[i]?.key ?? "" }, replace: true });
	const issues = issuesOf(draft.design).filter((i) => i.at.startsWith(`type:${key}:field:`));
	const changeType = (fn: (t: EntityTypeDef) => void, tag?: string) => draft.change((d) => void fn(d.definition.types[index]), tag);

	const add = (kind: FieldKind) => {
		const f: FieldDef = { key: "", label: "", kind };
		changeKind(f, kind, type, def.types, def.groups);
		changeType((t) => void t.fields.push(f));
		navigate({ to: "/a/$app/edit/t/$type/fields", params: { app: appId, type: key }, search: { field: "" }, replace: true });
	};
	const move = (from: number, to: number) => {
		if (from === to || from + 1 === to) return;
		changeType((t) => {
			const [f] = t.fields.splice(from, 1);
			t.fields.splice(to > from ? to - 1 : to, 0, f);
		});
	};
	const onDragOver = (e: DragEvent, i: number) => {
		if (!drag) return;
		e.preventDefault();
		const r = e.currentTarget.getBoundingClientRect();
		const over = e.clientY < r.top + r.height / 2 ? i : i + 1;
		if (over !== drag.over) setDrag({ ...drag, over });
	};

	return (
		<TypeBuildPage appId={appId} type={type} wide>
			<div className="ts-fields">
				<div className="ts-field-list">
					<div className="ts-field-list-head">
						<span className="ts-faint">
							{fields.length} field{fields.length === 1 ? "" : "s"} · drag to reorder
						</span>
						<Menu label="Add field" className="ts-btn is-small is-primary" align="end" button={<><Icon name="plus" size={14} /> Add field</>}>
							{(close) =>
								KIND_ORDER.map((k) => (
									<button
										key={k}
										type="button"
										role="menuitem"
										className={`ts-menu-item${k === "rollup" ? " has-sep" : ""}`}
										onClick={() => {
											close();
											add(k);
										}}
									>
										<Icon name={KIND_INFO[k].icon} />
										<span>
											{KIND_INFO[k].label} <span className="ts-faint">— {KIND_INFO[k].desc}</span>
										</span>
									</button>
								))
							}
						</Menu>
					</div>
					{fields.length === 0 && <p className="ts-faint ts-pad">No fields yet. Every record still has a name, status and tags.</p>}
					<div className="ts-field-rows" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && drag && setDrag({ ...drag, over: null })}>
						{fields.map((f, i) => {
							const hasIssue = issues.some((x) => x.at.startsWith(`type:${key}:field:${i}:`));
							return (
								<button
									key={`${i}:${f.key}`}
									type="button"
									data-field={f.key}
									aria-current={i === selected ? "true" : undefined}
									className={["ts-field-row", i === selected ? "is-selected" : "", drag?.from === i ? "is-dragging" : "", drag?.over === i ? "drop-before" : "", drag?.over === i + 1 && i === fields.length - 1 ? "drop-after" : ""].filter(Boolean).join(" ")}
									draggable
									onDragStart={(e) => {
										e.dataTransfer.effectAllowed = "move";
										e.dataTransfer.setData("text/plain", f.key);
										setDrag({ from: i, over: null });
									}}
									onDragOver={(e) => onDragOver(e, i)}
									onDrop={(e) => {
										e.preventDefault();
										if (drag && drag.over !== null) move(drag.from, drag.over);
										setDrag(null);
									}}
									onDragEnd={() => setDrag(null)}
									onClick={() => select(i)}
								>
									<Icon name="grip-vertical" size={14} className="ts-faint" />
									<Icon name={KIND_INFO[f.kind].icon} size={15} className="ts-muted" />
									<span className="ts-field-name">{f.label || <em className="ts-faint">Untitled field</em>}</span>
									{f.kind === "relation" && <TargetChips targets={f.targets?.slice(0, 2)} types={def.types} groups={def.groups} />}
									{f.required && <span className="ts-badge is-plain">required</span>}
									{hasIssue && <Icon name="circle-alert" size={14} className="ts-error" />}
								</button>
							);
						})}
					</div>
				</div>
				<div className="ts-field-details">
					{selected >= 0 ? (
						<FieldDetails key={selected} appId={appId} typeIndex={index} index={selected} data={data} onSelect={select} />
					) : (
						<p className="ts-faint ts-pad">
							<Icon name="mouse-pointer-click" /> Choose a field to change it, or add one.
						</p>
					)}
				</div>
			</div>
		</TypeBuildPage>
	);
}

/** The chosen field: its name, kind and description; its kind's settings; how it's shown; its rules. */
function FieldDetails({ appId, typeIndex, index, data, onSelect }: { appId: string; typeIndex: number; index: number; data: ReturnType<typeof useAppData>["data"]; onSelect: (i: number | null) => void }) {
	const { draft } = useBuildPage(appId);
	const navigate = useNavigate();
	const navigateSoon = useNavigateSoon();
	const [pane, setPane] = useState<Pane>("general");
	if (!draft) return null;
	const def = draft.design.definition;
	const type = def.types[typeIndex];
	const f = type.fields[index];
	if (!f) return null;
	const published = draft.base.definition.types.find((t) => t.key === type.key)?.fields.some((x) => x.key === f.key && !!f.key) ?? false;
	const rows = (data?.rows ?? []).filter((r) => r.type.key === type.key);
	const withValues = f.key ? rows.filter((r) => !isEmptyValue(r.frontmatter[f.key])).length : 0;
	// Its key follows its label until it's published, or records have values for it.
	const keyFixed = published || withValues > 0;
	const issues = issuesOf(draft.design).filter((i) => i.at.startsWith(`type:${type.key}:field:${index}:`));
	const problems = (what: string) => issues.filter((i) => i.at.endsWith(`:${what}`)).map((i) => i.message.replace(/^[^:]*: /, ""));
	const calc = isCalculated(f);

	const set: FieldEnv["set"] = (fn, tag) => draft.change((d) => void fn(d.definition.types[typeIndex].fields[index], d.definition.types[typeIndex]), tag);
	const env: FieldEnv = { type, types: def.types, groups: def.groups, field: f, index, set, problems, data, sample: rows[0] };

	const setLabel = (label: string) => {
		let next = f.key;
		if (!keyFixed) {
			const base = toKey(label);
			const taken = [...type.fields.filter((_, i) => i !== index).map((x) => x.key), ...RESERVED_KEYS];
			next = base ? uniqueKey(base, taken) : "";
		}
		draft.change((d) => {
			const t = d.definition.types[typeIndex];
			const x = t.fields[index];
			x.label = label;
			if (next !== x.key) {
				const old = x.key;
				x.key = next;
				if (old && !t.fields.some((y, i) => i !== index && y.key === old)) renameFieldRefs(t, old, next);
			}
		}, `field:${typeIndex}:${index}:label`);
		if (next !== f.key) navigateSoon(() => void navigate({ to: "/a/$app/edit/t/$type/fields", params: { app: appId, type: type.key }, search: { field: next }, replace: true }));
	};
	const remove = () => {
		draft.change((d) => {
			const t = d.definition.types[typeIndex];
			const [gone] = t.fields.splice(index, 1);
			if (gone?.key && !t.fields.some((x) => x.key === gone.key)) renameFieldRefs(t, gone.key, null);
		});
		onSelect(null);
	};
	const moveBy = (by: -1 | 1) => {
		draft.change((d) => {
			const list = d.definition.types[typeIndex].fields;
			list.splice(index + by, 0, ...list.splice(index, 1));
		});
		void navigate({ to: "/a/$app/edit/t/$type/fields", params: { app: appId, type: type.key }, search: { field: f.key }, replace: true });
	};

	const own = kindPane(f.kind);
	const hasDisplay = calc ? !!calcFormatAs(type, f, def.types, def.groups) : !!formattedKind(f.kind);
	const panes: { id: Pane; label: string }[] = [{ id: "general", label: "General" }, ...(own ? [{ id: "kind" as const, label: own }] : []), ...(hasDisplay ? [{ id: "display" as const, label: "Display" }] : []), ...(!calc ? [{ id: "validation" as const, label: "Validation" }] : [])];
	const current = panes.some((p) => p.id === pane) ? pane : "general";
	const paneOf = (at: string): Pane => (at.endsWith(":format") ? "display" : at.endsWith(":rules") ? "validation" : at.endsWith(":options") || at.endsWith(":targets") || at.endsWith(":calc") ? "kind" : "general");

	return (
		<div className="ts-field-detail" aria-label={`${f.label || "Untitled field"} settings`}>
			<header className="ts-field-detail-head">
				<Icon name={KIND_INFO[f.kind].icon} size={20} className="ts-muted" />
				<div className="ts-field-detail-title">
					<h2>{f.label || "Untitled field"}</h2>
					<span className="ts-faint">{KIND_INFO[f.kind].desc}</span>
				</div>
				<button type="button" className="ts-icon-btn" aria-label="Move field up" disabled={index === 0} onClick={() => moveBy(-1)}>
					<Icon name="arrow-up" />
				</button>
				<button type="button" className="ts-icon-btn" aria-label="Move field down" disabled={index === type.fields.length - 1} onClick={() => moveBy(1)}>
					<Icon name="arrow-down" />
				</button>
				<button type="button" className="ts-icon-btn is-danger" aria-label="Delete field" onClick={remove}>
					<Icon name="trash-2" />
				</button>
			</header>
			<div className="ts-tab-bar" role="tablist" aria-label="Field settings">
				{panes.map((p) => (
					<button key={p.id} type="button" role="tab" aria-selected={current === p.id} className={`ts-tab${current === p.id ? " is-active" : ""}`} onClick={() => setPane(p.id)}>
						{p.label}
						{issues.some((i) => paneOf(i.at) === p.id) && <Icon name="circle-alert" size={13} className="ts-error" />}
					</button>
				))}
			</div>
			<div className="ts-field-pane" role="tabpanel">
				{current === "general" && (
					<>
						<Setting label="Kind">
							<select className="ts-input" aria-label="Kind" value={f.kind} onChange={(e) => set((x, t) => changeKind(x, e.target.value as FieldKind, t, def.types, def.groups))}>
								{KIND_ORDER.map((k) => (
									<option key={k} value={k}>
										{KIND_INFO[k].label}
									</option>
								))}
							</select>
							{published && withValues > 0 && <span className="ts-setting-hint">{withValues === 1 ? "1 record has" : `${withValues} records have`} a value: values that don't suit the new kind show as problems.</span>}
						</Setting>
						<Setting
							label="Label"
							hint={f.key ? (keyFixed ? `Key: ${f.key}. It's fixed now ${published ? "the field is published" : "records have values for it"}.` : `Key: ${f.key}. It follows the label until the field is published.`) : undefined}
							problems={problems("key")}
						>
							<input className="ts-input" aria-label="Label" value={f.label} autoFocus={!f.label} aria-invalid={problems("key").length > 0} onChange={(e) => setLabel(e.target.value)} />
						</Setting>
						<Setting label="Description" hint="Help text for the field.">
							<input className="ts-input" aria-label="Description" value={f.description ?? ""} placeholder="Optional" onChange={(e) => set((x) => (e.target.value.trim() ? (x.description = e.target.value) : delete x.description), `description:${index}`)} />
						</Setting>
						<DefaultSetting env={env} />
					</>
				)}
				{current === "kind" && (f.kind === "select" || f.kind === "multiselect") && <ChoicesPane env={env} />}
				{current === "kind" && f.kind === "relation" && <RelationPane env={env} />}
				{current === "kind" && calc && <CalcPane key={f.kind} env={env} />}
				{current === "display" && <FormatPane key={f.kind} env={env} />}
				{current === "validation" && <ValidationPane key={f.kind} env={env} />}
			</div>
		</div>
	);
}
