import { describe, expect, it } from "vitest";
import { dayOfIso, isoOfDay } from "../src/model/calendarView";
import { isoDateAdapter } from "../src/model/dates";
import {
	autoBaseline,
	autoDepends,
	axisRange,
	axisTicks,
	baselineFor,
	baselineFromField,
	dependsFor,
	fiscalYear,
	fitZoom,
	fyLabel,
	ganttBars,
	ganttLinks,
	nestRows,
	nestsAmong,
	progressShare,
	snapDays,
	spanOf,
	unitStart,
} from "../src/model/gantt";
import type { EntityTypeDef, FieldDef } from "../src/model/types";
import { parseView, serializeView, type ResultRow, type ViewDef } from "../src/model/views";

const f = (key: string, label: string, kind: FieldDef["kind"], extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind, ...extra }) as FieldDef;
const TASK: EntityTypeDef = {
	key: "task",
	name: "Task",
	plural: "Tasks",
	group: "work",
	icon: "check",
	color: "blue",
	fields: [f("start", "Start", "date"), f("finish", "Finish", "date"), f("baseline", "Baseline", "date"), f("blocked_by", "Blocked by", "relation", { targets: ["task"], multiple: true }), f("parent", "Parent", "relation", { targets: ["task"] }), f("pct", "% done", "number")],
	parentFields: ["parent"],
} as unknown as EntityTypeDef;
const MILESTONE: EntityTypeDef = { ...TASK, key: "milestone", name: "Milestone", plural: "Milestones", fields: [f("due", "Due", "date"), f("owner", "Owner", "relation", { targets: ["person"] })], parentFields: [] } as unknown as EntityTypeDef;

const day = (iso: string) => dayOfIso(iso)!;
const row = (name: string, type: EntityTypeDef, fm: Record<string, unknown>, status: string | null = null): ResultRow =>
	({ row: { path: `${name}.md`, name, type, status, subtitle: null, tags: [], aliases: [], folder: "", mtime: 0, order: null, frontmatter: fm }, cells: { pct: { value: fm.pct ?? null, text: "", sort: null } } }) as unknown as ResultRow;

const view = (raw: Record<string, unknown>): ViewDef => {
	const { def, errors } = parseView(raw);
	expect(errors).toEqual([]);
	return def!;
};

describe("gantt definitions", () => {
	it("read and write the Gantt's settings, leaving out defaults", () => {
		const raw = { kind: "gantt", types: ["task"], gantt: { zoom: "quarter", nest: true, progress: "pct", baseline: { task: "baseline", milestone: "none" }, depends: { task: "blocked_by", milestone: "none" }, labels: false, arrows: false, weekends: false, stripes: "top" } };
		const def = view(raw);
		expect(def.kind).toBe("gantt");
		expect(def.gantt).toEqual({ zoom: "quarter", nest: true, progress: "pct", baseline: { task: { start: "baseline" }, milestone: null }, depends: { task: "blocked_by", milestone: null }, labels: false, arrows: false, weekends: false, stripes: "top" });
		expect(serializeView(def).gantt).toEqual(raw.gantt);
		expect(serializeView(view({ kind: "gantt", gantt: { zoom: "month", labels: true } })).gantt).toBeUndefined();
		expect(parseView({ kind: "gantt", gantt: { zoom: "decade" } }).errors).toEqual(['Unknown Gantt zoom "decade". Use day, week, month, quarter, year.']);
	});

	it("choose baseline and dependency fields automatically, or as saved", () => {
		expect(autoBaseline(TASK)).toEqual({ start: "baseline" });
		expect(autoBaseline(MILESTONE)).toBeNull();
		// A planned end alone runs from the start field to it; the chart's own fields aren't baselines.
		const project = { ...TASK, fields: [f("start", "Start", "date"), f("end", "Planned end", "date"), f("baseline_end", "Baseline end", "date")] } as EntityTypeDef;
		expect(autoBaseline(project, { start: "start", end: "end" })).toEqual({ start: "start", end: "baseline_end" });
		expect(baselineFromField(project, "baseline_end", { start: "start", end: "end" })).toEqual({ start: "start", end: "baseline_end" });
		expect(baselineFromField(TASK, "baseline", { start: "start", end: "finish" })).toEqual({ start: "baseline" });
		expect(autoDepends(TASK)).toBe("blocked_by");
		// Only relations to the same type count: a milestone's owner (a person) isn't one.
		expect(autoDepends(MILESTONE)).toBeNull();
		const g = { baseline: { task: null }, depends: { task: "parent" } };
		expect([baselineFor(g, TASK), dependsFor(g, TASK)]).toEqual([null, "parent"]);
		expect(dependsFor({ baseline: {}, depends: { task: "gone" } }, TASK)).toBe("blocked_by");
	});
});

