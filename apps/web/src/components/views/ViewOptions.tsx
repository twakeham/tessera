/** The View panel: how the view's table looks (column widths, row height, wrapped lines, group headings). */
import { FILL_ALL, fillsWindow } from "@tessera/core/viewColumns";
import { WRAP_LINES_DEFAULT, type ViewDef } from "@tessera/core/views";
import { Icon } from "../Icon";

const DENSITIES: { value: ViewDef["density"]; label: string }[] = [
	{ value: "compact", label: "Compact" },
	{ value: undefined, label: "Normal" },
	{ value: "comfortable", label: "Roomy" },
];

export function ViewOptions({ def, labelOf, onDef }: { def: ViewDef; /** a column's label, by id */ labelOf: (id: string) => string | undefined; onDef: (d: ViewDef) => void }) {
	const fill = fillsWindow(def);
	const filling = def.fill.filter((id) => id !== FILL_ALL && labelOf(id));
	const set = <K extends keyof ViewDef>(key: K, value: ViewDef[K] | undefined) => {
		const next = { ...def };
		if (value === undefined) delete next[key];
		else next[key] = value;
		onDef(next);
	};
	return (
		<div className="ts-view-options">
			<fieldset className="ts-view-option">
				<legend>Column widths</legend>
				<label className="ts-check-row">
					<input type="radio" name="ts-col-widths" checked={!fill} onChange={() => onDef({ ...def, fill: def.fill.filter((x) => x !== FILL_ALL) })} />
					<span>
						Fixed <span className="ts-faint">· resizing a column changes only that column</span>
					</span>
				</label>
				{!fill && filling.length > 0 && (
					<p className="ts-view-option-note">
						<span className="ts-faint">Filling spare width: </span>
						{filling.map((id) => labelOf(id)).join(", ")}
						<button type="button" className="ts-link-btn" onClick={() => onDef({ ...def, fill: [] })}>
							Stop
						</button>
					</p>
				)}
				{!fill && filling.length === 0 && <p className="ts-view-option-note ts-faint">A column can fill spare width from its menu.</p>}
				<label className="ts-check-row">
					<input type="radio" name="ts-col-widths" checked={fill} onChange={() => onDef({ ...def, fill: [...def.fill.filter((x) => x !== FILL_ALL), FILL_ALL] })} />
					<span>
						Fill the window <span className="ts-faint">· columns stretch to use spare width</span>
					</span>
				</label>
				<button type="button" className="ts-btn is-small" disabled={!Object.keys(def.widths).length} onClick={() => onDef({ ...def, widths: {} })}>
					<Icon name="rotate-ccw" size={14} /> Reset all widths
				</button>
			</fieldset>
			<fieldset className="ts-view-option">
				<legend>Row height</legend>
				<div className="ts-segmented" role="radiogroup" aria-label="Row height">
					{DENSITIES.map((d) => (
						<button key={d.label} type="button" role="radio" aria-checked={def.density === d.value} className={def.density === d.value ? "is-on" : undefined} onClick={() => set("density", d.value)}>
							{d.label}
						</button>
					))}
				</div>
			</fieldset>
			<fieldset className="ts-view-option">
				<legend>Wrapped text</legend>
				<label className="ts-inline">
					Shows up to
					<input
						className="ts-input is-number ts-view-lines"
						type="number"
						min={0}
						max={50}
						aria-label="Lines wrapped text shows"
						value={def.wrapLines ?? WRAP_LINES_DEFAULT}
						onChange={(e) => {
							const n = Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0)));
							set("wrapLines", n === WRAP_LINES_DEFAULT ? undefined : n);
						}}
					/>
					lines <span className="ts-faint">(0: all)</span>
				</label>
			</fieldset>
			<fieldset className="ts-view-option">
				<legend>Group headings</legend>
				<label className="ts-check-row">
					<input type="checkbox" checked={def.groupFieldNames !== false} onChange={(e) => set("groupFieldNames", e.target.checked ? undefined : false)} />
					Say the column ("Status: done")
				</label>
				<label className="ts-check-row">
					<input type="checkbox" checked={def.groupSummaries !== false} onChange={(e) => set("groupSummaries", e.target.checked ? undefined : false)} />
					Show the column summaries
				</label>
			</fieldset>
		</div>
	);
}
