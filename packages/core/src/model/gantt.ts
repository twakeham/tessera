/**
 * Gantt views (DESIGN §8.10, Gantt): one row per note, a bar from its start to its end date on a time axis, milestones
 * (a start and no end) as diamonds, progress, baselines and dependencies. Days are whole days since 1970-01-01 (UTC),
 * read as the calendar reads them; the dates are the calendar's (`calendar.dates`).
 */
import { autoDates, calendarOf, datesFor, partsOfDay, readDay, weekdayOf } from "./calendarView";
import type { DateAdapter } from "./dates";
import { isListValued, typeExplicitlyTargeted, type EntityTypeDef, type FieldDef, type GroupDef } from "./types";
import { emptyGantt, type CalendarDates, type GanttDef, type GanttZoom, type ResultRow, type ViewDef } from "./views";

/** Lucide icon for Gantt views. */
export const GANTT_ICON = "gantt-chart";

export const ZOOM_LABELS: Record<GanttZoom, string> = { day: "Day", week: "Week", month: "Month", quarter: "Quarter", year: "Year" };
/** Pixels per day at each zoom. */
export const PX_PER_DAY: Record<GanttZoom, number> = { day: 32, week: 12, month: 3.6, quarter: 1.25, year: 0.36 };
/** The narrowest the timeline gets beside the frozen table columns. */
export const MIN_TIMELINE = 240;

export const ganttOf = (def: ViewDef): GanttDef => def.gantt ?? emptyGantt();
export const zoomOf = (def: ViewDef): GanttZoom => ganttOf(def).zoom ?? "month";

// ---------------------------------------------------------------- which fields

const words = (f: FieldDef) => `${f.key} ${f.label}`.toLowerCase().split(/[^a-z]+/).filter(Boolean);
const BASELINE_WORDS = ["baseline", "planned", "original"];

/**
 * A type's planned dates automatically: date fields named like baseline, planned or original, other than the ones
 * the chart places it by (`used`); none otherwise. A planned end alone (e.g. "Baseline end") runs from the start
 * field to it.
 */
export function autoBaseline(t: EntityTypeDef, used: CalendarDates | null = autoDates(t)): CalendarDates | null {
	const taken = new Set([used?.start, used?.end].filter(Boolean));
	const dates = t.fields.filter((f) => f.kind === "date" && !taken.has(f.key) && words(f).some((w) => BASELINE_WORDS.includes(w)));
	if (!dates.length) return null;
	const end = dates.find((f) => f !== dates[0] && isEndField(f));
	if (end) return { start: dates[0].key, end: end.key };
	const start = used?.start;
	return isEndField(dates[0]) && start ? { start, end: dates[0].key } : { start: dates[0].key };
}

const isEndField = (f: FieldDef) => words(f).some((w) => ["end", "finish", "due"].includes(w));

/**
 * A baseline from one chosen field: a planned end (named like end, finish or due) runs from the chart's start
 * field to it; any other field is a planned date.
 */
export function baselineFromField(t: EntityTypeDef, key: string, used: CalendarDates | null): CalendarDates {
	const f = t.fields.find((x) => x.key === key);
	return f && isEndField(f) && used?.start && used.start !== key ? { start: used.start, end: key } : { start: key };
}

/** A type's baseline on this Gantt: the saved choice (null: none), else the automatic one. Unusable fields are dropped. */
export function baselineFor(g: GanttDef, t: EntityTypeDef, used: CalendarDates | null = autoDates(t)): CalendarDates | null {
	const saved = g.baseline[t.key];
	if (saved === null) return null;
	const ok = (k: string | undefined) => !!k && t.fields.some((f) => f.key === k && f.kind === "date");
	if (!saved || !ok(saved.start)) return autoBaseline(t, used);
	return ok(saved.end) && saved.end !== saved.start ? { start: saved.start, end: saved.end } : { start: saved.start };
}

const DEPEND_PHRASES = ["blocked by", "depends on", "dependson", "depends", "after", "waiting on", "waits on", "predecessor", "predecessors", "prerequisite", "prerequisites", "requires"];

