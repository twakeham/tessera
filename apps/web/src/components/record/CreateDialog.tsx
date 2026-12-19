/**
 * The create dialog: a new record's name and status, then its type's form as the layout has it for the dialog
 * (frames and tabs left out of it skipped), required fields it wouldn't otherwise show in a "Required" frame, and
 * "Show more fields" for the rest. Values are edited as on a record's page; Create (Ctrl+Enter) adds the record,
 * Create and open goes to it.
 */
import { emptyFormValues, linkedValues } from "@tessera/core/defaults";
import { evalWhen, hiddenFields, type WhenContext } from "@tessera/core/formConditions";
import { NOTE_ITEMS, normaliseLayout, renameLayoutKey, resolveLayout, type FormLayout, type LayoutField, type LayoutNode, type LayoutWhen } from "@tessera/core/formLayout";
import { isEmptyValue } from "@tessera/core/frontmatter";
import { COMMON_KEYS, statusesFor, storedFields, type EntityTypeDef } from "@tessera/core/types";
import type { ViewRow } from "@tessera/core/views";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AppData, NewValues } from "../../lib/records";
import { Icon } from "../Icon";
import { RecordForm, recordCells, whenChecker, type FormEnv } from "./RecordForm";

/** The stand-in id of the record being made (so its form can be worked out like a saved one's). */
const NEW_ID = "@new";

interface State {
	name: string;
	status: string;
	tags: string[];
	fields: Record<string, unknown>;
}

const hasValue = (v: unknown) => !isEmptyValue(v) && v !== false;

/** The fields a layout shows in the dialog: in parts it includes, whose conditions hold. */
function shownKeys(nodes: LayoutNode[], include: (part: { create?: false }) => boolean, visible: (w: LayoutWhen | undefined) => boolean, out = new Set<string>()): Set<string> {
	for (const n of nodes) {
		if (n.kind === "field") {
			if (visible(n.when)) out.add(n.key);
		} else if (n.kind === "frame") {
			if (include(n) && visible(n.when)) shownKeys(n.items, include, visible, out);
		} else if (n.kind === "columns") n.columns.forEach((c) => shownKeys(c, include, visible, out));
		else if (n.kind === "tabs") n.tabs.forEach((t) => include(t) && visible(t.when) && shownKeys(t.items, include, visible, out));
	}
	return out;
}

