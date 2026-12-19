/** Dialogs for views: a name and icon (new views, Save as, Rename), and what a view shows and where it's listed. */
import type { ViewPlace } from "@tessera/core/appViews";
import type { EntityTypeDef, GroupDef } from "@tessera/core/types";
import { useState } from "react";
import { IconPicker, Setting } from "../build/controls";
import { Modal } from "../Modal";

/** A view's name and icon. */
export function ViewNameDialog({ title, init, note, action, onSave, onClose }: { title: string; init: { name: string; icon: string }; note?: string; action: string; onSave: (v: { name: string; icon: string }) => void; onClose: () => void }) {
	const [name, setName] = useState(init.name);
	const [icon, setIcon] = useState(init.icon);
	const save = () => {
		if (!name.trim()) return;
		onSave({ name: name.trim(), icon });
		onClose();
	};
	return (
		<Modal title={title} onClose={onClose}>
			<div className="ts-component-form">
				<IconPicker label="View icon" value={icon} empty="table" onChange={setIcon} />
				<input
					className="ts-input"
					aria-label="View name"
					placeholder="Name"
					value={name}
					autoFocus
					onFocus={(e) => e.currentTarget.select()}
					onChange={(e) => setName(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							save();
						}
					}}
				/>
			</div>
			{note && <p className="ts-faint">{note}</p>}
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button type="button" className="ts-btn is-primary" disabled={!name.trim()} onClick={save}>
					{action}
				</button>
			</footer>
		</Modal>
	);
}

/** What a view shows (every record, groups' or types' records) and where it's listed. */
export function ViewShowsDialog({
	init,
	types,
	groups,
	auto,
	onSave,
	onClose,
}: {
	init: { types: string[]; place?: string };
	types: EntityTypeDef[];
	groups: GroupDef[];
	/** where it'd be listed with no place chosen, for the given types */
	auto: (types: string[]) => ViewPlace;
	onSave: (v: { types: string[]; place?: string }) => void;
	onClose: () => void;
}) {
	const [shows, setShows] = useState<string[]>(init.types);
	const [place, setPlace] = useState(init.place ?? "");
	const everything = shows.includes("*");
	const toggle = (key: string, on: boolean) => setShows((s) => (on ? [...s.filter((x) => x !== "*"), key] : s.filter((x) => x !== key)));
	const nameOf = (p: ViewPlace) => (p.kind === "type" ? (types.find((t) => t.key === p.key)?.plural ?? p.key) : p.kind === "group" ? (groups.find((g) => g.key === p.key)?.name ?? p.key) : "Views");
	const save = () => {
		if (!shows.length) return;
		onSave({ types: shows, ...(place ? { place } : {}) });
		onClose();
	};
	return (
		<Modal title="What the view shows" onClose={onClose}>
			<fieldset className="ts-view-shows">
				<legend>Records of</legend>
				<label className="ts-check-row">
					<input type="checkbox" checked={everything} onChange={(e) => setShows(e.target.checked ? ["*"] : [])} />
					Every type
				</label>
				{groups.map((g) => (
					<div key={g.key} className="ts-view-shows-group">
						<label className="ts-check-row">
							<input type="checkbox" checked={everything || shows.includes(`@${g.key}`)} disabled={everything} onChange={(e) => toggle(`@${g.key}`, e.target.checked)} />
							All of {g.name}
						</label>
						{types
							.filter((t) => t.group === g.key)
							.map((t) => (
								<label key={t.key} className="ts-check-row is-indented">
									<input type="checkbox" checked={everything || shows.includes(`@${g.key}`) || shows.includes(t.key)} disabled={everything || shows.includes(`@${g.key}`)} onChange={(e) => toggle(t.key, e.target.checked)} />
									{t.plural || t.name}
								</label>
							))}
					</div>
				))}
			</fieldset>
			<Setting label="Listed under">
				<select className="ts-input" aria-label="Listed under" value={place} onChange={(e) => setPlace(e.target.value)}>
					<option value="">Automatic ({nameOf(auto(shows))})</option>
					<optgroup label="Types">
						{types.map((t) => (
							<option key={t.key} value={t.key}>
								{t.plural || t.name}
							</option>
						))}
					</optgroup>
					<optgroup label="Groups">
						{groups.map((g) => (
							<option key={g.key} value={`@${g.key}`}>
								{g.name}
							</option>
						))}
					</optgroup>
					<option value="views">The Views section</option>
				</select>
			</Setting>
			{!shows.length && <p className="ts-error">Choose what it shows.</p>}
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button type="button" className="ts-btn is-primary" disabled={!shows.length} onClick={save}>
					Save
				</button>
			</footer>
		</Modal>
	);
}
