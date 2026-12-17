import { describe, expect, it } from "vitest";
import { isoDateAdapter } from "../src/model/dates";
import { CRM_PACK, STARTER_PACK } from "../src/model/packs";
import { extractEdges } from "../src/model/relations";
import { addAtTop, applyWire, chartClick, clickFilterIds, listClick, newClickFilter, pickOf, wireOptions, chartLook, dashFilterList, startingFilters, DEFAULT_BUTTON_LAYOUT, DEFAULT_CARD_LAYOUT, DEFAULT_LIST_LAYOUT, evaluateDashboard, newComponent, parseDashboard, readingOrder, runSource, serializeDashboard, type DashEnv } from "../src/model/dashboard";
import { matches, parseView, type ViewContext, type ViewRow } from "../src/model/views";
import { clickFilter, groupWithFilters, isPicked, parseFilterValue, presetRange, tokenOf, type FilterValues } from "../src/model/dashboardFilters";

const TYPES = [...STARTER_PACK.types, ...CRM_PACK.types];
const GROUPS = [...STARTER_PACK.groups!, ...CRM_PACK.groups!];
const T = (key: string) => TYPES.find((t) => t.key === key)!;
const row = (name: string, type: string, status: string | null, fm: Record<string, unknown> = {}): ViewRow => ({
	path: `${name}.md`,
	name,
	type: T(type),
	status,
	subtitle: null,
	tags: [],
	aliases: [],
	folder: "",
	mtime: 0,
	order: null,
	frontmatter: { entity: type, status, ...fm },
});
const ROWS: ViewRow[] = [
	row("Apollo", "project", "active", { due: "2026-11-20" }),
	row("Lander", "project", "done", { due: "2026-12-01" }),
	row("Gemini", "project", "active", { due: "2027-02-01" }),
	row("Mercury", "project", "idea"),
	row("Acme", "organisation", "active"),
	row("Deal one", "deal", "open", { company: "[[Acme]]", value: 100 }),
	row("Deal two", "deal", "won", { company: "[[Acme]]", value: 50 }),
];
const byName = new Map(ROWS.map((r) => [r.name, r]));
const byPath = new Map(ROWS.map((r) => [r.path, r]));
const resolve = (p: string) => (byName.has(p) ? `${p}.md` : null);
const EDGES = ROWS.flatMap((r) => extractEdges(r.path, r.type, r.frontmatter, resolve));
const ctx: ViewContext = {
	types: TYPES,
	groups: GROUPS,
	dates: isoDateAdapter,
	today: (isoDateAdapter.parse("2026-11-13") as { value: number }).value,
	resolve: (p) => resolve(p),
	row: (p) => byPath.get(p),
	all: () => ROWS,
	incoming: (p) => EDGES.filter((e) => e.target === p).map((e) => ({ source: e.source, sourceType: e.sourceType, fieldKey: e.fieldKey })),
};
const ACTIVE_PROJECTS = parseView({ types: ["project"], filters: { all: [{ field: "status", op: "any-of", value: ["active"] }] }, sort: [{ by: "due", dir: "asc" }] }).def!;
const env: DashEnv = { ctx, rows: ROWS, view: (name) => (name === "Active projects" ? ACTIVE_PROJECTS : null) };

const RAW = {
	kind: "dashboard",
	place: "views",
	components: [
		{ id: "all", kind: "card", title: "All projects", at: [0, 0, 3, 2], source: { types: ["project"] }, value: { agg: "count" } },
		{ id: "done", kind: "card", title: "Done projects", at: [3, 0, 3, 2], source: { types: ["project"], filters: { all: [{ field: "status", op: "any-of", value: ["done"] }] } }, value: { agg: "count" } },
		{ id: "share", kind: "card", title: "Done share", at: [6, 0, 3, 2], value: { formula: "[Done projects] / [All projects] * 100" }, format: "percent" },
		{ id: "won", kind: "card", title: "Deal value", at: [9, 0, 3, 2], source: { formula: 'notes("deal")' }, value: { agg: "sum", column: "value" }, format: "currency:USD" },
		{ id: "soon", kind: "list", title: "Active", at: [0, 2, 6, 4], source: { view: "Active projects" }, fields: ["status", "due"], limit: 1 },
		{ id: "v", kind: "view", at: [6, 2, 6, 6], view: "Active projects" },
		{ id: "t", kind: "text", at: [0, 6, 6, 2], text: "## Hello" },
		{ id: "b", kind: "button", at: [0, 8, 2, 1], label: "New project", icon: "plus", action: { new: "project" } },
	],
};

