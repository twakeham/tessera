import { readAppViews, typeAllView } from "@tessera/core/appViews";
import { linkedChoices } from "@tessera/core/formViews";
import type { LayoutView } from "@tessera/core/formLayout";
import type { EntityTypeDef } from "@tessera/core/types";
import type { ViewDef, ViewRow } from "@tessera/core/views";
import { useMemo, useState } from "react";
import type { AppData } from "../../../lib/records";
import { Modal } from "../../Modal";
import { ViewPanel } from "../../views/ViewPanel";

type Start = { kind: "linked"; key: string } | { kind: "copy"; id: string } | { kind: "blank"; type: string };

/**
 * What a new View part on `type`'s form shows: records linked to the record (either way), a copy of one of the app's
 * views, or a blank view of a type. `onPick` gets the view to start with and a caption for it.
 */
export function NewViewDialog({ type, data, again, onPick, onClose }: { type: EntityTypeDef; data: AppData; again?: boolean; onPick: (def: ViewDef, caption: string) => void; onClose: () => void }) {
	const types = data.app.definition.types;
	const linked = useMemo(() => linkedChoices(type, types), [type, types]);
	const views = useMemo(() => [...types.map((t) => ({ ...typeAllView(t), name: `All ${(t.plural || t.name).toLowerCase()}` })), ...readAppViews(data.app.definition.views)], [types, data]);
	const [start, setStart] = useState<Start>(linked.length ? { kind: "linked", key: linked[0].key } : { kind: "blank", type: type.key });
	const plural = (t: EntityTypeDef) => t.plural || t.name;
	const pick = () => {
		if (start.kind === "linked") {
			const c = linked.find((x) => x.key === start.key);
			if (c) onPick(c.def, plural(c.type));
		} else if (start.kind === "copy") {
			const v = views.find((x) => x.id === start.id);
			if (v) onPick(structuredClone(v.def), v.name);
		} else {
			const t = types.find((x) => x.key === start.type);
			if (t) onPick(structuredClone(typeAllView(t).def), plural(t));
		}
		onClose();
	};
	return (
		<Modal title={again ? "Start the view again" : "Add a view"} onClose={onClose}>
			<div className="ts-vp-choices">
				{linked.length > 0 && (
					<fieldset className="ts-vp-group">
						<legend>Records linked to this one</legend>
						{linked.map((c) => (
							<label key={c.key} className="ts-vp-choice">
								<input type="radio" name="ts-vp-start" checked={start.kind === "linked" && start.key === c.key} onChange={() => setStart({ kind: "linked", key: c.key })} />
								<span>{c.label}</span>
							</label>
						))}
					</fieldset>
				)}
				<fieldset className="ts-vp-group">
					<legend>Something else</legend>
					<label className="ts-vp-choice">
						<input type="radio" name="ts-vp-start" checked={start.kind === "copy"} onChange={() => setStart({ kind: "copy", id: views[0]?.id ?? "" })} />
						<span>A copy of a view</span>
						<select className="ts-input" aria-label="View to copy" value={start.kind === "copy" ? start.id : ""} onChange={(e) => setStart({ kind: "copy", id: e.target.value })} onFocus={() => start.kind !== "copy" && setStart({ kind: "copy", id: views[0]?.id ?? "" })}>
							{start.kind !== "copy" && <option value="">Choose…</option>}
							{views.map((v) => (
								<option key={v.id} value={v.id}>
									{v.name}
								</option>
							))}
						</select>
					</label>
					<label className="ts-vp-choice">
						<input type="radio" name="ts-vp-start" checked={start.kind === "blank"} onChange={() => setStart({ kind: "blank", type: type.key })} />
						<span>A table of</span>
						<select className="ts-input" aria-label="Type to show" value={start.kind === "blank" ? start.type : ""} onChange={(e) => setStart({ kind: "blank", type: e.target.value })} onFocus={() => start.kind !== "blank" && setStart({ kind: "blank", type: type.key })}>
							{start.kind !== "blank" && <option value="">Choose…</option>}
							{types.map((t) => (
								<option key={t.key} value={t.key}>
									{plural(t)}
								</option>
							))}
						</select>
					</label>
				</fieldset>
			</div>
			{again && <p className="ts-ld-note">Its columns, filter, sorting and formatting start again from this.</p>}
			<div className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button type="button" className="ts-btn is-primary" disabled={start.kind === "copy" && !start.id} onClick={pick}>
					{again ? "Start again" : "Add view"}
				</button>
			</div>
		</Modal>
	);
}

/**
 * A View part set up as the record page will show it, with the view screen's whole toolbar: columns, filter (with
 * "this record"), sorting, grouping, formatting and layout. Shown on the sample record; each change goes into the draft.
 */
export function ViewPartEditor({ part, type, sample, data, onDef, onClose }: { part: LayoutView; type: EntityTypeDef; sample?: ViewRow; data: AppData; onDef: (def: ViewDef) => void; onClose: () => void }) {
	const state = useMemo(() => ({ def: part.def, modified: false, change: onDef, reset: () => {} }), [part.def, onDef]);
	return (
		<Modal title={`Set up ${part.caption ? `“${part.caption}”` : "the view"}`} className="is-wide ts-vp-editor" onClose={onClose}>
			<p className="ts-ld-note">{sample ? `As it shows on ${sample.name} (the sample record). “This record” in its filter is the record the page is on.` : "Add a record of this type to see the view as it shows on one."}</p>
			<div className={`ts-embed ts-vp-embed${part.def.kind === "table" ? " is-table" : ""}`}>
				<ViewPanel data={data} state={state} viewKey={`design:${part.id}`} label="records" fileNames={[part.caption || "View"]} host={sample} hostType={type} />
			</div>
			<div className="ts-dialog-foot">
				<button type="button" className="ts-btn is-primary" onClick={onClose}>
					Done
				</button>
			</div>
		</Modal>
	);
}