describe("gantt bars", () => {
	const def = view({ kind: "gantt", types: ["task", "milestone"], calendar: { dates: { task: { start: "start", end: "finish" }, milestone: "due" } }, gantt: { progress: "pct" } });
	const ROWS = [
		row("Design", TASK, { start: "2026-11-02", finish: "2026-11-13", pct: 40, baseline: "2026-10-26" }),
		row("Build", TASK, { start: "2026-11-10", finish: "2026-12-04", blocked_by: ["[[Design]]"], pct: 0.25 }, "done"),
		row("Test", TASK, { start: "2026-12-07", blocked_by: ["[[Build]]", "[[Nowhere]]"] }),
		row("Later", TASK, { finish: "2027-01-01" }),
		row("Launch", MILESTONE, { due: "2026-12-15" }),
	];
	const depsOf = (r: ResultRow, field: FieldDef) => ((r.row.frontmatter[field.key] as string[] | undefined) ?? []).map((l) => `${l.slice(2, -2)}.md`);
	const data = ganttBars(ROWS, def, { dates: isoDateAdapter, groups: [], progress: (r) => r.cells.pct?.value, depsOf });

	it("place notes by their dates: bars, milestones, progress, baselines and dependencies", () => {
		const b = (n: string) => data.bars.get(`${n}.md`)!;
		expect([isoOfDay(b("Design").start), isoOfDay(b("Design").end), b("Design").milestone]).toEqual(["2026-11-02", "2026-11-13", false]);
		// No end date: a milestone, on its start.
		expect([b("Test").milestone, b("Test").end === b("Test").start, b("Launch").milestone]).toEqual([true, true, true]);
		expect([b("Design").progress, b("Build").progress, b("Test").progress]).toEqual([0.4, 0.25, null]);
		expect([b("Build").done, b("Design").done]).toEqual([true, false]);
		expect(b("Design").baseline).toEqual({ start: day("2026-10-26"), end: day("2026-10-26") });
		expect(b("Test").deps).toEqual(["Build.md", "Nowhere.md"]);
		expect([data.undated, data.off]).toEqual([1, 0]);
	});

	it("link dependencies, flagging a note that starts before the one it depends on ends", () => {
		expect(ganttLinks(data.bars)).toEqual([
			{ from: "Design.md", to: "Build.md", conflict: true },
			{ from: "Build.md", to: "Test.md", conflict: false },
		]);
	});

	it("span a group's notes from the earliest start to the latest end", () => {
		expect(spanOf(["Design.md", "Launch.md", "Later.md"], data.bars)).toEqual({ start: day("2026-11-02"), end: day("2026-12-15") });
		expect(spanOf(["Later.md"], data.bars)).toBeNull();
	});

	it("read progress as a share, numbers above 1 as percentages", () => {
		expect([progressShare(0.5), progressShare(50), progressShare(150), progressShare(-1), progressShare("50")]).toEqual([0.5, 0.5, 1, 0, null]);
	});
});

describe("gantt nesting", () => {
	it("nest new Gantts of types that are parents of each other", () => {
		const PROJECT = { ...TASK, key: "project", name: "Project", fields: [f("start", "Start", "date")], parentFields: [] } as unknown as EntityTypeDef;
		const MS = { ...MILESTONE, fields: [f("due", "Due", "date"), f("project", "Project", "relation", { targets: ["project"] })], parentFields: ["project"] } as unknown as EntityTypeDef;
		expect([nestsAmong([PROJECT, MS]), nestsAmong([MS]), nestsAmong([PROJECT, MILESTONE])]).toEqual([true, false, false]);
	});

	it("nest rows under parents among them, keeping their order, and survive loops", () => {
		const r = (n: string, parent?: string) => row(n, TASK, parent ? { parent } : {});
		const rows = [r("A"), r("B", "A"), r("C"), r("D", "B"), r("E", "Gone"), r("X", "Y"), r("Y", "X")];
		const parentOf = (x: ResultRow) => (x.row.frontmatter.parent ? `${x.row.frontmatter.parent}.md` : null);
		const out = nestRows(rows, parentOf);
		expect(out.map((n) => `${"  ".repeat(n.depth)}${n.r.row.name}${n.parent ? "+" : ""}`)).toEqual(["A+", "  B+", "    D", "C", "E", "X+", "  Y"]);
		expect(out[0].descendants).toEqual(["B.md", "D.md"]);
	});
});

