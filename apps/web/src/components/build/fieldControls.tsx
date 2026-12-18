import { PALETTE, PALETTE_LABELS, type ColorMap, type PaletteColor } from "@tessera/core/colors";
import { targetName } from "@tessera/core/typeEditing";

/** The core's wording ("Any entity") in Tessera's ("Any record"). */
export const recordWords = (s: string) => s.replace(/\bentit(y|ies)\b/g, (_m, end: string) => (end === "y" ? "record" : "records"));
import type { EntityTypeDef, GroupDef } from "@tessera/core/types";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import { useDismiss } from "../useDismiss";

/** An on/off switch. */
export function Toggle({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
	return (
		<button type="button" role="switch" aria-checked={value} aria-label={label} disabled={disabled} className={`ts-toggle${value ? " is-on" : ""}`} onClick={() => onChange(!value)}>
			<span />
		</button>
	);
}

/** One of a few options, as joined buttons. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
	return (
		<div className="ts-segmented" role="radiogroup" aria-label={label}>
			{options.map((o) => (
				<button key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={disabled} className={o.value === value ? "is-on" : undefined} onClick={() => onChange(o.value)}>
					{o.label}
				</button>
			))}
		</div>
	);
}

/** A number box that keeps what's typed until it reads as a number; empty is undefined (no limit, no value). */
export function NumberBox({ label, value, whole, placeholder = "No limit", onChange }: { label: string; value: number | undefined; whole?: boolean; placeholder?: string; onChange: (v: number | undefined) => void }) {
	const read = (s: string) => {
		const t = s.trim();
		if (t === "") return undefined;
		const n = Number(t);
		return Number.isFinite(n) && (!whole || Number.isInteger(n)) ? n : null;
	};
	const [text, setText] = useState(value === undefined ? "" : String(value));
	// Follow changes from elsewhere (undo).
	useEffect(() => {
		if (read(text) !== value) setText(value === undefined ? "" : String(value));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [value]);
	return (
		<input
			className="ts-input is-number"
			aria-label={label}
			value={text}
			placeholder={placeholder}
			aria-invalid={read(text) === null}
			onChange={(e) => {
				setText(e.target.value);
				const n = read(e.target.value);
				if (n !== null) onChange(n);
			}}
		/>
	);
}

/**
 * A list of choices: each with a colour, an optional number (`values`), renamed in place, moved or removed; and a box
 * to add more (Enter, or commas for several).
 */
export function ChoicesInput({
	label,
	values,
	colors,
	numbers,
	onChange,
}: {
	label: string;
	values: string[];
	colors?: ColorMap;
	/** each choice's number, when the field gives choices values */
	numbers?: { of: Record<string, number> | undefined; set: (choice: string, n: number | undefined) => void };
	onChange: (values: string[], colors: ColorMap | undefined, renamed?: { from: string; to: string }) => void;
}) {
	const [adding, setAdding] = useState("");
	const add = () => {
		const more = adding
			.split(",")
			.map((s) => s.trim())
			.filter((s) => s && !values.includes(s));
		if (more.length) onChange([...values, ...new Set(more)], colors);
		setAdding("");
	};
	const move = (i: number, by: -1 | 1) => {
		const next = [...values];
		[next[i], next[i + by]] = [next[i + by], next[i]];
		onChange(next, colors);
	};
	return (
		<div className="ts-choice-list" role="group" aria-label={label}>
			{values.map((v, i) => (
				<div key={`${i}:${v}`} className="ts-status-row">
					<PaletteDot
						label={`Colour of ${v}`}
						value={(colors?.[v] as PaletteColor | undefined) ?? null}
						onChange={(c) => {
							const next = { ...(colors ?? {}) };
							if (c) next[v] = c;
							else delete next[v];
							onChange(values, Object.keys(next).length ? next : undefined);
						}}
					/>
					<RenameBox
						label={`Choice ${v}`}
						value={v}
						onRename={(to) => {
							if (values.includes(to)) return;
							const next = { ...(colors ?? {}) };
							if (next[v]) {
								next[to] = next[v];
								delete next[v];
							}
							onChange(
								values.map((x) => (x === v ? to : x)),
								Object.keys(next).length ? next : undefined,
								{ from: v, to },
							);
						}}
					/>
					{numbers && <NumberBox label={`Value of ${v}`} value={numbers.of?.[v]} placeholder="Value" onChange={(n) => numbers.set(v, n)} />}
					<button type="button" className="ts-icon-btn" aria-label={`Move ${v} up`} disabled={i === 0} onClick={() => move(i, -1)}>
						<Icon name="arrow-up" size={14} />
					</button>
					<button type="button" className="ts-icon-btn" aria-label={`Move ${v} down`} disabled={i === values.length - 1} onClick={() => move(i, 1)}>
						<Icon name="arrow-down" size={14} />
					</button>
					<button type="button" className="ts-icon-btn" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v), colors)}>
						<Icon name="x" size={14} />
					</button>
				</div>
			))}
			<input
				className="ts-input"
				aria-label={`Add to ${label.toLowerCase()}`}
				placeholder="Add a choice and press Enter"
				value={adding}
				onChange={(e) => setAdding(e.target.value)}
				onBlur={add}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						add();
					}
				}}
			/>
		</div>
	);
}