/** The relation fields a type could depend through (relations to notes of its own type, or to any). */
export const dependFields = (t: EntityTypeDef): FieldDef[] => t.fields.filter((f) => f.kind === "relation" && (!f.targets?.length || f.targets.includes("*") || f.targets.includes(t.key) || f.targets.includes(`@${t.group}`)));

/** A type's dependency field automatically: a relation to its own type named like blocked by, depends on, after… */
export function autoDepends(t: EntityTypeDef): string | null {
	const phrase = (f: FieldDef) => {
		const w = words(f).join(" ");
		return DEPEND_PHRASES.some((p) => w === p || w.includes(p));
	};
	return dependFields(t).find(phrase)?.key ?? null;
}

/** A type's dependency field on this Gantt: the saved choice (null: none), else the automatic one. */
export function dependsFor(g: GanttDef, t: EntityTypeDef): string | null {
	const saved = g.depends[t.key];
	if (saved === null) return null;
	if (saved && t.fields.some((f) => f.key === saved && f.kind === "relation")) return saved;
	return autoDepends(t);
}

// ---------------------------------------------------------------- bars

export interface GanttBar {
	path: string;
	r: ResultRow;
	start: number;
	/** the last day (the start for a milestone) */
	end: number;
	/** no end date: drawn as a diamond */
	milestone: boolean;
	/** its start and end fields (null when the type isn't on the chart) */
	dates: CalendarDates;
	hasEnd: boolean;
	/** 0–1, from the progress column (null: none) */
	progress: number | null;
	/** the note's status counts as done (its type's last status, or one named done / complete…) */
	done: boolean;
	baseline: { start: number; end: number } | null;
	/** the notes it depends on (paths), from its type's dependency field */
	deps: string[];
}

export interface GanttData {
	bars: Map<string, GanttBar>;
	/** notes whose type is on the chart but have no start date */
	undated: number;
	/** notes whose type isn't on the chart */
	off: number;
}

const DONE_WORDS = ["done", "complete", "completed", "closed", "finished", "resolved", "achieved", "released", "won"];

/** Whether a status counts as done: named like done, complete or closed. */
export const isDoneStatus = (status: string | null): boolean => !!status && DONE_WORDS.includes(status.toLowerCase().replace(/[^a-z]/g, ""));

/** A progress value as 0–1: numbers above 1 are percentages; null when it isn't a number. */
export function progressShare(v: unknown): number | null {
	if (typeof v !== "number" || !Number.isFinite(v)) return null;
	const share = v > 1 ? v / 100 : v;
	return Math.max(0, Math.min(1, share));
}

/**
 * The view's rows as bars. `progress` reads a row's progress column value; `depsOf` resolves a row's dependency
 * field (its raw value) to note paths. An end before the start is ignored (a milestone).
 */
export function ganttBars(
	rows: ResultRow[],
	def: ViewDef,
	env: { dates: DateAdapter; groups: GroupDef[]; progress?: (r: ResultRow) => unknown; depsOf?: (r: ResultRow, field: FieldDef) => string[] },
): GanttData {
	const cal = calendarOf(def);
	const g = ganttOf(def);
	const cache = new Map<string, { dates: CalendarDates | null; baseline: CalendarDates | null; depends: FieldDef | null }>();
	const fieldsOf = (t: EntityTypeDef) => {
		let c = cache.get(t.key);
		if (!c) {
			const dep = dependsFor(g, t);
			const dates = datesFor(cal, t);
			cache.set(t.key, (c = { dates, baseline: baselineFor(g, t, dates), depends: dep ? (t.fields.find((f) => f.key === dep) ?? null) : null }));
		}
		return c;
	};
	const bars = new Map<string, GanttBar>();
	let undated = 0;
	let off = 0;
	for (const r of rows) {
		const f = fieldsOf(r.row.type);
		if (!f.dates) {
			off++;
			continue;
		}
		const fm = r.row.frontmatter;
		const start = readDay(env.dates, fm[f.dates.start]);
		if (start === null) {
			undated++;
			continue;
		}
		const endDay = f.dates.end ? readDay(env.dates, fm[f.dates.end]) : null;
		const hasEnd = endDay !== null && endDay >= start;
		let baseline: GanttBar["baseline"] = null;
		if (f.baseline) {
			const b0 = readDay(env.dates, fm[f.baseline.start]);
			const b1 = f.baseline.end ? readDay(env.dates, fm[f.baseline.end]) : null;
			if (b0 !== null) baseline = { start: b0, end: b1 !== null && b1 >= b0 ? b1 : b0 };
		}
		bars.set(r.row.path, {
			path: r.row.path,
			r,
			start,
			end: hasEnd ? endDay! : start,
			milestone: !hasEnd,
			dates: f.dates,
			hasEnd,
			progress: env.progress ? progressShare(env.progress(r)) : null,
			done: isDoneStatus(r.row.status),
			baseline,
			deps: f.depends && env.depsOf ? env.depsOf(r, f.depends) : [],
		});
	}
	return { bars, undated, off };
}