describe("gantt time axis", () => {
	it("work out financial years and units (weeks from Monday, quarters from the financial year)", () => {
		expect(fiscalYear(day("2026-08-15"), 7)).toEqual({ start: day("2026-07-01"), year: 2027 });
		expect(fiscalYear(day("2026-03-01"), 7)).toEqual({ start: day("2025-07-01"), year: 2026 });
		expect([fyLabel(2027, 7), fyLabel(2026, 1)]).toEqual(["FY27", "2026"]);
		expect(isoOfDay(unitStart(day("2026-11-05"), "week"))).toBe("2026-11-02");
		// Weeks start on the Week starts on setting's day (0 Sunday).
		expect(isoOfDay(unitStart(day("2026-11-05"), "week", 1, 0))).toBe("2026-11-01");
		expect(axisTicks(day("2026-11-01"), day("2026-11-14"), "week", 1, 0).bottom.map((t) => t.label)).toEqual(["1 Nov", "8 Nov"]);
		expect(isoOfDay(unitStart(day("2027-02-10"), "quarter", 7))).toBe("2027-01-01");
		expect(isoOfDay(unitStart(day("2026-08-10"), "quarter", 1))).toBe("2026-07-01");
		expect(isoOfDay(unitStart(day("2026-05-10"), "year", 7))).toBe("2025-07-01");
	});

	it("label two header levels at each zoom", () => {
		const t = (from: string, to: string, zoom: Parameters<typeof axisTicks>[2], fy = 1) => {
			const a = axisTicks(day(from), day(to), zoom, fy);
			return { top: a.top.map((x) => `${x.label}/${x.days}`), bottom: a.bottom.map((x) => x.label) };
		};
		expect(t("2026-10-30", "2026-11-02", "day")).toEqual({ top: ["October 2026/2", "November 2026/2"], bottom: ["30", "31", "1", "2"] });
		expect(t("2026-11-02", "2026-11-22", "week").bottom).toEqual(["2 Nov", "9 Nov", "16 Nov"]);
		expect(t("2026-11-01", "2027-02-28", "month")).toEqual({ top: ["2026/61", "2027/59"], bottom: ["Nov", "Dec", "Jan", "Feb"] });
		expect(t("2026-07-01", "2027-03-31", "quarter", 7)).toEqual({ top: ["FY27/274"], bottom: ["Q1", "Q2", "Q3"] });
		expect(t("2026-01-01", "2026-12-31", "quarter").top).toEqual(["2026/365"]);
		expect(t("2029-07-01", "2031-06-30", "year", 7)).toEqual({ top: ["2030s/730"], bottom: ["FY30", "FY31"] });
	});

	it("cover every bar and today, in whole padded units, at least as wide as asked", () => {
		const bars = [{ start: day("2026-11-10"), end: day("2026-11-20"), baseline: { start: day("2026-10-20"), end: day("2026-10-20") } }] as never[];
		const r = axisRange(bars, day("2026-11-15"), "month");
		expect([isoOfDay(r.from), isoOfDay(r.to)]).toEqual(["2026-08-01", "2027-01-31"]);
		const wide = axisRange([], day("2026-11-15"), "week", 1, 200);
		expect(wide.to - wide.from + 1).toBeGreaterThanOrEqual(200);
		expect(isoOfDay(wide.from)).toBe("2026-10-12");
	});

	it("fit a span to a width, and snap drags to days or weeks", () => {
		expect([fitZoom(20, 800), fitZoom(60, 800), fitZoom(200, 800), fitZoom(600, 800), fitZoom(5000, 800)]).toEqual(["day", "week", "month", "quarter", "year"]);
		expect([snapDays(2.4, "day"), snapDays(-2.6, "week"), snapDays(9, "month"), snapDays(3, "quarter")]).toEqual([2, -3, 7, 0]);
	});
});
