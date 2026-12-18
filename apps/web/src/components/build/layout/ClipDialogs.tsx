/**
 * The Layout tab's clipboard dialogs: what to do with a paste's fields (add the ones the type doesn't have, move the
 * ones already placed), and a saved component's name and icon.
 */
import type { PastePlan } from "@tessera/core/layoutClipboard";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../Icon";
import { IconPicker } from "../controls";

const listNames = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? ""));

/** A modal dialog shown while it's mounted; Escape or Cancel calls `onClose`. */
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	return (
		<dialog
			ref={ref}
			className="ts-dialog is-small"
			aria-label={title}
			onKeyDown={(e) => {
				if (e.key !== "Escape") return;
				e.preventDefault();
				onClose();
			}}
			onCancel={(e) => e.preventDefault()}
			onClose={onClose}
		>
			<h2>{title}</h2>
			{children}
		</dialog>
	);
}

/** Before a paste whose fields need a decision. */
export function PasteDialog({ summary, typeName, plan, labelOf, onPaste, onClose }: { summary: string; typeName: string; plan: PastePlan; labelOf: (key: string) => string; onPaste: (opts: { add: boolean; move: boolean }) => void; onClose: () => void }) {
	const [add, setAdd] = useState(true);
	const [move, setMove] = useState(true);
	const missing = plan.missing.map((f) => f.label || f.key);
	const placed = plan.placed.map(labelOf);
	const it = placed.length === 1 ? "it" : "them";
	return (
		<Modal title="Paste" onClose={onClose}>
			<p className="ts-muted">{summary}</p>
			{missing.length > 0 && (
				<div className="ts-paste-choice">
					<p>
						{missing.length === 1 ? "1 field isn't" : `${missing.length} fields aren't`} in {typeName}: {listNames(missing)}.
					</p>
					<label className="ts-check-row">
						<input type="checkbox" checked={add} onChange={(e) => setAdd(e.target.checked)} />
						Add {missing.length === 1 ? "it" : "them"} to {typeName}
					</label>
				</div>
			)}
			{placed.length > 0 && (
				<div className="ts-paste-choice" role="radiogroup" aria-label="Fields already placed">
					<p>
						{listNames(placed)} {placed.length === 1 ? "is" : "are"} already on this layout.
					</p>
					<label className="ts-check-row">
						<input type="radio" name="ts-paste-move" checked={move} onChange={() => setMove(true)} />
						Move {it} here, with the copied settings
					</label>
					<label className="ts-check-row">
						<input type="radio" name="ts-paste-move" checked={!move} onChange={() => setMove(false)} />
						Leave {it} where {placed.length === 1 ? "it is" : "they are"}
					</label>
				</div>
			)}
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button
					type="button"
					className="ts-btn is-primary"
					onClick={() => {
						onPaste({ add, move });
						onClose();
					}}
				>
					Paste
				</button>
			</footer>
		</Modal>
	);
}

/** A saved component's name and icon (saving a new one, or changing one). */
export function ComponentDialog({ title, init, summary, onSave, onClose }: { title: string; init: { name: string; icon: string }; summary: string; onSave: (v: { name: string; icon: string }) => void; onClose: () => void }) {
	const [name, setName] = useState(init.name);
	const [icon, setIcon] = useState(init.icon);
	const save = () => {
		if (!name.trim()) return;
		onSave({ name: name.trim(), icon });
		onClose();
	};
	return (
		<Modal title={title} onClose={onClose}>
			<p className="ts-muted">{summary}</p>
			<div className="ts-component-form">
				<IconPicker label="Component icon" value={icon} onChange={setIcon} />
				<input
					className="ts-input"
					aria-label="Component name"
					placeholder="Name"
					value={name}
					autoFocus
					onChange={(e) => setName(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							save();
						}
					}}
				/>
			</div>
			<p className="ts-faint">It's yours: it shows under Saved in the Layout tab of any type, in any app.</p>
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button type="button" className="ts-btn is-primary" disabled={!name.trim()} onClick={save}>
					<Icon name="package-plus" size={14} /> Save
				</button>
			</footer>
		</Modal>
	);
}