/** A name typed freely and changed on Enter or leaving the box (Escape puts it back). */
export function RenameBox({ label, value, onRename }: { label: string; value: string; onRename: (to: string) => void }) {
	const [text, setText] = useState(value);
	useEffect(() => setText(value), [value]);
	const commit = () => {
		const to = text.trim();
		if (to && to !== value) onRename(to);
		else setText(value);
	};
	return (
		<input
			className="ts-input ts-status-name"
			aria-label={label}
			value={text}
			onChange={(e) => setText(e.target.value)}
			onBlur={commit}
			onKeyDown={(e) => {
				if (e.key === "Enter") e.currentTarget.blur();
				if (e.key === "Escape") setText(value);
			}}
		/>
	);
}

/** One of the palette's colours for a value, or the standard look. */
export function PaletteDot({ label, value, onChange }: { label: string; value: PaletteColor | null; onChange: (c: PaletteColor | null) => void }) {
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);
	useDismiss(ref, () => setOpen(false));
	const pick = (c: PaletteColor | null) => {
		onChange(c);
		setOpen(false);
	};
	return (
		<div className="ts-picker-wrap" ref={ref}>
			<button type="button" className={`ts-dot-btn${value ? ` ts-c-${value}` : ""}`} aria-label={`${label}: ${value ? PALETTE_LABELS[value] : "standard"}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
				<span className={`ts-dot${value ? "" : " is-standard"}`} />
			</button>
			{open && (
				<div className="ts-popover" role="menu" aria-label={label}>
					<button type="button" role="menuitem" className="ts-popover-item" onClick={() => pick(null)}>
						<span className="ts-dot is-standard" />
						Standard
					</button>
					{PALETTE.map((c) => (
						<button key={c} type="button" role="menuitem" className={`ts-popover-item ts-c-${c}`} onClick={() => pick(c)}>
							<span className="ts-dot" />
							{PALETTE_LABELS[c]}
						</button>
					))}
				</div>
			)}
		</div>
	);
}

/**
 * What a relation can link to, as a tree: Any record, then each group (choose the whole group) with its types under it.
 * A group's box is part-ticked when some of its types are chosen; unticking one type of a chosen group keeps the others.
 */
export function TargetPicker({ label, values, types, groups, onChange }: { label: string; values: string[]; types: EntityTypeDef[]; groups: GroupDef[]; onChange: (v: string[]) => void }) {
	const any = values.length === 0 || values.includes("*");
	const chosen = any ? [] : values;
	const [closed, setClosed] = useState<Set<string>>(() => new Set());
	const toggleOpen = (k: string) =>
		setClosed((s) => {
			const next = new Set(s);
			if (next.has(k)) next.delete(k);
			else next.add(k);
			return next;
		});
	const inGroup = (g: string) => types.filter((t) => t.group === g).map((t) => t.key);
	const toggleGroup = (g: string) => {
		const keys = inGroup(g);
		const rest = chosen.filter((k) => k !== `@${g}` && !keys.includes(k));
		onChange(chosen.includes(`@${g}`) ? rest : [...rest, `@${g}`]);
	};
	const toggleType = (t: EntityTypeDef) => {
		const whole = chosen.includes(`@${t.group}`);
		// Unticking one type of a chosen group: the group's other types stay.
		if (whole) return onChange([...chosen.filter((k) => k !== `@${t.group}`), ...inGroup(t.group).filter((k) => k !== t.key)]);
		const next = chosen.includes(t.key) ? chosen.filter((k) => k !== t.key) : [...chosen, t.key];
		// Every type of the group: the group itself.
		const keys = inGroup(t.group);
		onChange(keys.length > 1 && keys.every((k) => next.includes(k)) ? [...next.filter((k) => !keys.includes(k)), `@${t.group}`] : next);
	};
	const summary = any ? "Any record" : chosen.map((k) => recordWords(targetName(k, types, true, groups))).join(", ");

	return (
		<div className="ts-tree" role="group" aria-label={label}>
			<div className="ts-tree-summary">
				<span className="ts-faint">Links to</span> {summary || "nothing yet"}
			</div>
			<label className={`ts-tree-row is-root${any ? " is-on" : ""}`}>
				<input type="checkbox" checked={any} onChange={() => onChange(any ? [] : ["*"])} />
				<Icon name="asterisk" size={15} />
				<span className="ts-tree-name">Any record</span>
				<span className="ts-faint ts-tree-count">every type, now and later</span>
			</label>
			<div className={`ts-tree-branches${any ? " is-covered" : ""}`}>
				{groups.map((g) => {
					const keys = inGroup(g.key);
					const whole = !any && chosen.includes(`@${g.key}`);
					const picked = whole ? keys.length : keys.filter((k) => chosen.includes(k)).length;
					// Every type ticked looks like the whole group (it's the same until another type is added).
					const all = whole || (keys.length > 0 && picked === keys.length);
					const some = !all && picked > 0;
					const open = !closed.has(g.key);
					return (
						<div key={g.key} className="ts-tree-branch">
							<div className={`ts-tree-row is-group${all ? " is-on" : ""}`}>
								<button type="button" className="ts-tree-twisty" aria-label={`${open ? "Collapse" : "Expand"} ${g.name}`} aria-expanded={open} onClick={() => toggleOpen(g.key)}>
									<Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
								</button>
								<label className="ts-tree-label">
									<TriBox checked={all} mixed={some} label={`Any ${g.name} record`} onChange={() => (all && !whole ? onChange(chosen.filter((k) => !keys.includes(k))) : toggleGroup(g.key))} />
									<Icon name={g.icon} size={15} />
									<span className="ts-tree-name">{g.name}</span>
									<span className="ts-faint ts-tree-count">{whole ? "the whole group" : picked ? `${picked} of ${keys.length}` : `${keys.length} type${keys.length === 1 ? "" : "s"}`}</span>
								</label>
							</div>
							{open && (
								<div className="ts-tree-leaves">
									{types
										.filter((t) => t.group === g.key)
										.map((t) => {
											const on = whole || chosen.includes(t.key);
											return (
												<label key={t.key} className={`ts-tree-row is-type${on && !any ? " is-on" : ""}`} style={{ "--ts-type": t.color } as React.CSSProperties}>
													<input type="checkbox" aria-label={t.plural || t.name} checked={!any && on} onChange={() => toggleType(t)} />
													<Icon name={t.icon} size={15} color={t.color} />
													<span className="ts-tree-name">{t.plural || t.name}</span>
												</label>
											);
										})}
									{keys.length === 0 && <span className="ts-faint ts-tree-empty">No types yet</span>}
								</div>
							)}
						</div>
					);
				})}
			</div>
		</div>
	);
}

/** A checkbox that can show "some" (part-ticked). */
function TriBox({ checked, mixed, disabled, label, onChange }: { checked: boolean; mixed: boolean; disabled?: boolean; label: string; onChange: () => void }) {
	const ref = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (ref.current) ref.current.indeterminate = mixed;
	}, [mixed]);
	return <input ref={ref} type="checkbox" aria-label={label} aria-checked={mixed ? "mixed" : checked} checked={checked} disabled={disabled} onChange={onChange} />;
}

/** Chips naming a relation's targets. */
export function TargetChips({ targets, types, groups }: { targets: string[] | undefined; types: EntityTypeDef[]; groups: GroupDef[] }) {
	const list = targets?.length ? targets : ["*"];
	return (
		<span className="ts-chips">
			{list.map((k) => {
				const t = types.find((x) => x.key === k);
				return (
					<span key={k} className="ts-chip">
						<Icon name={t?.icon ?? (k.startsWith("@") ? "folder" : "asterisk")} size={13} color={t?.color} />
						{recordWords(targetName(k, types, false, groups))}
					</span>
				);
			})}
		</span>
	);
}

/** Some of a list of options, in an order that matters: each chosen one can be moved or removed; Add… adds another. */
export function OrderedPicker({ label, values, options, empty, onChange }: { label: string; values: string[]; options: { value: string; label: string; icon?: string }[]; empty: string; onChange: (v: string[]) => void }) {
	const left = options.filter((o) => !values.includes(o.value));
	const move = (i: number, by: -1 | 1) => {
		const next = [...values];
		[next[i], next[i + by]] = [next[i + by], next[i]];
		onChange(next);
	};
	return (
		<div className="ts-ordered" role="group" aria-label={label}>
			{values.length === 0 && <span className="ts-faint">{empty}</span>}
			{values.map((v, i) => {
				const o = options.find((x) => x.value === v);
				return (
					<div key={v} className="ts-ordered-row">
						<span className="ts-faint ts-ordered-n">{i + 1}</span>
						{o?.icon && <Icon name={o.icon} size={14} className="ts-muted" />}
						<span className={o ? undefined : "ts-error"}>{o?.label ?? `${v} (missing)`}</span>
						<span className="ts-ordered-tools">
							<button type="button" className="ts-icon-btn" aria-label={`Move ${o?.label ?? v} up`} disabled={i === 0} onClick={() => move(i, -1)}>
								<Icon name="arrow-up" size={14} />
							</button>
							<button type="button" className="ts-icon-btn" aria-label={`Move ${o?.label ?? v} down`} disabled={i === values.length - 1} onClick={() => move(i, 1)}>
								<Icon name="arrow-down" size={14} />
							</button>
							<button type="button" className="ts-icon-btn" aria-label={`Remove ${o?.label ?? v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
								<Icon name="x" size={14} />
							</button>
						</span>
					</div>
				);
			})}
			{left.length > 0 && (
				<select className="ts-input" aria-label={`Add to ${label.toLowerCase()}`} value="" onChange={(e) => e.target.value && onChange([...values, e.target.value])}>
					<option value="">Add…</option>
					{left.map((o) => (
						<option key={o.value} value={o.value}>
							{o.label}
						</option>
					))}
				</select>
			)}
		</div>
	);
}