/** The form inside the dialog. `preview`: the Layout tab's, which can be filled in but creates nothing. */
export function CreateForm({ type, data, preview, initial, onCancel, onSubmit }: { type: EntityTypeDef; data: AppData; preview?: boolean; /** values to start with (a view's filter's) */ initial?: NewValues; onCancel?: () => void; onSubmit?: (name: string, values: NewValues, open: boolean) => Promise<void> }) {
	const groups = data.ctx.groups;
	const stored = storedFields(type);
	const statuses = statusesFor(type, groups);
	/** fields the user has set (a linked record's value doesn't overwrite them) */
	const touched = useRef(new Set<string>());
	/** "From a linked record" defaults: copied through relation `changed`, or with none, into empty fields. */
	const fillLinked = (fields: Record<string, unknown>, changed?: string): Record<string, unknown> => {
		const keys = new Set(stored.filter((f) => f.defaultFrom?.kind === "linked" && !touched.current.has(f.key) && (changed ? f.defaultFrom.via === changed : isEmptyValue(fields[f.key]))).map((f) => f.key));
		if (!keys.size) return fields;
		const got = linkedValues(type, fields, (id) => data.byId.get(id)?.frontmatter ?? null, (k) => keys.has(k));
		const out = { ...fields };
		for (const k of keys) {
			if (got[k] !== undefined) out[k] = got[k];
			else if (changed) delete out[k];
		}
		return out;
	};
	const [state, setState] = useState<State>(() => {
		const blank = emptyFormValues(type, groups, "", { today: data.ctx.today, dates: data.ctx.dates });
		for (const k of Object.keys(initial?.fields ?? {})) touched.current.add(k);
		return { name: "", status: initial?.status || blank.status, tags: initial?.tags ?? [], fields: fillLinked({ ...blank.fields, ...initial?.fields }) };
	});
	// Writes land in the ref at once, so Create straight after leaving a box sees them.
	const stateRef = useRef(state);
	stateRef.current = state;
	const set = (patch: Partial<State>) => {
		stateRef.current = { ...stateRef.current, ...patch };
		setState(stateRef.current);
	};
	const [editing, setEditing] = useState<string | null>(null);
	const [showAll, setShowAll] = useState(false);
	/** Create was tried: missing required fields show from then on */
	const [tried, setTried] = useState(false);
	const [message, setMessage] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const nameRef = useRef<HTMLInputElement>(null);

	// The record being made, as the form sees a saved one.
	const row = useMemo<ViewRow>(
		() => ({ path: NEW_ID, name: state.name, type, status: state.status || null, subtitle: null, tags: state.tags, mtime: 0, ctime: 0, order: null, frontmatter: { ...state.fields, status: state.status, tags: state.tags }, aliases: [] }),
		[state, type],
	);
	const cells = useMemo(() => recordCells(row, data), [row, data]);
	const whenCtx: WhenContext = { types: data.ctx.types, groups, dates: data.ctx.dates, today: data.ctx.today, resolve: (id) => data.ctx.resolve(id, NEW_ID), view: data.ctx, path: NEW_ID };
	const typeLayout = type.form?.layout ? normaliseLayout(type.form.layout) : null;
	const condHidden = typeLayout ? hiddenFields(typeLayout, type, row.frontmatter, whenCtx) : new Set<string>();
	const requiredNow = new Set(stored.filter((f) => f.required || (f.rules?.requiredWhen && evalWhen(f.rules.requiredWhen, type, row.frontmatter, whenCtx))).map((f) => f.key));
	const visible = whenChecker(row, data);

	// What the dialog shows: the layout (with a Required frame for what it leaves out), or without one, the fields
	// that matter for a new record.
	let layout: FormLayout;
	let hidden = 0;
	if (typeLayout) {
		const resolved = resolveLayout(typeLayout, type);
		const shown = shownKeys(resolved.items, (p) => showAll || p.create !== false, (w) => !w || visible(w));
		if (showAll && !typeLayout.hideUnplaced) resolved.unplaced.forEach((k) => shown.add(k));
		const needed = showAll ? [] : stored.filter((f) => !shown.has(f.key) && !condHidden.has(f.key) && (requiredNow.has(f.key) || (touched.current.has(f.key) && hasValue(state.fields[f.key]))));
		hidden = stored.filter((f) => !shown.has(f.key) && !condHidden.has(f.key) && !needed.includes(f)).length;
		const extra: LayoutNode[] = needed.length ? [{ kind: "frame", caption: needed.every((f) => requiredNow.has(f.key)) ? "Required" : "Required and filled in", items: needed.map((f) => ({ kind: "field", key: f.key })) }] : [];
		// Taken from where they're placed (in a part the dialog leaves out), so they show in the Required frame.
		const base = needed.reduce((l, f) => renameLayoutKey(l, f.key, null), typeLayout);
		layout = { ...base, items: [...base.items, ...extra] };
	} else {
		const subtitle = new Set(type.card?.subtitle ?? []);
		const keys = stored.filter((f) => showAll || f.inModal || requiredNow.has(f.key) || subtitle.has(f.key) || touched.current.has(f.key)).map((f) => f.key);
		hidden = stored.length - keys.length;
		layout = { items: keys.map((key) => ({ kind: "field", key })), hideUnplaced: true };
	}
	const placed = resolveLayout(layout, type);
	const namePlaced = layoutHas(layout, NOTE_ITEMS.name);

	// Problems: broken values as they're typed; missing required ones once Create is tried.
	const problems = new Map([...cells.problems].map(([k, ps]) => [k, ps.filter((p) => tried || !p.missing)] as const).filter(([, ps]) => ps.length));

	const write = (key: string, value: unknown) => {
		if (key === "name") return set({ name: String(value ?? "") });
		if (key === COMMON_KEYS.status) return set({ status: String(value ?? "") });
		if (key === COMMON_KEYS.tags) return set({ tags: (value as string[] | null) ?? [] });
		touched.current.add(key);
		const fields = { ...stateRef.current.fields };
		if (isEmptyValue(value)) delete fields[key];
		else fields[key] = value;
		set({ fields: fillLinked(fields, key) });
	};

	const submit = async (open: boolean) => {
		if (preview || busy) return;
		// A box still being typed in commits as it's left.
		const a = document.activeElement;
		if (a instanceof HTMLElement && rootRef.current?.contains(a) && a !== nameRef.current && a.matches("input, textarea")) a.blur();
		const s = stateRef.current;
		if (!s.name.trim()) {
			setMessage("Give it a name.");
			nameRef.current?.focus();
			return;
		}
		const r: ViewRow = { ...row, name: s.name, status: s.status, tags: s.tags, frontmatter: { ...s.fields, status: s.status, tags: s.tags } };
		const now = data.problems(r);
		const off = typeLayout ? hiddenFields(typeLayout, type, r.frontmatter, whenCtx) : new Set<string>();
		// Required fields a condition hides aren't required just now; auto-numbered ones get their number on creating.
		const missing = now.filter((p) => p.missing && !off.has(p.key) && stored.find((f) => f.key === p.key)?.defaultFrom?.kind !== "auto");
		const broken = now.filter((p) => !p.missing && p.severity === "error");
		if (missing.length || broken.length) {
			setTried(true);
			const label = (k: string) => stored.find((f) => f.key === k)?.label || k;
			setMessage(missing.length ? `Still needed: ${[...new Set(missing.map((p) => label(p.key)))].join(", ")}.` : `Please fix: ${[...new Set(broken.map((p) => label(p.key)))].join(", ")}.`);
			return;
		}
		setBusy(true);
		setMessage(null);
		try {
			await onSubmit?.(s.name.trim(), { status: s.status || null, tags: s.tags, fields: Object.fromEntries(Object.entries(s.fields).filter(([, v]) => !isEmptyValue(v))) }, open);
		} catch (e) {
			setMessage((e as Error).message);
			setBusy(false);
		}
	};
	const submitRef = useRef(submit);
	submitRef.current = submit;
	useEffect(() => {
		if (!preview) nameRef.current?.focus();
	}, [preview]);

	const nameBox = (slot?: LayoutField) => (
		<input
			ref={nameRef}
			className="ts-input ts-create-name"
			aria-label="Name"
			placeholder={slot?.placeholder || `${type.name || "Record"} name`}
			value={state.name}
			aria-invalid={message === "Give it a name." && !state.name.trim()}
			onChange={(e) => set({ name: e.target.value })}
			onKeyDown={(e) => {
				if (e.key === "Enter" && !e.nativeEvent.isComposing) {
					e.preventDefault();
					void submitRef.current(false);
				}
			}}
		/>
	);
	const env: FormEnv = { row, data, cells: cells.cells, columns: cells.columns, problems, editing, setEditing, write, visible, create: { all: showAll }, renderName: nameBox };

	return (
		<div
			ref={rootRef}
			className="ts-create"
			onKeyDown={(e) => {
				if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
					e.preventDefault();
					void submitRef.current(false);
				}
			}}
		>
			<div className="ts-create-top">
				{!namePlaced && (
					<label className="ts-create-field">
						<span>Name</span>
						{nameBox()}
					</label>
				)}
				{!placed.placesStatus && statuses.length > 0 && (
					<label className="ts-create-field is-status">
						<span>Status</span>
						<select className="ts-input" aria-label="Status" value={statuses.includes(state.status) ? state.status : ""} onChange={(e) => set({ status: e.target.value })}>
							{!statuses.includes(state.status) && <option value="">—</option>}
							{statuses.map((s) => (
								<option key={s} value={s}>
									{s}
								</option>
							))}
						</select>
					</label>
				)}
			</div>
			<RecordForm env={env} layout={layout} />
			{(hidden > 0 || showAll) && (
				<button type="button" className="ts-btn is-small ts-create-more" onClick={() => setShowAll((v) => !v)}>
					{showAll ? "Show fewer fields" : `Show ${hidden} more field${hidden === 1 ? "" : "s"}`}
				</button>
			)}
			{message && (
				<p className="ts-cell-problem is-error" role="alert">
					{message}
				</p>
			)}
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onCancel} disabled={preview}>
					Cancel
				</button>
				<button type="button" className="ts-btn" onClick={() => void submit(true)} disabled={preview || busy}>
					Create and open
				</button>
				<button type="button" className="ts-btn is-primary" onClick={() => void submit(false)} disabled={preview || busy} title="Ctrl+Enter">
					{busy ? "Creating…" : "Create"}
				</button>
			</footer>
		</div>
	);
}

