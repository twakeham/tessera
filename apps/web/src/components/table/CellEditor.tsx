import { choiceText } from "@tessera/core/choiceValues";
import { isEmptyValue } from "@tessera/core/frontmatter";
import { parseTyped, editText } from "@tessera/core/fieldFormats";
import { asArray, parseLabelledEntry, parseLink } from "@tessera/core/links";
import { addLink, removeLink } from "@tessera/core/relations";
import { isListValued, statusesFor, typeMatchesTarget, type FieldDef } from "@tessera/core/types";
import type { ViewRow } from "@tessera/core/views";
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { AppData } from "../../lib/records";
import { Icon } from "../Icon";
import { useDismiss } from "../useDismiss";
import { chipStyle } from "./CellView";

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Edits one value of a record in place: a text box, a number or date box, a dropdown, a checklist or a record
 * picker, by the field's kind. `onWrite` gets the new value (only when it changed).
 */
export function CellEditor({ target, row, data, label, onWrite, onClose }: { target: { key: string; field?: FieldDef }; row: ViewRow; data: AppData; label: string; onWrite: (key: string, value: unknown) => void; onClose: () => void }) {
	const { key, field } = target;
	const raw = key === "name" ? row.name : row.frontmatter[key];
	const write = (value: unknown) => {
		if (!same(value, raw)) onWrite(key, value);
	};
	const commitAndClose = (value: unknown) => {
		write(value);
		onClose();
	};

	if (key === "name") return <TextBox label={label} initial={row.name} onCommit={(t) => (t.trim() ? commitAndClose(t.trim()) : onClose())} onCancel={onClose} />;
	if (key === "status") {
		const statuses = statusesFor(row.type, data.ctx.groups);
		return <Dropdown label={label} value={typeof raw === "string" ? raw : ""} options={statuses.map((s) => ({ value: s, text: s }))} onCommit={(v) => commitAndClose(v || null)} onCancel={onClose} />;
	}
	if (key === "tags") return <TextBox label={label} initial={asArray(raw).map(String).join(", ")} placeholder="Comma-separated" onCommit={(t) => commitAndClose(splitList(t, true))} onCancel={onClose} />;
	if (!field) return null;
	switch (field.kind) {
		case "textarea":
			return <TextBox label={label} initial={raw == null ? "" : String(raw)} multiline onCommit={(t) => commitAndClose(t.trim() ? t : null)} onCancel={onClose} />;
		case "number":
			return <TypedBox label={label} field={field} raw={raw} data={data} onCommit={commitAndClose} onCancel={onClose} />;
		case "date":
			return <DateBox label={label} raw={raw} data={data} onCommit={commitAndClose} onCancel={onClose} />;
		case "select":
			return <Dropdown label={label} value={typeof raw === "string" ? raw : ""} options={(field.options ?? []).map((o) => ({ value: o, text: choiceText(field, o) }))} onCommit={(v) => commitAndClose(v || null)} onCancel={onClose} />;
		case "multiselect":
			return <Checklist label={label} field={field} value={asArray(raw).map(String)} onChange={write} onClose={onClose} />;
		case "list":
			return <TextBox label={label} initial={asArray(raw).map(String).join(", ")} placeholder="Comma-separated" onCommit={(t) => commitAndClose(splitList(t, false))} onCancel={onClose} />;
		case "relation":
			return <RelationPicker label={label} field={field} row={row} data={data} value={raw} onChange={write} onClose={onClose} />;
		case "boolean":
			return null;
		default:
			return <TextBox label={label} initial={raw == null ? "" : Array.isArray(raw) ? raw.join(", ") : String(raw)} onCommit={(t) => commitAndClose(t.trim() ? t.trim() : null)} onCancel={onClose} />;
	}
}