/** The span of some notes' bars (and baselines): earliest start to latest end; null when none has dates. */
export function spanOf(paths: Iterable<string>, bars: Map<string, GanttBar>): { start: number; end: number } | null {
	let start = Infinity;
	let end = -Infinity;
	for (const p of paths) {
		const b = bars.get(p);
		if (!b) continue;
		start = Math.min(start, b.start);
		end = Math.max(end, b.end);
	}
	return start === Infinity ? null : { start, end };
}

// ---------------------------------------------------------------- dependencies

export interface GanttLink {
	from: string;
	to: string;
	/** the dependent starts on or before the note it depends on ends */
	conflict: boolean;
}

/** Every dependency between two notes on the chart: from the note depended on to the dependent. */
export function ganttLinks(bars: Map<string, GanttBar>): GanttLink[] {
	const out: GanttLink[] = [];
	for (const b of bars.values())
		for (const p of b.deps) {
			const a = bars.get(p);
			if (a && a !== b) out.push({ from: a.path, to: b.path, conflict: b.start <= a.end });
		}
	return out;
}

/** Whether a dependency field holds one link or several (a single relation is replaced when a dependency is added). */
export const dependsIsList = (f: FieldDef): boolean => isListValued(f);

// ---------------------------------------------------------------- nesting

/**
 * Whether some of these types nest under others: a type's parent field names another of them (not "any entity").
 * A new Gantt of such types nests notes under their parent.
 */
export function nestsAmong(types: EntityTypeDef[]): boolean {
	return types.some((t) =>
		(t.parentFields ?? []).some((k) => {
			const f = t.fields.find((x) => x.key === k);
			return f?.kind === "relation" && types.some((o) => o !== t && typeExplicitlyTargeted(o, f.targets));
		}),
	);
}

export interface NestedRow {
	r: ResultRow;
	/** levels under the top (0: no parent among the rows) */
	depth: number;
	/** it has children among the rows */
	parent: boolean;
	/** paths of everything nested under it */
	descendants: string[];
}

/**
 * Rows nested under their parents (`parentOf`, a path) when the parent is among them, in the given order: each
 * parent followed by its children. A loop leaves the rest of it at the top.
 */
export function nestRows(rows: ResultRow[], parentOf: (r: ResultRow) => string | null): NestedRow[] {
	const byPath = new Map(rows.map((r) => [r.row.path, r]));
	const kids = new Map<string, ResultRow[]>();
	const tops: ResultRow[] = [];
	for (const r of rows) {
		const p = parentOf(r);
		if (p && p !== r.row.path && byPath.has(p)) {
			const list = kids.get(p) ?? [];
			list.push(r);
			kids.set(p, list);
		} else tops.push(r);
	}
	const out: NestedRow[] = [];
	const seen = new Set<string>();
	const walk = (r: ResultRow, depth: number): string[] => {
		seen.add(r.row.path);
		const at = out.length;
		const children = (kids.get(r.row.path) ?? []).filter((c) => !seen.has(c.row.path));
		out.push({ r, depth, parent: children.length > 0, descendants: [] });
		const desc: string[] = [];
		for (const c of children) desc.push(c.row.path, ...walk(c, depth + 1));
		out[at].descendants = desc;
		return desc;
	};
	for (const r of tops) walk(r, 0);
	// Rows in a loop (each one's parent is another of them) have no top: start them at the top level.
	for (const r of rows) if (!seen.has(r.row.path)) walk(r, 0);
	return out;
}

