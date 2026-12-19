/**
 * A view as a board: buckets side by side (one column's values), cards in them, optionally split into swimlanes.
 * Cards are dragged (mouse, pen or touch) or moved from their menu between buckets, which changes the value; within
 * a bucket they keep a manual order unless the view is sorted.
 */
import { Link } from "@tanstack/react-router";
import { BUCKET_NONE, BUCKET_PAGE, bucketColumn, bucketKeyOf, bucketsOf, bucketStep, boardOf, cardFieldIds, cardWidth, moveBucketOrder, orderRows, type Bucket } from "@tessera/core/board";
import { canMoveCard, valueOfKey, withCardMoved, writeKeyOf } from "@tessera/core/boardMoves";
import { choiceColor, statusColorAmong } from "@tessera/core/colors";
import { sourceTypes, type BoardDef, type ResolvedColumn, type ResultGroup, type ResultRow, type ViewDef, type ViewResult } from "@tessera/core/views";
import type { EntityTypeDef } from "@tessera/core/types";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { changeOf, useRecordActions, type AppData, type NewValues, type RecordChanges } from "../../lib/records";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { usePopupMenu, type PopupItem } from "../PopupMenu";
import { CellEditor } from "../table/CellEditor";
import { CellView, editTarget, Pill } from "../table/CellView";

const merge = (a: RecordChanges, b: RecordChanges): RecordChanges => ({ ...a, ...b, ...(a.fields || b.fields ? { fields: { ...a.fields, ...b.fields } } : {}) });

/** The swimlane of cards made or changed here that the filter now leaves out. */
const OUTSIDE = "\u0000outside";

/** Where a dragged card would go. */
interface Target {
	lane: string;
	key: string;
	before: string | null;
	/** the card can't go there (the field can't be changed, or its type doesn't have it) */
	denied?: string;
}