const splitList = (text: string, tags: boolean) => [
	...new Set(
		text
			.split(",")
			.map((s) => (tags ? s.trim().replace(/^#/, "") : s.trim()))
			.filter(Boolean),
	),
];

/** Commits once, on Enter (Ctrl+Enter when multiline) or leaving the box; Escape cancels. */
function useOnce(onCommit: () => void, onCancel: () => void) {
	const done = useRef(false);
	return {
		commit: () => {
			if (done.current) return;
			done.current = true;
			onCommit();
		},
		cancel: () => {
			if (done.current) return;
			done.current = true;
			onCancel();
		},
		reopen: () => {
			done.current = false;
		},
	};
}

function TextBox({ label, initial, multiline, placeholder, onCommit, onCancel }: { label: string; initial: string; multiline?: boolean; placeholder?: string; onCommit: (text: string) => void; onCancel: () => void }) {
	const [text, setText] = useState(initial);
	const once = useOnce(() => onCommit(text), onCancel);
	const props = {
		className: "ts-cell-input",
		"aria-label": label,
		value: text,
		placeholder,
		autoFocus: true,
		onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => e.currentTarget.select(),
		onBlur: once.commit,
		onKeyDown: (e: React.KeyboardEvent) => {
			if (e.key === "Escape") once.cancel();
			else if (e.key === "Enter" && (!multiline || e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				once.commit();
			}
		},
	};
	return multiline ? <textarea {...props} rows={4} onChange={(e) => setText(e.target.value)} /> : <input {...props} onChange={(e) => setText(e.target.value)} />;
}

/** A number, typed as shown (currency, separators, %) and read back by the field's format. */
function TypedBox({ label, field, raw, data, onCommit, onCancel }: { label: string; field: FieldDef; raw: unknown; data: AppData; onCommit: (v: unknown) => void; onCancel: () => void }) {
	const [text, setText] = useState(() => editText(field, raw, data.env));
	const [error, setError] = useState<string | null>(null);
	const once = useOnce(() => {
		const r = parseTyped(field, text, data.env);
		if (r.ok) onCommit(r.value);
		else onCancel();
	}, onCancel);
	const tryCommit = () => {
		const r = parseTyped(field, text, data.env);
		if (!r.ok) setError(r.error);
		else once.commit();
	};
	return (
		<>
			<input
				className="ts-cell-input is-number"
				aria-label={label}
				aria-invalid={!!error}
				value={text}
				autoFocus
				onFocus={(e) => e.currentTarget.select()}
				onChange={(e) => {
					setText(e.target.value);
					setError(null);
				}}
				onBlur={once.commit}
				onKeyDown={(e) => {
					if (e.key === "Escape") once.cancel();
					else if (e.key === "Enter") {
						e.preventDefault();
						tryCommit();
					}
				}}
			/>
			{error && (
				<div className="ts-cell-problem is-error" role="alert">
					{error}
				</div>
			)}
		</>
	);
}

/** A date, with the browser's date picker. */
function DateBox({ label, raw, data, onCommit, onCancel }: { label: string; raw: unknown; data: AppData; onCommit: (v: unknown) => void; onCancel: () => void }) {
	const dates = data.ctx.dates;
	const [iso, setIso] = useState(() => dates.toPicker?.(raw) ?? "");
	const once = useOnce(() => onCommit(iso ? (dates.fromPicker?.(iso) ?? iso) : null), onCancel);
	return (
		<input
			type="date"
			className="ts-cell-input"
			aria-label={label}
			value={iso}
			autoFocus
			onChange={(e) => setIso(e.target.value)}
			onBlur={once.commit}
			onKeyDown={(e) => {
				if (e.key === "Escape") once.cancel();
				else if (e.key === "Enter") {
					e.preventDefault();
					once.commit();
				}
			}}
		/>
	);
}

/** One of a list (a choice field or a status); the empty entry clears it. */
function Dropdown({ label, value, options, onCommit, onCancel }: { label: string; value: string; options: { value: string; text: string }[]; onCommit: (v: string) => void; onCancel: () => void }) {
	const once = useOnce(() => {}, onCancel);
	const known = options.some((o) => o.value === value);
	return (
		<select
			className="ts-cell-input"
			aria-label={label}
			value={value}
			autoFocus
			onChange={(e) => {
				once.commit();
				onCommit(e.target.value);
			}}
			onBlur={once.cancel}
			onKeyDown={(e) => {
				if (e.key === "Escape") once.cancel();
			}}
		>
			<option value="">—</option>
			{!known && value && <option value={value}>{value} (not an option)</option>}
			{options.map((o) => (
				<option key={o.value} value={o.value}>
					{o.text}
				</option>
			))}
		</select>
	);
}

/**
 * Places a popover under its cell (above when there's no room below), fixed to the window, so a table that scrolls
 * in its own box doesn't cut it off. It follows the cell as things scroll.
 */
function useAnchored(ref: RefObject<HTMLElement | null>) {
	useLayoutEffect(() => {
		const el = ref.current;
		const cell = el?.parentElement;
		if (!el || !cell) return;
		const place = () => {
			const a = cell.getBoundingClientRect();
			const h = el.offsetHeight;
			const below = a.bottom + 2 + h <= window.innerHeight - 8 || a.top - 2 - h < 8;
			el.style.position = "fixed";
			el.style.top = `${below ? a.bottom + 2 : a.top - 2 - h}px`;
			el.style.left = `${Math.max(8, Math.min(a.left, window.innerWidth - el.offsetWidth - 8))}px`;
		};
		place();
		const ro = new ResizeObserver(place);
		ro.observe(el);
		window.addEventListener("scroll", place, true);
		window.addEventListener("resize", place);
		return () => {
			ro.disconnect();
			window.removeEventListener("scroll", place, true);
			window.removeEventListener("resize", place);
		};
	}, [ref]);
}

/** Several of a list: ticking writes straight away; it stays open until you click away or press Escape. */
function Checklist({ label, field, value, onChange, onClose }: { label: string; field: FieldDef; value: string[]; onChange: (v: string[]) => void; onClose: () => void }) {
	const ref = useRef<HTMLDivElement>(null);
	const [chosen, setChosen] = useState(value);
	useDismiss(ref, onClose);
	useAnchored(ref);
	const toggle = (o: string) => {
		const next = chosen.includes(o) ? chosen.filter((x) => x !== o) : (field.options ?? []).filter((x) => x === o || chosen.includes(x));
		setChosen(next);
		onChange(next);
	};
	return (
		<div ref={ref} className="ts-popover" role="group" aria-label={label}>
			{(field.options ?? []).map((o, i) => (
				<label key={o} className="ts-popover-item">
					<input type="checkbox" checked={chosen.includes(o)} autoFocus={i === 0} onChange={() => toggle(o)} />
					<span>{choiceText(field, o)}</span>
				</label>
			))}
			{!field.options?.length && <p className="ts-faint ts-popover-note">This field has no options yet.</p>}
		</div>
	);
}

const linkedIds = (value: unknown, labelled: boolean): { id: string; label?: string }[] =>
	asArray(value)
		.map((v) => (labelled ? parseLabelledEntry(v) : (() => {
			const link = parseLink(v);
			return link ? { link, label: undefined } : null;
		})()))
		.filter((p): p is NonNullable<typeof p> => !!p)
		.map((p) => ({ id: p.link.path, ...(p.label ? { label: p.label } : {}) }));

/**
 * Links to other records: what's linked (with ✕ to remove), then a search over the records the field can link to.
 * A field holding one link closes once one is chosen.
 */
function RelationPicker({ label, field, row, data, value, onChange, onClose }: { label: string; field: FieldDef; row: ViewRow; data: AppData; value: unknown; onChange: (v: unknown) => void; onClose: () => void }) {
	const ref = useRef<HTMLDivElement>(null);
	const [current, setCurrent] = useState(value);
	const [query, setQuery] = useState("");
	useDismiss(ref, onClose);
	useAnchored(ref);
	const list = isListValued(field);
	const labelled = !!field.labelled;
	const linked = linkedIds(current, labelled);
	const linkedSet = new Set(linked.map((l) => l.id));
	const candidates = useMemo(() => {
		const q = query.trim().toLowerCase();
		return data.rows
			.filter((r) => r.path !== row.path && typeMatchesTarget(r.type, field.targets) && (!q || r.name.toLowerCase().includes(q)))
			.sort((a, b) => a.name.localeCompare(b.name))
			.slice(0, 50);
	}, [data.rows, row.path, field.targets, query]);
	const set = (next: unknown) => {
		const v = isEmptyValue(next) ? (list ? [] : null) : next;
		setCurrent(v);
		onChange(v);
	};
	const toggle = (id: string) => {
		if (linkedSet.has(id)) set(removeLink(current, (p) => p === id));
		else {
			set(addLink(current, id, { multiple: list, labelled }));
			if (!list) onClose();
		}
	};

	return (
		<div ref={ref} className="ts-popover ts-picker" role="dialog" aria-label={label}>
			{linked.length > 0 && (
				<div className="ts-picker-linked">
					{linked.map((l) => {
						const target = data.byId.get(l.id);
						return (
							<span key={`${l.id}:${l.label ?? ""}`} className={`ts-chip${target ? "" : " is-missing"}`} style={chipStyle(target?.type.color)}>
								{target && <Icon name={target.type.icon} size={13} color={target.type.color} />}
								<span className="ts-chip-name">{target?.name ?? l.id}</span>
								{l.label && <span className="ts-chip-label">{l.label}</span>}
								<button type="button" className="ts-chip-remove" aria-label={`Remove ${target?.name ?? l.id}`} onClick={() => set(removeLink(current, (p) => p === l.id))}>
									<Icon name="x" size={12} />
								</button>
							</span>
						);
					})}
				</div>
			)}
			<input className="ts-cell-input" aria-label={`Find a record to link`} placeholder="Find a record…" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
			<div className="ts-picker-list" role="listbox" aria-label="Records" aria-multiselectable={list}>
				{candidates.map((r) => (
					<button key={r.path} type="button" role="option" aria-selected={linkedSet.has(r.path)} className={`ts-popover-item${linkedSet.has(r.path) ? " is-selected" : ""}`} onClick={() => toggle(r.path)}>
						<Icon name={r.type.icon} size={14} color={r.type.color} />
						<span className="ts-picker-name">
							{r.name}
							{r.subtitle && <span className="ts-picker-sub">{r.subtitle}</span>}
						</span>
						{linkedSet.has(r.path) && <Icon name="check" size={14} className="ts-picker-check" />}
					</button>
				))}
				{candidates.length === 0 && <p className="ts-faint ts-popover-note">{query ? "No records match." : "There are no records it can link to yet."}</p>}
			</div>
		</div>
	);
}