describe("dashboards", () => {
	it("read and write every component, keeping the browser place", () => {
		const { def, errors } = parseDashboard(RAW);
		expect(errors).toEqual([]);
		expect(def.components.map((c) => c.kind)).toEqual(["card", "card", "card", "card", "list", "view", "text", "button"]);
		expect(def.place).toBe("views");
		const out = serializeDashboard(def);
		expect(out).toEqual({ ...RAW, components: RAW.components.map((c) => (c.kind === "card" && c.source && "types" in c.source ? { ...c, source: { types: c.source.types, ...("filters" in c.source ? { filters: c.source.filters } : {}) } } : c)) });
		expect(parseDashboard(out).def).toEqual(def);
	});

	it("report problems, fix sizes and give every component an id", () => {
		const { def, errors } = parseDashboard({ kind: "dashboard", components: [{ kind: "gauge" }, "x", { kind: "card", at: [11, 0, 5, 0] }, { kind: "card", id: "card3" }] });
		expect(errors).toEqual(['Component 1: unknown kind "gauge". Use card, chart, list, view, text, button, filter.', "Component 2 should be a set of keys like kind:, at:."]);
		expect(def.components.map((c) => [c.id, c.at])).toEqual([
			["card3", { x: 7, y: 0, w: 5, h: 1 }],
			["card3_2", { x: 0, y: 0, w: 3, h: 2 }],
		]);
	});

	it("work out cards: counts, sums from a formula source, and formulas over other cards", () => {
		const { cards } = evaluateDashboard(parseDashboard(RAW).def, env);
		expect(cards.get("all")).toMatchObject({ text: "4", value: 4, count: 4 });
		expect(cards.get("done")).toMatchObject({ text: "1", value: 1 });
		expect(cards.get("share")).toMatchObject({ text: "25%", value: 25 });
		expect(cards.get("won")).toMatchObject({ value: 150, label: "Sum of Value" });
		expect(cards.get("won")!.text).toMatch(/150\.00/);
	});

	it("show problems on cards: cycles, unknown cards and views, wrong aggregations", () => {
		const def = parseDashboard({
			kind: "dashboard",
			components: [
				{ id: "a", kind: "card", title: "A", value: { formula: "[B] + 1" } },
				{ id: "b", kind: "card", title: "B", value: { formula: "[A] + 1" } },
				{ id: "c", kind: "card", value: { formula: "[Nope] + 1" } },
				{ id: "d", kind: "card", source: { view: "Gone" }, value: { agg: "count" } },
				{ id: "e", kind: "card", source: { types: ["project"] }, value: { agg: "sum", column: "status" } },
				{ id: "f", kind: "card", value: { agg: "count" } },
			],
		}).def;
		const { cards } = evaluateDashboard(def, env);
		expect(cards.get("a")!.error).toBe("Circular reference: A → B → A.");
		expect(cards.get("b")!.error).toBe("Circular reference: A → B → A.");
		expect(cards.get("c")!.error).toBe("Unknown column [Nope].");
		expect(cards.get("d")!.error).toBe('There\'s no view called "Gone".');
		expect(cards.get("e")!.error).toBe('"sum" doesn\'t apply to Status.');
		expect(cards.get("f")!.error).toBe("Choose where its notes come from.");
	});

	it("list a source's notes, sorted and limited, with their fields", () => {
		const { lists } = evaluateDashboard(parseDashboard(RAW).def, env);
		const l = lists.get("soon")!;
		expect(l.rows.map((r) => r.row.name)).toEqual(["Apollo"]);
		expect(l.total).toBe(2);
		expect(l.columns.map((c) => c.label)).toEqual(["Status", "Due"]);
	});

	it("run formula sources, and say when they don't give notes", () => {
		const names = (formula: string) => {
			const r = runSource({ kind: "formula", formula }, [], [], env);
			return "error" in r ? r.error : r.result.rows.map((x) => x.row.name);
		};
		expect(names('filter(notes("project"), prop(item, "status") = "active")')).toEqual(["Apollo", "Gemini"]);
		expect(names("1 + 1")).toBe('The formula should give notes, e.g. filter(notes("quest"), prop(item, "Status") = "active").');
	});

	it("add components at the bottom with fresh ids, and stack in reading order", () => {
		const def = parseDashboard(RAW).def;
		const c = newComponent("card", def);
		expect(c.id).toBe("card9");
		expect(c.at).toEqual({ x: 0, y: 9, w: 3, h: 2 });
		expect(readingOrder(def.components).map((x) => x.id)).toEqual(["all", "done", "share", "won", "soon", "v", "t", "b"]);
	});
});