export function BoardView({
	def,
	result,
	outside = [],
	data,
	onBoard,
	onTouched,
	onCreate,
}: {
	/** the view with the board's defaults filled in */
	def: ViewDef;
	result: ViewResult;
	/** records made or changed here that the filter now leaves out (shown, marked, until the page is left) */
	outside?: ResultRow[];
	data: AppData;
	/** change the board's settings (in the view as saved, not its defaults) */
	onBoard: (fn: (b: BoardDef) => BoardDef) => void;
	onTouched: (id: string) => void;
	/** add a record of a type, starting with these values */
	onCreate: (type: EntityTypeDef, initial: NewValues) => void;
}) {
	const lookup = useMemo(() => ({ types: data.ctx.types, groups: data.ctx.groups }), [data]);
	const board = boardOf(def);
	const col = useMemo(() => bucketColumn(def, lookup), [def, lookup]);
	const actions = useRecordActions(data.app.id);
	const popup = usePopupMenu();
	const sorted = def.sort.length > 0;
	const sources = useMemo(() => sourceTypes(def, data.ctx.types), [def, data]);
	const outsideIds = useMemo(() => new Set(outside.map((r) => r.row.path)), [outside]);
	const fields = useMemo(() => cardFieldIds(def).map((id) => result.known.get(id)).filter((c): c is ResolvedColumn => !!c), [def, result]);
	const swimCol = board.swimlanes ? (result.known.get(board.swimlanes.by) ?? null) : null;
	const [more, setMore] = useState<ReadonlySet<string>>(new Set());
	const [editing, setEditing] = useState<{ row: string; col: string } | null>(null);
	const [limitFor, setLimitFor] = useState<Bucket | null>(null);
	const [collapsedLanes, setCollapsedLanes] = useState<ReadonlySet<string>>(new Set());

	const all = useMemo(() => [...result.rows, ...outside], [result, outside]);
	const buckets = useMemo(() => (col ? bucketsOf(col, all, board) : []), [col, all, board]);
	const shown = buckets.filter((b) => !b.hidden);
	const lanes: { key: string; label: string; rows: ResultRow[]; group?: ResultGroup }[] = useMemo(() => {
		if (!result.groups) return [{ key: "", label: "", rows: all }];
		const extra = outside.length ? [{ key: OUTSIDE, label: "Outside this view's filter", rows: outside }] : [];
		return [...result.groups.map((g) => ({ key: g.key, label: g.label, rows: g.rows, group: g })), ...extra];
	}, [result, outside, all]);
	const rowsIn = (rows: ResultRow[], key: string) => {
		const here = rows.filter((r) => col && bucketKeyOf(r.cells[col.id], col) === key);
		return sorted ? here : orderRows(here, board.order[key]);
	};

	const write = (id: string, changes: RecordChanges) => {
		onTouched(id);
		actions.update(id, changes);
	};
	const typeOf = (id: string) => data.byId.get(id)?.type;
	const bucketWrites = col ? writeKeyOf(col) : null;
	const laneWrites = swimCol ? writeKeyOf(swimCol) : null;

	/** Whether a card can go to a bucket and lane, and why not. */
	const denial = (id: string, fromKey: string, fromLane: string, to: { key: string; lane: string }): string | undefined => {
		const t = typeOf(id);
		if (!t || !col) return "It can't be moved.";
		if (to.lane === OUTSIDE && fromLane !== OUTSIDE) return "That's for records outside the view's filter.";
		if (to.key !== fromKey && !canMoveCard(col, t)) return bucketWrites ? `${t.plural || t.name} have no ${col.label}.` : `${col.label} can't be changed from the board.`;
		if (to.lane !== fromLane && to.lane !== OUTSIDE && (!swimCol || !canMoveCard(swimCol, t))) return swimCol ? `${swimCol.label} can't be changed from the board.` : "It can't change lanes.";
		return undefined;
	};

	const move = (id: string, fromKey: string, fromLane: string, to: Target) => {
		if (to.denied || !col) return;
		let changes: RecordChanges = {};
		if (to.key !== fromKey && bucketWrites) changes = merge(changes, changeOf(bucketWrites, valueOfKey(col, to.key)));
		if (to.lane !== fromLane && to.lane !== OUTSIDE && swimCol && laneWrites) changes = merge(changes, changeOf(laneWrites, valueOfKey(swimCol, to.lane)));
		if (Object.keys(changes).length) write(id, changes);
		if (!sorted) {
			const order = rowsIn(all, to.key).map((r) => r.row.path);
			onBoard((b) => withCardMoved(b, id, fromKey, to.key, order, to.before));
		}
	};

	// Dragging a card: it follows the pointer, and a line shows where it would go.
	const [drag, setDrag] = useState<{ id: string; name: string; fromKey: string; fromLane: string; x: number; y: number; dx: number; dy: number; w: number; target: Target | null } | null>(null);
	const pending = useRef<{ id: string; name: string; fromKey: string; fromLane: string; x: number; y: number; rect: DOMRect; pointer: number } | null>(null);
	const justDragged = useRef(false);
	const targetAt = (x: number, y: number, d: { id: string; fromKey: string; fromLane: string }): Target | null => {
		const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-bucket]");
		if (!el) return null;
		const key = el.dataset.bucket!;
		const lane = el.dataset.lane ?? "";
		const cards = [...el.querySelectorAll<HTMLElement>("[data-card]")].filter((c) => c.dataset.card !== d.id);
		const next = cards.find((c) => {
			const r = c.getBoundingClientRect();
			return y < r.top + r.height / 2;
		});
		return { key, lane, before: next?.dataset.card ?? null, denied: denial(d.id, d.fromKey, d.fromLane, { key, lane }) };
	};
	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			const p = pending.current;
			if (!p || e.pointerId !== p.pointer) return;
			if (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return;
			const base = drag ?? { id: p.id, name: p.name, fromKey: p.fromKey, fromLane: p.fromLane, dx: p.x - p.rect.left, dy: p.y - p.rect.top, w: p.rect.width };
			setDrag({ ...base, x: e.clientX, y: e.clientY, target: targetAt(e.clientX, e.clientY, base) });
			edgeScroll(e.clientX, e.clientY);
		};
		const onUp = (e: PointerEvent) => {
			const p = pending.current;
			if (!p || e.pointerId !== p.pointer) return;
			pending.current = null;
			if (drag) {
				// The click that ends a drag doesn't open the card's record.
				justDragged.current = true;
				window.setTimeout(() => (justDragged.current = false), 0);
			}
			if (drag?.target) move(drag.id, drag.fromKey, drag.fromLane, drag.target);
			setDrag(null);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape" && pending.current) {
				pending.current = null;
				setDrag(null);
			}
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
			window.removeEventListener("keydown", onKey);
		};
	});
	const startDrag = (e: ReactPointerEvent, r: ResultRow, key: string, lane: string) => {
		if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, select, textarea, .ts-card-field.is-editable, .is-editing")) return;
		pending.current = { id: r.row.path, name: r.row.name, fromKey: key, fromLane: lane, x: e.clientX, y: e.clientY, rect: e.currentTarget.getBoundingClientRect(), pointer: e.pointerId };
		scroller.current = e.currentTarget.closest(".ts-app-main");
	};
	/** While dragging near the page's edge, scroll it (buckets and lanes off screen come into reach). */
	const scroller = useRef<Element | null>(null);
	const edgeScroll = (x: number, y: number) => {
		const el = scroller.current;
		if (!el) return;
		const r = el.getBoundingClientRect();
		const zone = 48;
		const dx = x > r.right - zone ? 24 : x < r.left + zone ? -24 : 0;
		const dy = y > r.bottom - zone ? 24 : y < r.top + zone ? -24 : 0;
		if (dx || dy) el.scrollBy(dx, dy);
	};

	const bucketColour = (key: string) => {
		if (!col || key === BUCKET_NONE) return null;
		if (col.def.kind === "builtin" && col.def.key === "status") return statusColorAmong(key, sources, data.ctx.groups);
		return col.kind === "choice" ? choiceColor(col.field, key) : null;
	};
	const bucketTitle = (b: Bucket) => (b.key === BUCKET_NONE ? `No ${col?.label.toLowerCase() ?? "value"}` : b.label);

	const cardMenu = (at: { x: number; y: number }, r: ResultRow, key: string, lane: string) => {
		const items: PopupItem[] = [];
		for (const b of shown) {
			if (b.key === key) continue;
			const denied = denial(r.row.path, key, lane, { key: b.key, lane });
			items.push({ label: `Move to ${bucketTitle(b)}`, icon: "arrow-right", disabled: !!denied, onSelect: () => move(r.row.path, key, lane, { key: b.key, lane, before: null }) });
		}
		if (items.length) items.push("separator");
		items.push({ label: "Delete", icon: "trash-2", danger: true, onSelect: () => actions.remove({ id: r.row.path, name: r.row.name }) });
		popup.open(at, items, `${r.row.name} card`);
	};

	const bucketMenu = (at: { x: number; y: number }, b: Bucket, lane: string) => {
		const keys = buckets.map((x) => x.key);
		const natural = bucketsOf(col!, [], { ...board, bucketOrder: undefined, hideEmpty: undefined }).map((x) => x.key);
		const step = (dir: -1 | 1) => bucketStep(shown.map((x) => x.key), b.key, dir);
		const moveTo = (dir: -1 | 1) => {
			const before = step(dir);
			if (before === undefined) return;
			onBoard((x) => {
				const order = moveBucketOrder(keys, natural, b.key, before);
				const next = { ...x };
				if (order) next.bucketOrder = order;
				else delete next.bucketOrder;
				return next;
			});
		};
		const collapsed = board.collapsedBuckets.includes(b.key);
		const addType = sources.find((t) => canMoveCard(col!, t)) ?? sources[0];
		const items: PopupItem[] = [
			{
				label: `Add a card here`,
				icon: "plus",
				disabled: !addType || (b.key !== BUCKET_NONE && !bucketWrites),
				onSelect: () => addType && onCreate(addType, initialFor(b.key, lane)),
			},
			"separator",
			{ label: collapsed ? "Expand" : "Collapse", icon: collapsed ? "chevrons-left-right" : "chevrons-right-left", onSelect: () => onBoard((x) => ({ ...x, collapsedBuckets: collapsed ? x.collapsedBuckets.filter((k) => k !== b.key) : [...x.collapsedBuckets, b.key] })) },
			{ label: "Hide", icon: "eye-off", onSelect: () => onBoard((x) => ({ ...x, hiddenBuckets: [...x.hiddenBuckets.filter((k) => k !== b.key), b.key] })) },
			{ label: "Move left", icon: "arrow-left", disabled: step(-1) === undefined, onSelect: () => moveTo(-1) },
			{ label: "Move right", icon: "arrow-right", disabled: step(1) === undefined, onSelect: () => moveTo(1) },
			"separator",
			{ label: board.limits[b.key] ? "Change the limit…" : "Set a limit…", icon: "gauge", onSelect: () => setLimitFor(b) },
		];
		popup.open(at, items, `${bucketTitle(b)} bucket`);
	};

	/** A new card's values in a bucket (and lane). */
	const initialFor = (key: string, lane: string): NewValues => {
		let changes: RecordChanges = {};
		if (col && bucketWrites) changes = merge(changes, changeOf(bucketWrites, valueOfKey(col, key)));
		if (swimCol && laneWrites && lane) changes = merge(changes, changeOf(laneWrites, valueOfKey(swimCol, lane)));
		return { ...(changes.status !== undefined ? { status: changes.status } : {}), ...(changes.fields ? { fields: changes.fields } : {}) };
	};

	if (!col)
		return (
			<p className="ts-muted ts-board-empty">
				<Icon name="info" size={14} /> Choose what the buckets are in the View options: a status, choice, yes/no or single-link column.
			</p>
		);

	const width = cardWidth(def);
	const card = (r: ResultRow, key: string, lane: string) => {
		const dragging = drag?.id === r.row.path;
		return (
			<article
				key={r.row.path}
				data-card={r.row.path}
				className={`ts-card${dragging ? " is-dragging" : ""}${outsideIds.has(r.row.path) ? " is-outside" : ""}`}
				aria-label={r.row.name}
				onPointerDown={(e) => startDrag(e, r, key, lane)}
				onContextMenu={(e) => {
					e.preventDefault();
					cardMenu({ x: e.clientX, y: e.clientY }, r, key, lane);
				}}
			>
				<header className="ts-card-head">
					<Link
						to="/a/$app/r/$id"
						params={{ app: data.app.id, id: r.row.path }}
						className="ts-card-title"
						draggable={false}
						onClick={(e) => {
							if (justDragged.current) e.preventDefault();
						}}
					>
						{r.row.name}
					</Link>
					<button
						type="button"
						className="ts-icon-btn ts-card-menu"
						aria-label={`Actions for ${r.row.name}`}
						onClick={(e) => {
							const b = e.currentTarget.getBoundingClientRect();
							cardMenu({ x: b.left, y: b.bottom + 2 }, r, key, lane);
						}}
					>
						<Icon name="ellipsis" size={14} />
					</button>
				</header>
				{board.cardSubtitle && r.row.subtitle && <p className="ts-card-subtitle">{r.row.subtitle}</p>}
				{fields.length > 0 && (
					<dl className="ts-card-fields">
						{fields.map((f) => {
							const target = editTarget(f, r.row);
							const isEditing = editing?.row === r.row.path && editing.col === f.id;
							const toggle = target?.field?.kind === "boolean" ? (on: boolean) => write(r.row.path, changeOf(target.key, on)) : undefined;
							const editable = !!target && !toggle;
							const cell = r.cells[f.id];
							if (!isEditing && !board.cardLabels && !cell?.text && cell?.value !== true && !editable) return null;
							return (
								<div key={f.id} className={`ts-card-field${isEditing ? " is-editing" : ""}${editable ? " is-editable" : ""}`} data-col={f.id}>
									{board.cardLabels && <dt>{f.label}</dt>}
									<dd
										tabIndex={editable && !isEditing ? 0 : undefined}
										aria-label={editable && !isEditing ? `${f.label}: ${cell?.text || "empty"}` : undefined}
										onClick={() => editable && !isEditing && setEditing({ row: r.row.path, col: f.id })}
										onKeyDown={(e) => {
											if (editable && !isEditing && (e.key === "Enter" || e.key === "F2")) {
												e.preventDefault();
												setEditing({ row: r.row.path, col: f.id });
											}
										}}
									>
										{isEditing && target ? (
											<CellEditor target={target} row={r.row} data={data} label={f.label} onWrite={(k, v) => write(r.row.path, changeOf(k, v))} onClose={() => setEditing(null)} />
										) : cell?.text || cell?.value === true || cell?.value === false ? (
											<CellView col={f} cell={cell} row={r.row} ctx={data.ctx} onToggle={toggle} />
										) : (
											<span className="ts-faint">{board.cardLabels || editable ? "—" : ""}</span>
										)}
									</dd>
								</div>
							);
						})}
					</dl>
				)}
			</article>
		);
	};

	const bucketColumnEl = (b: Bucket, lane: { key: string; rows: ResultRow[] }) => {
		const rows = rowsIn(lane.rows, b.key);
		const id = `${lane.key}\u0000${b.key}`;
		const limit = board.limits[b.key];
		const over = !!limit && rows.length > limit;
		const collapsed = board.collapsedBuckets.includes(b.key);
		const target = drag?.target && drag.target.key === b.key && drag.target.lane === lane.key ? drag.target : null;
		const colour = bucketColour(b.key);
		const title = <Pill text={bucketTitle(b)} color={colour} />;
		const count = (
			<span className={`ts-bucket-count${over ? " is-over" : ""}`} title={limit ? `Limit: ${limit}` : undefined}>
				{rows.length}
				{limit ? ` / ${limit}` : ""}
			</span>
		);
		if (collapsed)
			return (
				<section key={b.key} className={`ts-bucket is-collapsed${target ? (target.denied ? " is-denied" : " is-target") : ""}`} data-bucket={b.key} data-lane={lane.key} aria-label={bucketTitle(b)}>
					<button type="button" className="ts-bucket-expand" title="Expand" onClick={() => onBoard((x) => ({ ...x, collapsedBuckets: x.collapsedBuckets.filter((k) => k !== b.key) }))}>
						{title}
						{count}
					</button>
				</section>
			);
		const page = more.has(id) ? rows : rows.slice(0, BUCKET_PAGE);
		return (
			<section key={b.key} className={`ts-bucket${target ? (target.denied ? " is-denied" : " is-target") : ""}`} style={{ width } as CSSProperties} data-bucket={b.key} data-lane={lane.key} aria-label={bucketTitle(b)}>
				<header className="ts-bucket-head">
					{title}
					{count}
					<button
						type="button"
						className="ts-icon-btn ts-bucket-menu"
						aria-label={`${bucketTitle(b)} bucket menu`}
						onClick={(e) => {
							const r = e.currentTarget.getBoundingClientRect();
							bucketMenu({ x: r.left, y: r.bottom + 2 }, b, lane.key);
						}}
					>
						<Icon name="ellipsis" size={14} />
					</button>
				</header>
				{target?.denied && <p className="ts-bucket-denied">{target.denied}</p>}
				<div className="ts-bucket-cards">
					{page.map((r) => (
						<div key={r.row.path} className="ts-card-slot">
							{target && !target.denied && target.before === r.row.path && <div className="ts-card-drop" />}
							{card(r, b.key, lane.key)}
						</div>
					))}
					{target && !target.denied && target.before === null && <div className="ts-card-drop" />}
					{rows.length > page.length && (
						<button type="button" className="ts-link-btn ts-bucket-more" onClick={() => setMore((m) => new Set(m).add(id))}>
							Show {rows.length - page.length} more
						</button>
					)}
				</div>
			</section>
		);
	};

	return (
		<div className={`ts-board${drag ? " is-dragging" : ""}`}>
			{!bucketWrites && (
				<p className="ts-view-note">
					<Icon name="lock" size={14} /> {col.label} can't be changed from the board, so cards stay in their buckets.
				</p>
			)}
			{sorted && <p className="ts-view-note ts-faint">Cards follow the view's sorting. Clear it to order them by hand.</p>}
			{lanes.map((lane) => {
				const laneOpen = !collapsedLanes.has(lane.key);
				return (
					<div key={lane.key} className="ts-board-lane" role="group" aria-label={lane.group || lane.key ? `${swimCol?.label ?? ""}: ${lane.label || "(none)"}` : "Board"}>
						{(lane.group || lane.key) && (
							<button
								type="button"
								className="ts-lane-head ts-group-toggle"
								aria-expanded={laneOpen}
								onClick={() =>
									setCollapsedLanes((c) => {
										const n = new Set(c);
										if (!n.delete(lane.key)) n.add(lane.key);
										return n;
									})
								}
							>
								<Icon name={laneOpen ? "chevron-down" : "chevron-right"} size={13} />
								{swimCol && lane.group && <span className="ts-faint">{swimCol.label}: </span>}
								<span>{lane.label || "(none)"}</span>
								<span className="ts-group-count">{lane.rows.length}</span>
							</button>
						)}
						{laneOpen && <div className="ts-board-buckets">{shown.map((b) => bucketColumnEl(b, lane))}</div>}
					</div>
				);
			})}
			{drag && (
				<div className="ts-card-ghost" style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }} aria-hidden>
					{drag.name}
				</div>
			)}
			{popup.menu}
			{limitFor && (
				<LimitDialog
					name={bucketTitle(limitFor)}
					value={board.limits[limitFor.key]}
					onClose={() => setLimitFor(null)}
					onSave={(n) =>
						onBoard((x) => {
							const limits = { ...x.limits };
							if (n) limits[limitFor.key] = n;
							else delete limits[limitFor.key];
							return { ...x, limits };
						})
					}
				/>
			)}
		</div>
	);
}

/** The most cards a bucket should hold (none: no limit). */
function LimitDialog({ name, value, onSave, onClose }: { name: string; value: number | undefined; onSave: (n: number | null) => void; onClose: () => void }) {
	const [text, setText] = useState(value ? String(value) : "");
	const n = Math.round(Number(text));
	const ok = text.trim() === "" || (Number.isFinite(n) && n > 0);
	const save = () => {
		if (!ok) return;
		onSave(text.trim() ? n : null);
		onClose();
	};
	return (
		<Modal title={`Limit for ${name}`} onClose={onClose}>
			<p className="ts-muted">The bucket's count turns red when it holds more cards than this. Leave it empty for no limit.</p>
			<input
				className="ts-input is-number"
				type="number"
				min={1}
				aria-label="Most cards"
				value={text}
				autoFocus
				onChange={(e) => setText(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter") save();
				}}
			/>
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button type="button" className="ts-btn is-primary" disabled={!ok} onClick={save}>
					Save
				</button>
			</footer>
		</Modal>
	);
}