/** Whether a layout places a key anywhere. */
function layoutHas(layout: FormLayout, key: string): boolean {
	return shownKeys(layout.items, () => true, () => true).has(key);
}

/** The create dialog: shown while it's mounted (closing it, by Cancel, Escape or creating, calls `onClose`). */
export function CreateDialog({ type, data, initial, onClose, onCreate }: { type: EntityTypeDef; data: AppData; initial?: NewValues; onClose: () => void; onCreate: (name: string, values: NewValues, open: boolean) => Promise<void> }) {
	const ref = useRef<HTMLDialogElement>(null);
	/** Escape pressed while a value was being edited: it closes that, not the dialog */
	const keepOpen = useRef(false);
	useEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	return (
		<dialog
			ref={ref}
			className="ts-dialog ts-create-dialog"
			aria-labelledby="ts-create-title"
			onKeyDownCapture={(e) => {
				if (e.key === "Escape") keepOpen.current = !!ref.current?.querySelector(".ts-slot-value.is-editing, .ts-popover");
			}}
			onKeyDown={(e) => {
				// Escape is handled here, not by the browser (which, once a close is held back, can skip the next one).
				if (e.key !== "Escape") return;
				e.preventDefault();
				if (keepOpen.current) keepOpen.current = false;
				else onClose();
			}}
			onCancel={(e) => e.preventDefault()}
			onClose={onClose}
		>
			<header className="ts-dialog-head">
				<Icon name={type.icon} size={20} color={type.color} />
				<h2 id="ts-create-title">New {(type.name || "record").toLowerCase()}</h2>
				<button type="button" className="ts-icon-btn" aria-label="Close" onClick={onClose}>
					<Icon name="x" />
				</button>
			</header>
			<CreateForm
				type={type}
				data={data}
				initial={initial}
				onCancel={onClose}
				onSubmit={async (name, values, open) => {
					await onCreate(name, values, open);
					onClose();
				}}
			/>
		</dialog>
	);
}