describe("dashboard charts", () => {
	const DONE = { all: [{ field: "status", op: "any-of", value: ["done"] }] };
	const charts = (components: Record<string, unknown>[]) => {
		const { def, errors } = parseDashboard({ kind: "dashboard", components });
		expect(errors).toEqual([]);
		return evaluateDashboard(def, env).charts;
	};
	const bars = (out: ReturnType<typeof charts> extends Map<string, infer V> ? V : never) => out.bars.map((b) => [b.label, b.value, b.color]);

	it("sort bars by value or label, keep the biggest N with the rest as Other, and hide empty groups", () => {
		const base = { id: "c", kind: "chart", chart: "bar", source: { types: ["project", "organisation"] }, by: "status" };
		const labels = (extra: Record<string, unknown>) => charts([{ ...base, ...extra }]).get("c")!.bars.map((b) => `${b.label}:${b.value}`);
		expect(labels({})).toEqual(["idea:1", "active:3", "done:1"]);
		expect(labels({ sort: "desc" })).toEqual(["active:3", "idea:1", "done:1"]);
		expect(labels({ sort: "asc" })).toEqual(["idea:1", "done:1", "active:3"]);
		expect(labels({ sort: "az" })).toEqual(["active:3", "done:1", "idea:1"]);
		// Top keeps the field's order among the biggest, and Other opens all the rest.
		const top = charts([{ ...base, top: 1 }]).get("c")!;
		expect(top.bars.map((b) => [b.label, b.value, b.color])).toEqual([
			["active", 3, "blue"],
			["Other (2)", 2, "grey"],
		]);
		expect(top.bars[1].drill.paths.sort()).toEqual(["Lander.md", "Mercury.md"]);
		const due = { id: "c", kind: "chart", chart: "donut", source: { types: ["project"] }, by: "due", every: "month" };
		const all = charts([due]).get("c")!;
		expect(all.bars.some((b) => b.label === "No due")).toBe(true);
		const hidden = charts([{ ...due, hideEmpty: true }]).get("c")!;
		expect(hidden.bars.some((b) => b.label === "No due")).toBe(false);
		expect([all.total, hidden.total]).toEqual([4, 3]);
	});

	it("read and write a chart's look, sort, top and hide-empty, dropping what it doesn't know", () => {
		const raw = { kind: "dashboard", components: [{ id: "c", kind: "chart", chart: "donut", by: "status", sort: "desc", top: 5, hideEmpty: true, look: { colors: "shades", color: "purple", hole: "pie", legend: false, legendAt: "below", values: "yes", bogus: 1, smooth: true } }] };
		const { def } = parseDashboard(raw);
		const c = def.components[0];
		expect(c).toMatchObject({ sort: "desc", top: 5, hideEmpty: true, look: { colors: "shades", color: "purple", hole: "pie", legend: false, legendAt: "below", smooth: true } });
		expect(c.kind === "chart" && c.look).not.toHaveProperty("values");
		expect(parseDashboard({ kind: "dashboard", components: serializeDashboard(def).components }).def).toEqual(def);
		expect(c.kind === "chart" && chartLook(c)).toMatchObject({ colors: "shades", values: true, grid: true, hole: "pie" });
		expect(chartLook({ chart: "line" }).values).toBe(false);
		expect(parseDashboard({ kind: "dashboard", components: [{ id: "c", kind: "chart", chart: "bar", sort: "field", top: 0 }] }).def.components[0]).not.toHaveProperty("sort");
	});

	it("count notes per group, in the field's order, coloured like their status", () => {
		const out = charts([{ id: "c", kind: "chart", chart: "bar", source: { types: ["project"] }, by: "status" }]).get("c")!;
		expect(bars(out)).toEqual([
			["idea", 1, null],
			["active", 2, "blue"],
			["done", 1, "green"],
		]);
		expect(out.total).toBe(4);
		expect(out.bars[1].drill.paths).toEqual(["Apollo.md", "Gemini.md"]);
		expect(out.bars[1].drill.title).toBe("Bar · active");
	});

	it("sum or average a number field per group", () => {
		const sum = charts([{ id: "c", kind: "chart", chart: "hbar", title: "Deals", source: { types: ["deal"] }, by: "status", measure: { agg: "sum", column: "value" } }]).get("c")!;
		expect(sum.bars.map((b) => [b.label, b.value])).toEqual([
			["open", 100],
			["won", 50],
		]);
		expect(sum.measureLabel).toBe("Sum of Value");
		const avg = charts([{ id: "c", kind: "chart", chart: "donut", source: { types: ["deal"] }, by: "type", measure: { agg: "avg", column: "value" } }]).get("c")!;
		expect(avg.bars.map((b) => b.value)).toEqual([75]);
	});

	it("split stacked bars by a second field, with the split values in their order", () => {
		const out = charts([{ id: "c", kind: "chart", chart: "stacked", source: { types: ["project"] }, by: "type", split: "status" }]).get("c")!;
		expect(out.series.map((s) => s.label)).toEqual(["idea", "active", "done"]);
		expect(out.bars[0].parts.map((p) => [p.label, p.value, p.drill.paths.length])).toEqual([
			["idea", 1, 1],
			["active", 2, 2],
			["done", 1, 1],
		]);
	});

	it("put dates in steps over time, filling the gaps", () => {
		const month = charts([{ id: "c", kind: "chart", chart: "line", source: { types: ["project"] }, by: "due" }]).get("c")!;
		expect(bars(month).map((b) => [b[0], b[1]])).toEqual([
			["Nov 2026", 1],
			["Dec 2026", 1],
			["Jan 2027", 0],
			["Feb 2027", 1],
		]);
		const year = charts([{ id: "c", kind: "chart", chart: "line", source: { types: ["project"] }, by: "due", every: "year" }]).get("c")!;
		expect(year.bars.map((b) => [b.label, b.value])).toEqual([
			["2026", 2],
			["2027", 1],
		]);
		const week = charts([{ id: "c", kind: "chart", chart: "line", source: { types: ["project"] }, by: "due", every: "week" }]).get("c")!;
		expect(week.bars[0].label).toBe("16 Nov");
		expect(week.bars.length).toBe(12);
	});

	it("show progress: the done notes against all of them", () => {
		const out = charts([{ id: "c", kind: "chart", chart: "progress", source: { types: ["project"] }, done: DONE }]).get("c")!;
		expect(out.progress).toMatchObject({ done: 1, share: 0.25 });
		expect(out.progress!.drill.paths).toEqual(["Lander.md"]);
		expect(out.total).toBe(4);
	});

	it("explain what's missing or wrong", () => {
		const err = (c: Record<string, unknown>) => charts([{ id: "c", kind: "chart", source: { types: ["project"] }, ...c }]).get("c")!.error;
		expect(err({ chart: "bar" })).toBe("Choose a field to group by.");
		expect(err({ chart: "line", by: "status" })).toBe("A line chart needs a date field; Status isn't one.");
		expect(err({ chart: "bar", by: "status", measure: { agg: "sum", column: "status" } })).toBe("Sum needs a number field; Status isn't one.");
		expect(err({ chart: "progress" })).toBe("Set when a note counts as done.");
		expect(err({ chart: "stacked", by: "status" })).toBe("Choose a field to split each bar by.");
	});

	it("round-trip charts and component styles", () => {
		const highlight = [{ target: "row", when: { all: [{ field: "value", op: "<", value: 3 }] }, style: { fill: "red", icon: "flame" } }];
		const raw = {
			kind: "dashboard",
			components: [
				{ id: "c", kind: "chart", at: [0, 0, 6, 5], chart: "stacked", source: { types: ["project"] }, by: "type", split: "status", measure: { agg: "sum", column: "budget" }, format: "currency" },
				{ id: "p", kind: "chart", at: [6, 0, 6, 5], chart: "progress", source: { types: ["project"] }, done: DONE },
				{ id: "l", kind: "chart", at: [0, 5, 6, 5], chart: "line", source: { types: ["project"] }, by: "due", every: "week" },
				{ id: "k", kind: "card", at: [6, 5, 3, 2], style: { text: "blue", bold: true }, highlight, source: { types: ["project"] }, value: { agg: "count" } },
			],
		};
		const { def, errors } = parseDashboard(raw);
		expect(errors).toEqual([]);
		expect(serializeDashboard(def)).toEqual(raw);
	});

	it("round-trip the Name column wherever a component uses one", () => {
		const raw = {
			kind: "dashboard",
			components: [
				{ id: "c", kind: "chart", at: [0, 0, 6, 5], chart: "hbar", source: { types: ["project"] }, by: "name", measure: { agg: "sum", column: "budget" } },
				{ id: "k", kind: "card", at: [6, 0, 3, 2], source: { types: ["project"] }, value: { agg: "unique", column: "name" } },
			],
		};
		const { def, errors } = parseDashboard(raw);
		expect(errors).toEqual([]);
		expect(serializeDashboard(def)).toEqual(raw);
	});
});

