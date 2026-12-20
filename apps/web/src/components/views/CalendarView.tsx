/**
 * The calendar layout: Month, Week (split into swimlanes by the view's first grouping level) and Agenda, with a tray
 * of records that have no date. Entries are dragged to move them and by their ends to change their span; a day's
 * empty space adds a record on that day; clicking an entry opens it in a dialog.
 */
import {
	agendaDays,
	calendarEntries,
	calendarOf,
	cardModeOf,
	dateWrites,
	datesFor,
	entriesOn,
	isoOfDay,
	layoutOf,
	longDate,
	MONTH_LANES,
	monthWeeks,
	movedBy,
	partsOfDay,
	periodTitle,
	resizedTo,
	shiftPeriod,
	shortDate,
	shownFieldIds,
	WEEKDAY_SHORT,
	weekDays,
	weekdayOf,
	weekOverflow,
	weekSegments,
	weekStartOf,
	writeDay,
	type CalEntry,
	type Segment,
} from "@tessera/core/calendarView";
import { choiceColor, statusPaint } from "@tessera/core/colors";
import { rowHighlightColor } from "@tessera/core/highlights";
import type { EntityTypeDef } from "@tessera/core/types";
import { sourceTypes, type CalendarDef, type CalendarLayout, type ResolvedColumn, type ResultRow, type ViewDef, type ViewResult } from "@tessera/core/views";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useRecordActions, type AppData, type NewValues } from "../../lib/records";
import { Icon } from "../Icon";
import { usePopupMenu } from "../PopupMenu";
import { RecordDialog } from "../record/RecordDialog";
import { CellView } from "../table/CellView";

const LAYOUTS: { value: CalendarLayout; label: string }[] = [
	{ value: "month", label: "Month" },
	{ value: "week", label: "Week" },
	{ value: "agenda", label: "Agenda" },
];
const PERIOD: Record<CalendarLayout, string> = { month: "month", week: "week", agenda: "30 days" };

type DragKind = "move" | "start" | "end" | "place";
interface Drag {
	kind: DragKind;
	id: string;
	row: ResultRow;
	/** the entry being moved or resized (none when placing an undated record) */
	entry: CalEntry | null;
	/** the day the pointer took hold of */
	grab: number | null;
	/** where it would go (null: not over a day) */
	preview: { start: number; end: number } | null;
}

/** The day under a point: the day cells sit under the entries, so look through them. */
function dayAt(x: number, y: number): number | null {
	for (const el of document.elementsFromPoint(x, y)) {
		const cell = (el as HTMLElement).closest?.<HTMLElement>("[data-day]");
		if (cell) return Number(cell.dataset.day);
	}
	return null;
}