// ---------------------------------------------------------------- the time axis

const DAY_MS = 86_400_000;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const dayOf = (year: number, month: number, date = 1): number => Math.floor(Date.UTC(year, month - 1, date) / DAY_MS);
/** The first day of the month `months` after (or before) the month holding `day`. */
const addMonths = (day: number, months: number): number => {
	const p = partsOfDay(day);
	const total = p.year * 12 + (p.month - 1) + months;
	return dayOf(Math.floor(total / 12), (((total % 12) + 12) % 12) + 1);
};

/** The financial year holding a day: its first day, and the year it's named by (the year it ends in). */
export function fiscalYear(day: number, fyStart = 1): { start: number; year: number } {
	const p = partsOfDay(day);
	const startYear = p.month >= fyStart ? p.year : p.year - 1;
	return { start: dayOf(startYear, fyStart), year: fyStart === 1 ? startYear : startYear + 1 };
}

/** A financial year's name: the plain year when the year starts in January, else "FY27". */
export const fyLabel = (year: number, fyStart = 1): string => (fyStart === 1 ? String(year) : `FY${String(year % 100).padStart(2, "0")}`);

/** The first day of the zoom's unit holding `day` (weeks start on `weekStart`, 0 Sunday; quarters and years follow the financial year). */
export function unitStart(day: number, zoom: GanttZoom, fyStart = 1, weekStart = 1): number {
	switch (zoom) {
		case "day":
			return day;
		case "week":
			return day - ((weekdayOf(day) - weekStart + 7) % 7);
		case "month":
			return addMonths(day, 0);
		case "quarter": {
			const fy = fiscalYear(day, fyStart).start;
			const months = (partsOfDay(day).year - partsOfDay(fy).year) * 12 + partsOfDay(day).month - fyStart;
			return addMonths(fy, Math.floor(months / 3) * 3);
		}
		case "year":
			return fiscalYear(day, fyStart).start;
	}
}

/** The first day of the next unit after the one starting on `start`. */
export function nextUnit(start: number, zoom: GanttZoom): number {
	switch (zoom) {
		case "day":
			return start + 1;
		case "week":
			return start + 7;
		case "month":
			return addMonths(start, 1);
		case "quarter":
			return addMonths(start, 3);
		case "year":
			return addMonths(start, 12);
	}
}

/** A header cell: from `day` for `days` days. */
export interface Tick {
	day: number;
	days: number;
	label: string;
}

/** The bottom header's unit and the top header's (coarser) unit at each zoom. */
const LEVELS: Record<GanttZoom, { bottom: GanttZoom; top: GanttZoom | "decade" }> = {
	day: { bottom: "day", top: "month" },
	week: { bottom: "week", top: "month" },
	month: { bottom: "month", top: "year" },
	quarter: { bottom: "quarter", top: "year" },
	year: { bottom: "year", top: "decade" },
};

function tickLabel(day: number, unit: GanttZoom | "decade", zoom: GanttZoom, fyStart: number): string {
	const p = partsOfDay(day);
	switch (unit) {
		case "day":
			return String(p.date);
		case "week":
			return `${p.date} ${SHORT_MONTHS[p.month - 1]}`;
		case "month":
			// Months under a year (Month zoom) are short; above days or weeks they're named in full with the year.
			return zoom === "month" ? SHORT_MONTHS[p.month - 1] : `${MONTHS[p.month - 1]} ${p.year}`;
		case "quarter": {
			const fy = fiscalYear(day, fyStart);
			const months = (p.year - partsOfDay(fy.start).year) * 12 + p.month - fyStart;
			return `Q${Math.floor(months / 3) + 1}`;
		}
		case "year":
			// Calendar years over months; financial years over quarters and at Year zoom.
			return zoom === "month" ? String(p.year) : fyLabel(fiscalYear(day, fyStart).year, fyStart);
		case "decade":
			return `${Math.floor(fiscalYear(day, fyStart).year / 10) * 10}s`;
	}
}

