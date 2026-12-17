import { PALETTE, PALETTE_LABELS, renameColor, withColor, pruneColors, type ColorMap, type PaletteColor } from "@tessera/core/colors";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Icon, useIconNames } from "../Icon";
import { useDismiss } from "../useDismiss";

/** A labelled control on a builder page, with its problems under it. */
export function Setting({ label, hint, problems = [], children }: { label: string; hint?: string; problems?: string[]; children: ReactNode }) {
	return (
		<div className="ts-setting">
			<div className="ts-setting-label">{label}</div>
			<div className="ts-setting-body">
				{children}
				{hint && <div className="ts-setting-hint">{hint}</div>}
				{problems.map((p, i) => (
					<div key={i} className="ts-cell-problem is-error" role="alert">
						{p}
					</div>
				))}
			</div>
		</div>
	);
}

/** A text box that changes the design as you type. */
export function TextSetting({ label, value, onChange, problems, hint, placeholder }: { label: string; value: string; onChange: (v: string) => void; problems?: string[]; hint?: string; placeholder?: string }) {
	return (
		<Setting label={label} hint={hint} problems={problems}>
			<input className="ts-input" aria-label={label} value={value} placeholder={placeholder} aria-invalid={!!problems?.length} onChange={(e) => onChange(e.target.value)} />
		</Setting>
	);
}

/** Choose a Lucide icon: a button showing it, opening a search over every icon. */
export function IconPicker({ label, value, color, onChange }: { label: string; value: string; color?: string; onChange: (icon: string) => void }) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const ref = useRef<HTMLDivElement>(null);
	const names = useIconNames();
	useDismiss(ref, () => setOpen(false));
	const shown = useMemo(() => {
		const q = query.trim().toLowerCase().replace(/\s+/g, "-");
		return (q ? names.filter((n) => n.includes(q)) : names).slice(0, 120);
	}, [names, query]);
	return (
		<div className="ts-picker-wrap" ref={ref}>
			<button type="button" className="ts-btn ts-icon-choice" aria-label={`${label}: ${value}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
				<Icon name={value} size={18} color={color} />
				<span className="ts-faint">{value}</span>
			</button>
			{open && (
				<div className="ts-popover ts-icon-popover" role="dialog" aria-label={label}>
					<input className="ts-cell-input" placeholder="Search icons…" aria-label="Search icons" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
					<div className="ts-icon-grid">
						{shown.map((n) => (
							<button
								key={n}
								type="button"
								className={`ts-icon-cell${n === value ? " is-selected" : ""}`}
								title={n}
								aria-label={n}
								onClick={() => {
									onChange(n);
									setOpen(false);
								}}
							>
								<Icon name={n} size={18} />
							</button>
						))}
					</div>
					{names.length > 0 && shown.length === 0 && <p className="ts-faint ts-popover-note">No icons match.</p>}
				</div>
			)}
		</div>
	);
}

/** Colours to pick from quickly (any other can be chosen too). */
const SWATCHES = ["#e53935", "#f4511e", "#fb8c00", "#f9a825", "#43a047", "#00897b", "#0097a7", "#1e88e5", "#3949ab", "#5b5bd6", "#8e24aa", "#d81b60", "#6d4c41", "#546e7a"];

/** Choose a colour: swatches, any colour, and (with `none`) the theme's own. */
export function ColorPicker({ label, value, onChange, none }: { label: string; value: string | null; onChange: (c: string | null) => void; none?: string }) {
	return (
		<div className="ts-swatches" role="radiogroup" aria-label={label}>
			{none && (
				<button type="button" role="radio" aria-checked={value === null} className={`ts-swatch is-none${value === null ? " is-selected" : ""}`} title={none} aria-label={none} onClick={() => onChange(null)}>
					<Icon name="ban" size={14} />
				</button>
			)}
			{SWATCHES.map((c) => (
				<button key={c} type="button" role="radio" aria-checked={value?.toLowerCase() === c} className={`ts-swatch${value?.toLowerCase() === c ? " is-selected" : ""}`} style={{ background: c }} aria-label={c} title={c} onClick={() => onChange(c)} />
			))}
			<label className={`ts-swatch is-custom${value && !SWATCHES.includes(value.toLowerCase()) ? " is-selected" : ""}`} title="Another colour" style={value && !SWATCHES.includes(value.toLowerCase()) ? { background: value, color: "#fff" } : undefined}>
				<input type="color" aria-label="Another colour" value={value ?? "#5b5bd6"} onChange={(e) => onChange(e.target.value)} />
				<Icon name="pipette" size={14} />
			</label>
		</div>
	);
}

/** One of the palette's colours for a value (a status or a choice), or the standard look. */
function PaletteDot({ label, value, onChange }: { label: string; value: PaletteColor | null; onChange: (c: PaletteColor | null) => void }) {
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

/** A list of statuses: each renamed in place (on leaving the box), coloured, moved or removed; and Add status. */
export function StatusList({ statuses, colors, onChange }: { statuses: string[]; colors: ColorMap | undefined; onChange: (statuses: string[], colors: ColorMap | undefined) => void }) {
	const set = (next: string[], map = colors) => onChange(next, pruneColors(map, next));
	const move = (i: number, by: -1 | 1) => {
		const next = [...statuses];
		[next[i], next[i + by]] = [next[i + by], next[i]];
		set(next);
	};
	const add = () => {
		let name = "new";
		for (let n = 2; statuses.includes(name); n++) name = `new ${n}`;
		set([...statuses, name]);
	};
	return (
		<div className="ts-status-list">
			{statuses.map((s, i) => (
				<div key={`${i}:${s}`} className="ts-status-row">
					<PaletteDot label={`Colour of ${s}`} value={(colors?.[s] as PaletteColor | undefined) ?? null} onChange={(c) => set(statuses, withColor(colors, s, c))} />
					<StatusName
						value={s}
						first={i === 0}
						onRename={(to) => {
							const next = statuses.map((x, j) => (j === i ? to : x));
							onChange(next, renameColor(colors, s, to));
						}}
					/>
					<button type="button" className="ts-icon-btn" aria-label={`Move ${s} up`} disabled={i === 0} onClick={() => move(i, -1)}>
						<Icon name="arrow-up" size={14} />
					</button>
					<button type="button" className="ts-icon-btn" aria-label={`Move ${s} down`} disabled={i === statuses.length - 1} onClick={() => move(i, 1)}>
						<Icon name="arrow-down" size={14} />
					</button>
					<button type="button" className="ts-icon-btn" aria-label={`Remove ${s}`} onClick={() => set(statuses.filter((_, j) => j !== i))}>
						<Icon name="x" size={14} />
					</button>
				</div>
			))}
			<button type="button" className="ts-btn is-small" onClick={add}>
				<Icon name="plus" size={14} />
				Add status
			</button>
		</div>
	);
}

/** A status's name: typed freely, changed (with its colour) on Enter or leaving the box. */
function StatusName({ value, first, onRename }: { value: string; first: boolean; onRename: (to: string) => void }) {
	const [text, setText] = useState(value);
	const commit = () => {
		const to = text.trim();
		if (to && to !== value) onRename(to);
		else setText(value);
	};
	return (
		<input
			className="ts-input ts-status-name"
			aria-label={`Status ${value}`}
			value={text}
			title={first ? "The first status is the one new records start with." : undefined}
			onChange={(e) => setText(e.target.value)}
			onBlur={commit}
			onKeyDown={(e) => {
				if (e.key === "Enter") e.currentTarget.blur();
				if (e.key === "Escape") setText(value);
			}}
		/>
	);
}