export function CalendarView({
	def,
	result,
	outside = [],
	data,
	onCalendar,
	onTouched,
	onCreate,
}: {
	/** the view with the calendar's defaults filled in */
	def: ViewDef;
	result: ViewResult;
	/** records made or changed here that the filter now leaves out (shown until the page is left) */
	outside?: ResultRow[];
	data: AppData;
	/** change the calendar's settings */
	onCalendar: (fn: (c: CalendarDef) => CalendarDef) => void;
	onTouched: (id: string) => void;
	/** add a record of a type, starting with these values */
	onCreate: (type: EntityTypeDef, initial: NewValues) => void;
}) {
	const cal = calendarOf(def);
	const layout = layoutOf(def);
	const weekStart = weekStartOf(def);
	const today = data.ctx.today;
	const [anchor, setAnchor] = useState(today);
	const [trayOpen, setTrayOpen] = useState(false);
	const [opened, setOpened] = useState<string | null>(null);
	const closeOpened = useCallback(() => setOpened(null), []);
	const popup = usePopupMenu();
	const actions = useRecordActions(data.app.id);
	const sources = useMemo(() => sourceTypes(def, data.ctx.types), [def, data]);
	const dated = sources.filter((t) => datesFor(cal, t));
	const rows = useMemo(() => [...result.rows, ...outside], [result, outside]);
	const outsideIds = useMemo(() => new Set(outside.map((r) => r.row.path)), [outside]);
	const found = useMemo(() => calendarEntries(rows, def, data.ctx.dates, data.ctx.groups), [rows, def, data]);
	const fields = useMemo(() => shownFieldIds(def, layout).map((id) => result.known.get(id)).filter((c): c is ResolvedColumn => !!c), [def, layout, result]);
	const extended = cardModeOf(def, layout) === "extended";

	const colourOf = (r: ResultRow): string | null => {
		const by = cal.colorBy;
		if (by === "none") return null;
		if (!by) return r.row.status ? statusPaint(r.row.status, [r.row.type], data.ctx.groups) : null;
		const v = r.cells[by]?.value;
		const value = Array.isArray(v) ? v[0] : v;
		return value === null || value === undefined || value === "" ? null : choiceColor(result.known.get(by)?.field, String(value));
	};

	// Dragging: an entry moves (or its end changes) as the pointer goes over the days, and is written when let go.
	const [drag, setDrag] = useState<Drag | null>(null);
	const pending = useRef<{ drag: Drag; x: number; y: number; pointer: number } | null>(null);
	const justDragged = useRef(false);
	const previewAt = (d: Drag, day: number | null): Drag["preview"] => {
		if (day === null) return null;
		if (d.kind === "place") return { start: day, end: day };
		if (d.kind === "move") return d.grab === null ? null : movedBy(d.entry!, day - d.grab);
		return resizedTo(d.entry!, d.kind, day);
	};
	const commit = (d: Drag) => {
		const p = d.preview;
		if (!p) return;
		let writes: Record<string, string>;
		if (d.kind === "place") {
			const ds = datesFor(cal, d.row.row.type);
			if (!ds) return;
			writes = { [ds.start]: writeDay(data.ctx.dates, p.start) };
		} else writes = dateWrites(d.entry!, p, data.ctx.dates);
		if (!Object.keys(writes).length) return;
		onTouched(d.id);
		actions.update(d.id, { fields: writes });
	};
	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			const p = pending.current;
			if (!p || e.pointerId !== p.pointer) return;
			if (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return;
			const base = drag ?? p.drag;
			setDrag({ ...base, preview: previewAt(base, dayAt(e.clientX, e.clientY)) });
		};
		const onUp = (e: PointerEvent) => {
			const p = pending.current;
			if (!p || e.pointerId !== p.pointer) return;
			pending.current = null;
			if (drag) {
				// The click that ends a drag doesn't open the record.
				justDragged.current = true;
				window.setTimeout(() => (justDragged.current = false), 0);
				commit(drag);
			}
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
	const startDrag = (e: ReactPointerEvent, kind: DragKind, row: ResultRow, entry: CalEntry | null) => {
		if (e.button !== 0) return;
		e.stopPropagation();
		const grab = kind === "move" ? dayAt(e.clientX, e.clientY) : null;
		pending.current = { drag: { kind, id: row.row.path, row, entry, grab, preview: null }, x: e.clientX, y: e.clientY, pointer: e.pointerId };
	};

	// The entries as shown: the one being dragged where it would go.
	const entries = useMemo(() => {
		const p = drag?.preview;
		if (!drag || !p) return found.entries;
		if (drag.kind === "place") {
			const ds = datesFor(cal, drag.row.row.type);
			return ds ? [...found.entries, { r: drag.row, start: p.start, end: p.end, dates: ds, hasEnd: false }] : found.entries;
		}
		return found.entries.map((e) => (e.r.row.path === drag.id ? { ...e, start: p.start, end: p.end } : e));
	}, [found, drag, cal]);

	const open = (id: string) => {
		if (!justDragged.current) setOpened(id);
	};
	const createOn = (day: number, at: { x: number; y: number }) => {
		const make = (t: EntityTypeDef) => {
			const ds = datesFor(cal, t);
			if (ds) onCreate(t, { fields: { [ds.start]: writeDay(data.ctx.dates, day) } });
		};
		if (dated.length === 1) make(dated[0]);
		else if (dated.length > 1) popup.open(at, dated.map((t) => ({ label: `New ${(t.name || "record").toLowerCase()} on ${shortDate(day)}`, icon: t.icon, onSelect: () => make(t) })), "New record");
	};
	const moreOn = (day: number, at: { x: number; y: number }) =>
		popup.open(
			at,
			entriesOn(entries, day).map((e) => ({ label: e.r.row.name, icon: e.r.row.type.icon, onSelect: () => setOpened(e.r.row.path) })),
			longDate(day),
		);

	const spanText = (e: CalEntry) => (e.end > e.start ? `${shortDate(e.start)} – ${shortDate(e.end)}` : shortDate(e.start));
	/** An entry's subtitle and fields, for extended cards. */
	const details = (r: ResultRow) => (
		<>
			{cal.cardSubtitle && r.row.subtitle && <span className="ts-cal-sub">{r.row.subtitle}</span>}
			{fields.map((f) => {
				const cell = r.cells[f.id];
				if (!cell?.text && cell?.value !== true && cell?.value !== false) return null;
				return (
					<span key={f.id} className="ts-cal-field">
						{cal.cardLabels && <span className="ts-faint">{f.label}: </span>}
						<CellView col={f} cell={cell} row={r.row} ctx={data.ctx} />
					</span>
				);
			})}
		</>
	);
	const entryProps = (r: ResultRow, label: string) => ({
		role: "button",
		tabIndex: 0,
		"aria-label": label,
		onClick: () => open(r.row.path),
		onKeyDown: (e: ReactKeyboardEvent) => {
			if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
				e.preventDefault();
				setOpened(r.row.path);
			}
		},
	});
	// An entry's edge: a row highlight's colour (conditional formatting), else the Colour by.
	const tone = (r: ResultRow) => {
		const c = rowHighlightColor(def, r) ?? colourOf(r);
		return c ? ` ts-c-${c}` : "";
	};

	const bar = (s: Segment, row: number) => {
		const r = s.e.r;
		const resizable = !!s.e.dates.end;
		return (
			<div
				key={`${r.row.path}:${s.col}`}
				{...entryProps(r, `${r.row.name}, ${spanText(s.e)}`)}
				className={`ts-cal-entry${tone(r)}${s.before ? " is-cut-start" : ""}${s.after ? " is-cut-end" : ""}${drag?.id === r.row.path ? " is-dragging" : ""}${outsideIds.has(r.row.path) ? " is-outside" : ""}`}
				style={{ gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: row }}
				data-entry={r.row.path}
				title={`${r.row.name} · ${spanText(s.e)}`}
				onPointerDown={(e) => startDrag(e, "move", r, s.e)}
			>
				{resizable && !s.before && <span className="ts-cal-edge is-start" aria-hidden onPointerDown={(e) => startDrag(e, "start", r, s.e)} />}
				<span className="ts-cal-name">{r.row.name}</span>
				{extended && details(r)}
				{resizable && !s.after && <span className="ts-cal-edge is-end" aria-hidden onPointerDown={(e) => startDrag(e, "end", r, s.e)} />}
			</div>
		);
	};

	/** A row of days with its entries as bars in lanes (`limit`: at most that many a day, then "+n more"). */
	const weekRow = (key: string, days: number[], list: CalEntry[], opts: { limit?: number; dayLabel?: (day: number) => ReactNode; month?: number }) => {
		const segs = weekSegments(list, days[0], days.length);
		const fit = opts.limit ? weekOverflow(segs, opts.limit, days.length) : { lanes: segs.reduce((n, s) => Math.max(n, s.lane + 1), 0), more: days.map(() => 0) };
		const target = drag?.preview ?? null;
		return (
			<div key={key} className="ts-cal-week" style={{ gridTemplateRows: `${opts.dayLabel ? "auto" : "4px"} repeat(${fit.lanes}, auto) auto minmax(${opts.limit ? 8 : 28}px, 1fr)` }}>
				{days.map((day, i) => (
					<div
						key={day}
						className={`ts-cal-day${day === today ? " is-today" : ""}${opts.month !== undefined && partsOfDay(day).month !== opts.month ? " is-other" : ""}${weekdayOf(day) % 6 === 0 ? " is-weekend" : ""}${target && day >= target.start && day <= target.end ? " is-target" : ""}`}
						style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
						data-day={day}
						data-iso={isoOfDay(day)}
						onClick={(e) => createOn(day, { x: e.clientX, y: e.clientY })}
					/>
				))}
				{opts.dayLabel &&
					days.map((day, i) => (
						<span key={`n${day}`} className={`ts-cal-daynum${day === today ? " is-today" : ""}`} style={{ gridColumn: i + 1, gridRow: 1 }}>
							{opts.dayLabel!(day)}
						</span>
					))}
				{segs.filter((s) => s.lane < fit.lanes).map((s) => bar(s, s.lane + 2))}
				{fit.more.map((n, i) =>
					n > 0 ? (
						<button
							key={`m${i}`}
							type="button"
							className="ts-link-btn ts-cal-more"
							style={{ gridColumn: i + 1, gridRow: fit.lanes + 2 }}
							onClick={(e) => {
								e.stopPropagation();
								moreOn(days[i], { x: e.clientX, y: e.clientY });
							}}
						>
							+{n} more
						</button>
					) : null,
				)}
			</div>
		);
	};

	const weekdayNames = Array.from({ length: 7 }, (_, i) => WEEKDAY_SHORT[(weekStart + i) % 7]);
	let body: ReactNode;
	if (layout === "month") {
		const month = partsOfDay(anchor).month;
		body = (
			<div className="ts-cal-grid is-month" role="group" aria-label={periodTitle("month", anchor, weekStart)}>
				<div className="ts-cal-head">
					{weekdayNames.map((n) => (
						<span key={n}>{n}</span>
					))}
				</div>
				{monthWeeks(anchor, weekStart).map((w) =>
					weekRow(String(w[0]), w, entries, {
						limit: MONTH_LANES,
						month,
						dayLabel: (day) => {
							const p = partsOfDay(day);
							return p.date === 1 ? shortDate(day) : p.date;
						},
					}),
				)}
			</div>
		);
	} else if (layout === "week") {
		const days = weekDays(anchor, weekStart);
		const lanes: { key: string; label: string; paths: Set<string> | null }[] = result.groups
			? [...result.groups.map((g) => ({ key: `g:${g.key}`, label: g.label || "(none)", paths: new Set(g.rows.map((r) => r.row.path)) })), ...(outside.length ? [{ key: "outside", label: "Outside this view's filter", paths: outsideIds }] : [])]
			: [{ key: "", label: "", paths: null }];
		const lane = result.groups ? (def.calendar?.swimlanes && result.known.get(def.calendar.swimlanes.by)?.label) : null;
		body = (
			<div className="ts-cal-grid is-week" role="group" aria-label={periodTitle("week", anchor, weekStart)}>
				<div className="ts-cal-head">
					{days.map((day, i) => (
						<span key={day} className={day === today ? "is-today" : undefined}>
							{weekdayNames[i]} <strong>{partsOfDay(day).date}</strong>
						</span>
					))}
				</div>
				{lanes.map((l) => (
					<div key={l.key} className="ts-cal-lane" role={l.key ? "group" : undefined} aria-label={l.key ? `${lane ?? ""}: ${l.label}` : undefined}>
						{l.key && (
							<div className="ts-cal-lane-head">
								{lane && <span className="ts-faint">{lane}: </span>}
								{l.label}
							</div>
						)}
						{weekRow(l.key || "week", days, l.paths ? entries.filter((e) => l.paths!.has(e.r.row.path)) : entries, {})}
					</div>
				))}
			</div>
		);
	} else {
		const list = agendaDays(entries, anchor, today);
		body = (
			<div className="ts-cal-agenda" role="group" aria-label={periodTitle("agenda", anchor, weekStart)}>
				{list.length === 0 && <p className="ts-muted">Nothing in these 30 days.</p>}
				{list.map(({ day, entries: on }) => (
					<section key={day} className={`ts-cal-agenda-day${day === today ? " is-today" : ""}`} aria-label={longDate(day)}>
						<h3>
							{longDate(day)}
							{partsOfDay(day).year !== partsOfDay(today).year && ` ${partsOfDay(day).year}`}
							{day === today && <span className="ts-cal-today-tag">Today</span>}
						</h3>
						{on.length === 0 ? (
							<p className="ts-faint">Nothing on today.</p>
						) : (
							<ul>
								{on.map((e) => (
									<li key={e.r.row.path}>
										<div {...entryProps(e.r, e.r.row.name)} className={`ts-cal-entry is-agenda${tone(e.r)}${outsideIds.has(e.r.row.path) ? " is-outside" : ""}`}>
											<span className="ts-cal-name">{e.r.row.name}</span>
											{e.end > e.start && <span className="ts-faint ts-cal-span">{spanText(e)}</span>}
											{extended && <span className="ts-cal-details">{details(e.r)}</span>}
										</div>
									</li>
								))}
							</ul>
						)}
					</section>
				))}
			</div>
		);
	}

	const undated = found.undated;
	return (
		<div className={`ts-cal${drag ? " is-dragging" : ""}`}>
			<div className="ts-cal-toolbar">
				<button type="button" className="ts-btn is-small" onClick={() => setAnchor(today)}>
					Today
				</button>
				<button type="button" className="ts-icon-btn" aria-label={`Previous ${PERIOD[layout]}`} title={`Previous ${PERIOD[layout]}`} onClick={() => setAnchor((a) => shiftPeriod(layout, a, -1))}>
					<Icon name="chevron-left" />
				</button>
				<button type="button" className="ts-icon-btn" aria-label={`Next ${PERIOD[layout]}`} title={`Next ${PERIOD[layout]}`} onClick={() => setAnchor((a) => shiftPeriod(layout, a, 1))}>
					<Icon name="chevron-right" />
				</button>
				<h2 className="ts-cal-title" aria-live="polite">
					{periodTitle(layout, anchor, weekStart)}
				</h2>
				<div className="ts-segmented ts-cal-layouts" role="radiogroup" aria-label="Calendar layout">
					{LAYOUTS.map((l) => (
						<button
							key={l.value}
							type="button"
							role="radio"
							aria-checked={layout === l.value}
							className={layout === l.value ? "is-on" : undefined}
							onClick={() =>
								onCalendar((c) => {
									const { layout: _, ...rest } = c;
									return l.value === "month" ? rest : { ...rest, layout: l.value };
								})
							}
						>
							{l.label}
						</button>
					))}
				</div>
				<button type="button" className={`ts-btn is-small${trayOpen ? " is-active" : ""}`} aria-expanded={trayOpen} aria-controls="ts-cal-tray" onClick={() => setTrayOpen((o) => !o)}>
					<Icon name="calendar-x" size={14} />
					No date
					{undated.length > 0 && <span className="ts-btn-count">{undated.length}</span>}
				</button>
			</div>
			{dated.length === 0 ? (
				<p className="ts-view-note">
					<Icon name="info" size={14} /> None of this view's types has a date field to place records by.
				</p>
			) : (
				found.off > 0 && (
					<p className="ts-view-note ts-faint">
						{found.off === 1 ? "1 record isn't" : `${found.off} records aren't`} on the calendar: their type is left off it (View → Dates).
					</p>
				)
			)}
			<div className="ts-cal-body">
				<div className="ts-cal-main">{body}</div>
				{trayOpen && (
					<aside id="ts-cal-tray" className="ts-cal-tray" aria-label="No date">
						<h3>No date</h3>
						{undated.length === 0 ? (
							<p className="ts-faint">Every record here has a date.</p>
						) : (
							<>
								<p className="ts-faint">{layout === "agenda" ? "Switch to Month or Week to drag these onto a day." : "Drag one onto a day to date it."}</p>
								<ul>
									{undated.map((r) => (
										<li key={r.row.path}>
											<div {...entryProps(r, r.row.name)} className={`ts-cal-entry is-tray${tone(r)}${drag?.id === r.row.path ? " is-dragging" : ""}`} onPointerDown={(e) => layout !== "agenda" && startDrag(e, "place", r, null)}>
												<span className="ts-cal-name">{r.row.name}</span>
											</div>
										</li>
									))}
								</ul>
							</>
						)}
					</aside>
				)}
			</div>
			{popup.menu}
			{opened && <RecordDialog id={opened} data={data} onClose={closeOpened} />}
		</div>
	);
}