/** The header cells from `from` to `to` (inclusive): the zoom's units at the bottom, coarser ones above. */
export function axisTicks(from: number, to: number, zoom: GanttZoom, fyStart = 1, weekStart = 1): { top: Tick[]; bottom: Tick[] } {
	const level = LEVELS[zoom];
	const cells = (unit: GanttZoom | "decade"): Tick[] => {
		const out: Tick[] = [];
		const startOf = (d: number) => (unit === "decade" ? decadeStart(d, fyStart) : unit === "year" && zoom === "month" ? dayOf(partsOfDay(d).year, 1) : unitStart(d, unit, fyStart, weekStart));
		const next = (d: number) => (unit === "decade" ? addMonths(d, 120) : unit === "year" && zoom === "month" ? dayOf(partsOfDay(d).year + 1, 1) : nextUnit(d, unit));
		for (let d = startOf(from); d <= to; d = next(d)) {
			const a = Math.max(d, from);
			const b = Math.min(next(d) - 1, to);
			out.push({ day: a, days: b - a + 1, label: tickLabel(d, unit, zoom, fyStart) });
		}
		return out;
	};
	return { top: cells(level.top), bottom: cells(level.bottom) };
}

const decadeStart = (day: number, fyStart: number): number => {
	const fy = fiscalYear(day, fyStart);
	const first = Math.floor(fy.year / 10) * 10;
	// The financial year named `first` starts in `first - 1` (or in `first` when the year starts in January).
	return dayOf(fyStart === 1 ? first : first - 1, fyStart);
};

/** Padding around the bars, in units, at each zoom. */
const PAD: Record<GanttZoom, number> = { day: 7, week: 4, month: 2, quarter: 1, year: 1 };

/**
 * The days the axis covers: whole units around every bar, baseline and today, padded, and at least `minDays` long
 * (to fill the timeline's width).
 */
export function axisRange(bars: Iterable<GanttBar>, today: number, zoom: GanttZoom, fyStart = 1, minDays = 0, weekStart = 1): { from: number; to: number } {
	let lo = today;
	let hi = today;
	for (const b of bars) {
		lo = Math.min(lo, b.start, b.baseline?.start ?? Infinity);
		hi = Math.max(hi, b.end, b.baseline?.end ?? -Infinity);
	}
	let from = unitStart(lo, zoom, fyStart, weekStart);
	let to = nextUnit(unitStart(hi, zoom, fyStart, weekStart), zoom) - 1;
	for (let i = 0; i < PAD[zoom]; i++) {
		from = unitStart(from - 1, zoom, fyStart, weekStart);
		to = nextUnit(to + 1, zoom) - 1;
	}
	while (to - from + 1 < minDays) to = nextUnit(to + 1, zoom) - 1;
	return { from, to };
}

/** The finest zoom at which `days` fit in `width` pixels. */
export function fitZoom(days: number, width: number): GanttZoom {
	for (const z of ["day", "week", "month", "quarter"] as GanttZoom[]) if (days * PX_PER_DAY[z] <= width) return z;
	return "year";
}

/** A drag's whole days: rounded to days at Day and Week zoom, to weeks coarser. */
export function snapDays(days: number, zoom: GanttZoom): number {
	const snapped = zoom === "day" || zoom === "week" ? Math.round(days) : Math.round(days / 7) * 7;
	return snapped === 0 ? 0 : snapped;
}

/** The days a weekend shading covers between two days (Saturdays and Sundays). */
export function weekends(from: number, to: number): number[] {
	const out: number[] = [];
	for (let d = from; d <= to; d++) {
		const w = weekdayOf(d);
		if (w === 0 || w === 6) out.push(d);
	}
	return out;
}

/** A date range as text for tooltips: "3 Nov 2026 – 12 Jan 2027", or one day. */
export function rangeText(start: number, end: number): string {
	const t = (d: number) => {
		const p = partsOfDay(d);
		return `${p.date} ${SHORT_MONTHS[p.month - 1]} ${p.year}`;
	};
	return start === end ? t(start) : `${t(start)} – ${t(end)}`;
}