describe("dashboard styles: default styles, highlight rules and the notes behind cards", () => {
	const looks = (components: Record<string, unknown>[]) => {
		const { def, errors } = parseDashboard({ kind: "dashboard", components });
		expect(errors).toEqual([]);
		return evaluateDashboard(def, env);
	};
	const rule = (target: string, field: string, op: string, value: unknown, style: Record<string, unknown>) => ({ target, when: { all: [{ field, op, value }] }, style });

	it("turn the colour rules cards used to have into highlight rules", () => {
		const { def } = parseDashboard({ kind: "dashboard", components: [{ id: "n", kind: "card", value: { agg: "count" }, rules: [{ op: "<", value: 3, color: "red", on: "card", icon: "flame" }, { op: ">=", value: 3, color: "green" }] }] });
		const c = def.components[0];
		expect(c.highlight).toEqual([
			{ target: "row", when: { mode: "all", items: [{ field: "value", op: "<", value: 3 }] }, style: { fill: "red", icon: "flame" } },
			{ target: "value", when: { mode: "all", items: [{ field: "value", op: ">=", value: 3 }] }, style: { text: "green" } },
		]);
		expect(serializeDashboard(def).components).toMatchObject([{ highlight: [{ target: "row" }, { target: "value" }] }]);
		expect((serializeDashboard(def).components as Record<string, unknown>[])[0].rules).toBeUndefined();
	});

	it("layer the first matching rule over the default style, and style a card's value on its own", () => {
		const { looks: l } = looks([
			{ id: "n", kind: "card", title: "Projects", source: { types: ["project"] }, value: { agg: "count" }, style: { fill: "grey", bold: true }, highlight: [rule("row", "value", ">=", 4, { fill: "green" }), rule("row", "value", ">=", 1, { fill: "red" }), rule("value", "value", ">", 3, { text: "blue", icon: "star" })] },
			{ id: "pct", kind: "card", source: { types: ["project"] }, value: { agg: "percent:active", column: "status" }, highlight: [rule("row", "value", ">=", 50, { text: "orange" })] },
		]);
		expect(l.get("n")).toEqual({ box: { fill: "green", bold: true }, value: { text: "blue", icon: "star" }, card: DEFAULT_CARD_LAYOUT, matched: [1, 1, 1] });
		// Percentages compare as shown.
		expect(l.get("pct")!.box).toEqual({ text: "orange" });
	});

	it("let any component test the cards' values by title, and skip rules that are off", () => {
		const { looks: l } = looks([
			{ id: "n", kind: "card", title: "Projects", source: { types: ["project"] }, value: { agg: "count" } },
			{ id: "t", kind: "text", text: "Hi", style: { italic: true }, highlight: [{ ...rule("row", "card:n", ">", 10, { fill: "red" }) }, { ...rule("row", "card:n", "=", 4, { fill: "yellow" }), off: true }, rule("row", "card:n", "=", 4, { text: "green" })] },
		]);
		expect(l.get("t")).toEqual({ box: { italic: true, text: "green" }, matched: [0, 1, 1] });
	});

	it("style a list's rows and fields with rules on its notes", () => {
		const { lists, looks: l } = looks([{ id: "l", kind: "list", source: { types: ["project"] }, fields: ["status"], style: { fill: "blue" }, highlight: [rule("row", "status", "any-of", ["active"], { text: "green" }), rule("status", "status", "any-of", ["done"], { strike: true })] }]);
		const out = lists.get("l")!;
		expect(out.highlightCounts).toEqual([2, 1]);
		expect(out.rows.filter((r) => r.hl?.row === 0).map((r) => r.row.name)).toEqual(["Apollo", "Gemini"]);
		expect(out.rows.find((r) => r.row.name === "Lander")!.hl).toEqual({ status: 1 });
		expect(l.get("l")).toEqual({ box: { fill: "blue" }, list: DEFAULT_LIST_LAYOUT, matched: [2, 1], boxMatched: [] });
	});

	it("lay out a list, let whole-list rules on card values change it, and open all its notes", () => {
		const { def, errors } = parseDashboard({
			kind: "dashboard",
			components: [
				{ id: "n", kind: "card", title: "Projects", source: { types: ["project"] }, value: { agg: "count" } },
				{
					id: "l",
					kind: "list",
					title: "Projects",
					source: { types: ["project"] },
					limit: 2,
					layout: { density: "spacious", marker: "number", dividers: true, header: "no", more: "everywhere" },
					highlight: [rule("row", "status", "any-of", ["active"], { text: "green" })],
					boxHighlight: [{ ...rule("row", "card:n", ">", 3, { fill: "red" }), layout: { display: "cards", count: false } }, rule("row", "card:n", ">", 1, { fill: "blue" })],
				},
			],
		});
		expect(errors).toEqual([]);
		const out = evaluateDashboard(def, env);
		expect(out.looks.get("l")).toEqual({ box: { fill: "red" }, list: { ...DEFAULT_LIST_LAYOUT, density: "spacious", marker: "number", dividers: true, display: "cards", count: false }, matched: [2], boxMatched: [1, 1] });
		expect(out.lists.get("l")!.drill!.paths).toHaveLength(4);
		const saved = serializeDashboard(def).components as Record<string, unknown>[];
		expect(saved[1]).toMatchObject({ layout: { density: "spacious", marker: "number", dividers: true }, boxHighlight: [{ layout: { display: "cards", count: false } }, {}] });
		expect(parseDashboard({ kind: "dashboard", components: saved }).def).toEqual(def);
	});

	it("open the notes behind a card, but not a formula card's", () => {
		const { cards } = looks([
			{ id: "n", kind: "card", source: { types: ["project"] }, value: { agg: "count" } },
			{ id: "f", kind: "card", value: { formula: "2 + 2" } },
		]);
		expect(cards.get("n")!.drill!.paths).toEqual(["Apollo.md", "Gemini.md", "Lander.md", "Mercury.md"]);
		expect(cards.get("f")!.drill).toBeUndefined();
	});

	it("open exactly the notes behind a formula source (only, in runView)", () => {
		const r = runSource({ kind: "formula", formula: 'filter(notes("project"), prop(item, "status") = "active")' }, [], [], env);
		expect("def" in r && r.def.only).toEqual(["Apollo.md", "Gemini.md"]);
		expect("result" in r && r.result.rows.map((x) => x.row.name)).toEqual(["Apollo", "Gemini"]);
	});

	it("lay out a card, with a caption naming cards, and let a whole-card rule change it", () => {
		const { looks: l } = looks([
			{ id: "all", kind: "card", title: "All projects", source: { types: ["project"] }, value: { agg: "count" } },
			{
				id: "act",
				kind: "card",
				title: "Active",
				source: { types: ["project"] },
				value: { agg: "percent:active", column: "status" },
				layout: { size: "xl", align: "center", caption: "[Value] of [all projects] · [Nope]", accent: "left", bogus: 1 },
				highlight: [
					{ ...rule("value", "value", ">", 0, { text: "red" }), layout: { size: "s" } },
					{ ...rule("row", "value", ">=", 50, { fill: "green" }), layout: { label: "hidden", icon: "side", caption: "" } },
				],
			},
		]);
		expect(l.get("all")!.card).toEqual(DEFAULT_CARD_LAYOUT);
		// A value rule's layout is dropped; the whole-card rule's leaves the rest as the card has it.
		expect(l.get("act")!.card).toEqual({ size: "xl", align: "center", label: "hidden", caption: "50% of 4 · [Nope]", icon: "side", accent: "left" });
	});

	it("keep a card's layout and its rules' layouts when saved", () => {
		const raw = { kind: "dashboard", components: [{ id: "c", kind: "card", value: { agg: "count" }, layout: { size: "fit", label: "below", size2: "x", accent: "purple" }, highlight: [{ ...rule("row", "value", ">", 1, { fill: "red" }), layout: { accent: "top" } }, { ...rule("value", "value", ">", 1, {}), layout: { size: "s" } }] }] };
		const { def } = parseDashboard(raw);
		const out = (serializeDashboard(def).components as Record<string, unknown>[])[0];
		expect(out.layout).toEqual({ size: "fit", label: "below" });
		expect((out.highlight as Record<string, unknown>[]).map((h) => h.layout)).toEqual([{ accent: "top" }, undefined]);
		expect(parseDashboard({ kind: "dashboard", components: [out] }).def).toEqual(def);
	});

	it("lay out a button, and let a whole-button rule change it or disable it", () => {
		const raw = {
			kind: "dashboard",
			components: [
				{ id: "n", kind: "card", title: "Projects", source: { types: ["project"] }, value: { agg: "count" } },
				{
					id: "b",
					kind: "button",
					label: "Go",
					layout: { variant: "outline", size: "l", width: "fit", icon: "only", description: "[Projects] to do", state: "disabled", align: "middle" },
					highlight: [{ ...rule("row", "card:n", ">", 3, { fill: "grey" }), name: "Too many", layout: { state: "disabled", variant: "plain", caption: "x" } }],
				},
			],
		};
		const { def, errors } = parseDashboard(raw);
		expect(errors).toEqual([]);
		const b = def.components[1];
		// A button's own layout can't disable it (only a rule can); unknown values are dropped.
		expect(b.kind === "button" && b.layout).toEqual({ variant: "outline", size: "l", width: "fit", icon: "only", description: "[Projects] to do" });
		expect(b.highlight![0]).toMatchObject({ layout: { state: "disabled", variant: "plain" } });
		expect(evaluateDashboard(def, env).looks.get("b")!.button).toEqual({ ...DEFAULT_BUTTON_LAYOUT, variant: "plain", size: "l", width: "fit", icon: "only", description: "4 to do", state: "disabled", why: "Too many" });
		expect(parseDashboard({ kind: "dashboard", components: serializeDashboard(def).components }).def).toEqual(def);
	});
});

describe("dashboard filters", () => {
	const ACTIVE = { kind: "choice" as const, values: ["active"] };
	const evalWith = (components: Record<string, unknown>[], filters: FilterValues = {}) => {
		const { def, errors } = parseDashboard({ kind: "dashboard", components });
		expect(errors).toEqual([]);
		return { def, out: evaluateDashboard(def, { ...env, filters }) };
	};
	const projects = { id: "n", kind: "card", title: "Projects", source: { types: ["project"], filters: { all: [{ field: "status", op: "any-of", value: ["{st}"] }] } }, value: { agg: "count" }, layout: { caption: "[Status] ones" } };
	const status = { id: "st", kind: "filter", title: "Status", control: "choice", types: ["project"], field: "status" };

	it("fill a condition from a filter, and leave it out while nothing is picked", () => {
		expect(evalWith([status, projects]).out.cards.get("n")!.value).toBe(4);
		const picked = evalWith([status, projects], { st: ACTIVE }).out;
		expect(picked.cards.get("n")!.value).toBe(2);
		// The notes behind the card are the filtered ones.
		expect(picked.cards.get("n")!.drill!.paths).toEqual(["Apollo.md", "Gemini.md"]);
		expect(evalWith([status, projects], { st: { kind: "choice", values: [] } }).out.cards.get("n")!.value).toBe(4);
	});

	it("give a filter to card formulas and captions by its title", () => {
		const who = { id: "who", kind: "filter", title: "Who", control: "note", types: ["organisation"] };
		const f = { id: "f", kind: "card", title: "Their status", value: { formula: 'prop([Who], "status")' } };
		const { out } = evalWith([status, projects, who, f], { st: ACTIVE, who: { kind: "note", paths: ["Acme.md"] } });
		expect(out.cards.get("f")!.value).toBe("active");
		expect(out.looks.get("n")!.card!.caption).toBe("active ones");
		expect(evalWith([status, projects]).out.looks.get("n")!.card!.caption).toBe("All ones");
		// A formula source can use it too.
		const src = { id: "s", kind: "card", title: "Matching", source: { formula: 'filter(notes("project"), prop(item, "status") = [Status])' }, value: { agg: "count" } };
		expect(evalWith([status, src], { st: ACTIVE }).out.cards.get("s")!.value).toBe(2);
	});

	it("fill numbers, dates, yes / no and text, with the new between and is operators", () => {
		const g = { mode: "all" as const, items: [{ field: "a", op: "between", value: "{n}" }, { field: "b", op: "between", value: "{d}" }, { field: "c", op: "is", value: "{t}" }, { field: "e", op: "contains", value: "{s}" }, { field: "x", op: "links-any", value: ["{this}"] }] };
		const filled = groupWithFilters(g, { n: { kind: "number", min: 2 }, d: { kind: "dates", preset: "this-week" }, t: { kind: "toggle", on: false }, s: { kind: "search", text: " Apo " } }, ctx.today);
		expect(filled.items).toEqual([
			{ field: "a", op: "between", value: [2, ""] },
			// 2026-11-13 is a Friday: this week is Monday the 9th to Sunday the 15th.
			{ field: "b", op: "between", value: ["-4d", "2d"] },
			{ field: "c", op: "is", value: false },
			{ field: "e", op: "contains", value: "Apo" },
			{ field: "x", op: "links-any", value: ["{this}"] },
		]);
		expect(groupWithFilters(g, {}, ctx.today).items).toEqual([g.items[4]]);
		const num = (v: number | null, value: unknown) => matches({ value: v, text: String(v), sort: v }, "number", { field: "a", op: "between", value }, ctx);
		expect([num(1, [2, ""]), num(2, [2, ""]), num(9, ["", 5]), num(null, [1, 2])]).toEqual([false, true, false, false]);
		const yes = (v: boolean | null, value: unknown) => matches({ value: v, text: "", sort: null }, "bool", { field: "c", op: "is", value }, ctx);
		expect([yes(true, true), yes(null, false), yes(true, "false")]).toEqual([true, true, false]);
		expect(presetRange("this-month", ctx.today).map((d) => isoDateAdapter.format(d, "short"))).toEqual(["2026-11-01", "2026-11-30"]);
	});

	it("read and write filter components, and remembered values", () => {
		const raw = { kind: "dashboard", components: [{ id: "c", kind: "filter", title: "Campaign", control: "note", types: ["campaign"], multiple: true, field: "status" }, { id: "x", kind: "filter", control: "slider" }] };
		const { def, errors } = parseDashboard(raw);
		expect(errors).toEqual(['Component 2: unknown filter control "slider". Use note, choice, search, dates, number, toggle.']);
		expect(def.components[0]).toEqual({ id: "c", kind: "filter", title: "Campaign", at: expect.anything(), control: "note", types: ["campaign"], multiple: true });
		expect(parseDashboard({ kind: "dashboard", components: serializeDashboard(def).components }).def).toEqual(def);
		expect(parseFilterValue({ kind: "note", paths: ["a.md", 3] }, "note")).toEqual({ kind: "note", paths: ["a.md"] });
		expect(parseFilterValue({ kind: "note", paths: [] }, "choice")).toBeUndefined();
		expect(parseFilterValue({ kind: "dates", preset: "soon" }, "dates")).toBeUndefined();
		expect(tokenOf(["{st}"])).toBe("st");
		expect(tokenOf("{this}")).toBeNull();
	});

	it("start each filter on what was last picked, else (shown on a note) a note filter on that note", () => {
		const { def } = parseDashboard({
			kind: "dashboard",
			components: [
				{ id: "org", kind: "filter", control: "note", types: ["organisation"] },
				{ id: "any", kind: "filter", control: "note" },
				{ id: "st", kind: "filter", control: "choice" },
			],
		});
		const host = { path: "Acme.md", type: T("organisation") };
		expect(startingFilters(def, null, host)).toEqual({ org: { kind: "note", paths: ["Acme.md"] } });
		// Cleared on purpose stays cleared; a remembered value of the wrong kind is dropped.
		expect(startingFilters(def, { org: { kind: "note", paths: [] }, st: { kind: "choice", values: ["done"] }, any: { kind: "toggle", on: true } }, host)).toEqual({ org: { kind: "note", paths: [] }, st: { kind: "choice", values: ["done"] } });
		expect(startingFilters(def, null, { path: "Apollo.md", type: T("project") })).toEqual({});
		expect(dashFilterList(def).map((f) => f.control)).toEqual(["note", "note", "choice"]);
	});

	it("keep a filter's layout, dropping what it doesn't know", () => {
		const { def } = parseDashboard({ kind: "dashboard", components: [{ id: "f", kind: "filter", control: "choice", layout: { direction: "vertical", choices: "list", label: false, size: "xl", summary: true, plain: "yes" } }] });
		expect(def.components[0]).toMatchObject({ layout: { direction: "vertical", choices: "list", label: false, summary: true } });
		expect(def.components[0].kind === "filter" && def.components[0].layout).not.toHaveProperty("size");
		expect(parseDashboard({ kind: "dashboard", components: serializeDashboard(def).components }).def).toEqual(def);
	});
});

describe("dashboard cross-filtering", () => {
	const status = { id: "st", kind: "filter", title: "Status", control: "choice", types: ["project"], field: "status" };
	const byStatus = { id: "ch", kind: "chart", chart: "bar", title: "By status", source: { types: ["project"], filters: { all: [{ field: "status", op: "any-of", value: ["{st}"] }] } }, by: "status", click: { filter: "st" } };
	const projects = { id: "n", kind: "card", title: "Projects", source: { types: ["project"], filters: { all: [{ field: "status", op: "any-of", value: ["{st}"] }] } }, value: { agg: "count" } };
	const load = (components: Record<string, unknown>[]) => {
		const { def, errors } = parseDashboard({ kind: "dashboard", components });
		expect(errors).toEqual([]);
		return def;
	};

	it("read and write click settings (a split only for stacked bars, none for progress) and hidden filters", () => {
		const def = load([
			{ ...status, layout: { hidden: true, plain: true } },
			{ ...byStatus, click: { filter: "st", split: "x" } },
			{ id: "s", kind: "chart", chart: "stacked", by: "status", split: "status", click: { filter: "st", split: "st" } },
			{ id: "p", kind: "chart", chart: "progress", click: { filter: "st" } },
			{ id: "l", kind: "list", click: { filter: "who", split: "x" } },
			{ id: "c", kind: "chart", click: { split: "st" } },
		]);
		const out = serializeDashboard(def).components as Record<string, unknown>[];
		expect(out.map((c) => c.click)).toEqual([undefined, { filter: "st" }, { filter: "st", split: "st" }, undefined, { filter: "who" }, undefined]);
		expect(out[0].layout).toEqual({ hidden: true, plain: true });
	});

	it("pick a clicked value: one choice, note, yes / no or time step; not empty or Other groups", () => {
		expect(pickOf("choice", "active", ctx)).toEqual({ kind: "choice", values: ["active"] });
		expect(pickOf("note", "Acme.md", ctx)).toEqual({ kind: "note", paths: ["Acme.md"] });
		expect(pickOf("toggle", "no", ctx)).toEqual({ kind: "toggle", on: false });
		const nov = (isoDateAdapter.parse("2026-11-01") as { value: number }).value;
		expect(pickOf("dates", String(nov), ctx)).toEqual({ kind: "dates", preset: "custom", from: "2026-11-01", to: "2026-11-30" });
		const jan = (isoDateAdapter.parse("2026-01-01") as { value: number }).value;
		expect(pickOf("dates", String(jan), ctx, "year")).toMatchObject({ from: "2026-01-01", to: "2026-12-31" });
		expect([pickOf("choice", "", ctx), pickOf("choice", "\u0000other", ctx), pickOf("note", "?Nowhere", ctx)]).toEqual([null, null, null]);
	});

	it("click to pick, again to clear, and add or take out with Several", () => {
		const a = { kind: "choice" as const, values: ["active"] };
		const d = { kind: "choice" as const, values: ["done"] };
		expect(clickFilter(undefined, a, false)).toEqual(a);
		expect(clickFilter(a, a, false)).toBeUndefined();
		expect(clickFilter(a, d, false)).toEqual(d);
		expect(clickFilter(a, d, true)).toEqual({ kind: "choice", values: ["active", "done"] });
		expect(clickFilter({ kind: "choice", values: ["active", "done"] }, a, true)).toEqual(d);
		expect(clickFilter(a, a, true)).toBeUndefined();
		expect(isPicked({ kind: "choice", values: ["active", "done"] }, d)).toBe(true);
	});

	it("narrow the other components but not the chart that sets the filter, which highlights what's picked", () => {
		const def = load([status, byStatus, projects]);
		const out = evaluateDashboard(def, { ...env, filters: { st: { kind: "choice", values: ["active"] } } });
		expect(out.cards.get("n")!.value).toBe(2);
		const chart = out.charts.get("ch")!;
		expect(chart.clickFilters).toEqual({ by: "st" });
		expect(chart.bars.map((b) => `${b.key}:${b.value}${b.picked ? " picked" : ""}${b.faded ? " faded" : ""}`)).toEqual(["idea:1 faded", "active:2 picked", "done:1 faded"]);
		// Nothing picked: nothing faded.
		expect(evaluateDashboard(def, env).charts.get("ch")!.bars.some((b) => b.faded || b.picked)).toBe(false);
		// A filter that's gone (or doesn't fit) leaves clicks opening the notes.
		const lost = evaluateDashboard(load([byStatus]), { ...env, filters: {} }).charts.get("ch")!;
		expect([lost.clickFilters, lost.bars[0].pick]).toEqual([undefined, undefined]);
		expect(evaluateDashboard(load([{ ...status, field: "kind" }, byStatus]), env).charts.get("ch")!.clickFilters).toBeUndefined();
	});

	it("work out what a click on a bar or a stacked part does to the filters", () => {
		const company = { id: "co", kind: "filter", title: "Company", control: "note", types: ["company"] };
		const deal = { id: "dl", kind: "filter", title: "Deal status", control: "choice", types: ["deal"], field: "status", multiple: true };
		const stacked = { id: "sb", kind: "chart", chart: "stacked", source: { types: ["deal"] }, by: "company", split: "status", click: { filter: "co", split: "dl" } };
		const def = load([company, deal, stacked]);
		const at = (filters: FilterValues) => {
			const out = evaluateDashboard(def, { ...env, filters }).charts.get("sb")!;
			const bar = out.bars.find((b) => b.key === "Acme.md")!;
			return { out, bar, part: (k: string) => bar.parts.find((p) => p.key === k)! };
		};
		const c = def.components.find((x) => x.id === "sb") as Extract<(typeof def.components)[number], { kind: "chart" }>;
		let s = at({});
		expect(chartClick(c, s.out, s.bar, null, def, {})).toEqual({ co: { kind: "note", paths: ["Acme.md"] } });
		expect(chartClick(c, s.out, s.bar, s.part("won"), def, {})).toEqual({ co: { kind: "note", paths: ["Acme.md"] }, dl: { kind: "choice", values: ["won"] } });
		const both = { co: { kind: "note" as const, paths: ["Acme.md"] }, dl: { kind: "choice" as const, values: ["won"] } };
		s = at(both);
		expect(s.part("open").faded).toBe(true);
		expect(s.part("won").faded).toBeUndefined();
		// Several: another part adds its value; the picked part clears both.
		expect(chartClick(c, s.out, s.bar, s.part("open"), def, both)).toEqual({ dl: { kind: "choice", values: ["won", "open"] } });
		expect(chartClick(c, s.out, s.bar, s.part("won"), def, both)).toEqual({ co: undefined, dl: undefined });
		expect(clickFilterIds(s.out, undefined)).toEqual(["co", "dl"]);
		// A note filter of other types doesn't fit: deals' Company links to companies, not organisations.
		const orgs = load([{ ...company, types: ["organisation"] }, deal, stacked]);
		expect(evaluateDashboard(orgs, env).charts.get("sb")!.clickFilters).toEqual({ split: "dl" });
	});

	it("pick a list's note, and a line's time step", () => {
		const who = { id: "who", kind: "filter", title: "Project", control: "note", types: ["project"], multiple: true };
		const list = { id: "l", kind: "list", source: { types: ["project"] }, click: { filter: "who" } };
		const line = { id: "ln", kind: "chart", chart: "line", source: { types: ["project"] }, by: "due", click: { filter: "when" } };
		const when = { id: "when", kind: "filter", title: "When", control: "dates" };
		const def = load([who, list, when, line]);
		const out = evaluateDashboard(def, { ...env, filters: { when: { kind: "dates", preset: "custom", from: "2026-12-01", to: "2026-12-31" }, who: { kind: "note", paths: ["Apollo.md"] } } });
		const l = out.lists.get("l")!;
		expect(listClick(l, "Apollo.md", def, { who: { kind: "note", paths: ["Lander.md"] } })).toEqual({ who: { kind: "note", paths: ["Lander.md", "Apollo.md"] } });
		expect(listClick(l, "Lander.md", def, { who: { kind: "note", paths: ["Lander.md"] } })).toEqual({ who: undefined });
		// A filter of people doesn't take a list of projects' notes.
		const people = load([{ ...who, types: ["person"] }, list]);
		expect(evaluateDashboard(people, env).lists.get("l")!.clickFilter).toBeUndefined();
		// The list isn't narrowed by its own filter.
		expect(out.lists.get("l")!.total).toBe(4);
		expect(out.charts.get("ln")!.bars.filter((b) => b.picked).map((b) => b.label)).toEqual(["Dec 2026"]);
	});

	it("offer the components a new filter can narrow, and add its condition to them", () => {
		const def = load([
			status,
			byStatus,
			{ id: "all", kind: "card", title: "All", source: { types: ["project"] }, value: { agg: "count" } },
			{ id: "any", kind: "list", title: "Either", source: { types: ["project"], filters: { any: [{ field: "due", op: "empty" }, { field: "status", op: "any-of", value: ["idea"] }] } } },
			{ id: "orgs", kind: "card", title: "Orgs", source: { types: ["organisation"] }, value: { agg: "count" } },
			{ id: "viewed", kind: "list", source: { view: "Active projects" } },
			projects,
		]);
		const opts = wireOptions(def, "st", ctx, { except: "ch" });
		// Organisations have statuses too; the card already using it, the view and the chart setting it are left out.
		expect(opts.map((o) => `${o.id}: ${o.column}`)).toEqual(["all: Status", "any: Status", "orgs: Status"]);
		const next = applyWire(def, opts.slice(0, 2));
		const f = (id: string) => (serializeDashboard(next).components as Record<string, unknown>[]).find((c) => c.id === id)!.source as Record<string, unknown>;
		expect(f("all").filters).toEqual({ all: [{ field: "status", op: "any-of", value: ["{st}"] }] });
		expect(f("any").filters).toEqual({ all: [{ any: [{ field: "due", op: "empty" }, { field: "status", op: "any-of", value: ["idea"] }] }, { field: "status", op: "any-of", value: ["{st}"] }] });
		// A note filter goes on a relation to its types.
		const co = load([{ id: "co", kind: "filter", control: "note", types: ["company"] }, { id: "d", kind: "card", source: { types: ["deal"] }, value: { agg: "count" } }]);
		expect(wireOptions(co, "co", ctx).map((o) => o.condition)).toEqual([{ field: "company", op: "links-any", value: ["{co}"] }]);
	});

	it("make a filter for clicks and put it at the top, in a gap or above everything", () => {
		const def = load([
			{ id: "a", kind: "card", at: [0, 0, 6, 2] },
			{ id: "b", kind: "card", at: [0, 2, 12, 2] },
		]);
		const f = newClickFilter(load([{ ...status, title: "Status" }]), "choice", "Status", { types: ["project", "*"] });
		expect([f.title, f.types, f.layout]).toEqual(["Status 2", ["project"], { size: "s", plain: true }]);
		expect(addAtTop(def, f).components.map((c) => `${c.id}@${c.at.x},${c.at.y}`)).toEqual(["a@0,0", "b@0,2", `${f.id}@6,0`]);
		const full = load([{ id: "a", kind: "card", at: [0, 0, 12, 2] }]);
		expect(addAtTop(full, f).components.map((c) => `${c.id}@${c.at.x},${c.at.y}`)).toEqual([`${f.id}@0,0`, "a@0,1"]);
	});
});
