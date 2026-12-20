import { describe, expect, it } from "vitest";
import { deleteType, designChanges, designIssues, renameGroupKey, renameTypeKey, type AppDefinition, type AppDesign } from "../src/model/appDesign";
import { applyTweaks, fitTweaks, freeViewName, readAppViews, tweaksBetween, typeViews, viewPlace, type AppView } from "../src/model/appViews";
import type { EntityTypeDef, FieldDef, GroupDef } from "../src/model/types";
import { columnWidths, FILL_ALL, freezeUpTo, hiddenColumns, hideColumn, moveColumn, ownColumnId, putColumn } from "../src/model/viewColumns";
import { columnFromId, emptyView, fieldColumn, NAME_COLUMN, type ViewDef } from "../src/model/views";

const f = (key: string, label: string, kind: FieldDef["kind"], extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind, ...extra });
const type = (key: string, name: string, group: string, fields: FieldDef[] = [], extra: Partial<EntityTypeDef> = {}): EntityTypeDef => ({ key, name, plural: `${name}s`, icon: "x", color: "#000000", group, fields, builtIn: false, ...extra });
const group = (key: string, name: string): GroupDef => ({ key, name, icon: "x", statuses: ["todo", "done"] });
const view = (id: string, name: string, def: Partial<ViewDef>): AppView => ({ id, name, def: { ...emptyView(), ...def } });

const TASK = type("task", "Task", "work", [f("due", "Due", "date"), f("project", "Project", "relation", { targets: ["project"] })]);
const PROJECT = type("project", "Project", "work");
const NOTE = type("note", "Note", "other");
const TYPES = [TASK, PROJECT, NOTE];
const GROUPS = [group("work", "Work"), group("other", "Other")];
const ctx = { types: TYPES, groups: GROUPS };

describe("readAppViews", () => {
	it("gives views without ids one from their name, unique, and reads pack-style definitions", () => {
		const views = readAppViews([
			{ name: "Overdue", def: { ...emptyView(["task"]) } },
			{ name: "Overdue", def: { kind: "table", types: ["task"], columns: ["name", "due"], filters: { all: [{ field: "due", op: "before", value: "today" }] } } },
			{ id: "mine", name: "Mine", def: "not a view" },
		]);
		expect(views.map((v) => v.id)).toEqual(["overdue", "overdue_2"]);
		expect(views[1].def.columns.map((c) => c.id)).toEqual(["name", "due"]);
		expect(views[1].def.filters).toEqual({ mode: "all", items: [{ field: "due", op: "before", value: "today" }] });
	});
});

describe("viewPlace and typeViews", () => {
	it("lists a view under its one type, its group, or in Views; a place it names wins", () => {
		expect(viewPlace({ ...emptyView(["task"]) }, TYPES, GROUPS)).toEqual({ kind: "type", key: "task" });
		expect(viewPlace({ ...emptyView(["task", "project"]) }, TYPES, GROUPS)).toEqual({ kind: "group", key: "work" });
		expect(viewPlace({ ...emptyView(["@other"]) }, TYPES, GROUPS)).toEqual({ kind: "group", key: "other" });
		expect(viewPlace({ ...emptyView(["task", "note"]) }, TYPES, GROUPS)).toEqual({ kind: "views" });
		expect(viewPlace({ ...emptyView(["task", "note"]), place: "project" }, TYPES, GROUPS)).toEqual({ kind: "type", key: "project" });
		expect(viewPlace({ ...emptyView(["task"]), place: "gone" }, TYPES, GROUPS)).toEqual({ kind: "type", key: "task" });
	});

	it("starts a type's tabs with its default view: All, or the view chosen", () => {
		const views = [view("overdue", "Overdue", { types: ["task"] }), view("board", "Board", { types: ["task"] }), view("all_work", "Work", { types: ["@work"] })];
		expect(typeViews(TASK, views, TYPES, GROUPS).map((v) => v.id)).toEqual(["all:task", "overdue", "board"]);
		expect(typeViews(TASK, views, TYPES, GROUPS)[0].def.columns.map((c) => c.id)).toEqual(["name", "status", "due", "project"]);
		expect(typeViews({ ...TASK, defaultView: "board" }, views, TYPES, GROUPS).map((v) => v.id)).toEqual(["board", "overdue"]);
	});

	it("names copies so they don't clash", () => {
		expect(freeViewName("Overdue", [{ name: "Overdue" }, { name: "overdue 2" }])).toBe("Overdue 3");
		expect(freeViewName("New", [{ name: "Overdue" }])).toBe("New");
	});
});

describe("tweaks", () => {
	const base: ViewDef = { ...emptyView(["task"]), columns: [NAME_COLUMN, fieldColumn("due")], sort: [{ by: "due", dir: "asc" }], density: "compact" };

	it("records only what changed, and lays it back over the view", () => {
		const next: ViewDef = { ...base, sort: [{ by: "name", dir: "desc" }], density: undefined, widths: { due: 120 } };
		const t = tweaksBetween(base, next);
		expect(t).toEqual({ sort: [{ by: "name", dir: "desc" }], density: null, widths: { due: 120 } });
		const back = applyTweaks(base, t);
		expect(back.sort).toEqual(next.sort);
		expect("density" in back).toBe(false);
		expect(tweaksBetween(base, back)).toEqual(t);
	});

	it("drops columns and levels that no longer resolve, and settings back to the view's", () => {
		const t = tweaksBetween(base, { ...base, columns: [...base.columns, fieldColumn("gone"), columnFromId("created")], sort: [{ by: "gone", dir: "asc" }, { by: "due", dir: "asc" }], group: [{ by: "gone" }] });
		expect(fitTweaks(t, base, ctx)).toEqual({ columns: [NAME_COLUMN, fieldColumn("due"), columnFromId("created")] });
	});
});

describe("views in the design", () => {
	const def = (views: AppView[], types = TYPES): AppDefinition => ({ groups: GROUPS, types, workflows: [], layoutComponents: [], views, dashboards: [] });
	const design = (d: AppDefinition): AppDesign => ({ name: "Work", icon: "box", color: null, definition: d });
	const overdue = view("overdue", "Overdue", { types: ["task"] });
	const board = view("board", "Board", { types: ["task"] });

	it("describes added, renamed, changed, deleted and reordered views", () => {
		const before = design(def([overdue, board]));
		expect(designChanges(before, design(def([{ ...overdue, name: "Late" }, board, view("new", "New", {})])))).toEqual(["Renamed view Overdue to Late", "Added view New"]);
		expect(designChanges(before, design(def([board, { ...overdue, def: { ...overdue.def, density: "compact" } }])))).toEqual(["Changed view Overdue", "Reordered the views"]);
		expect(designChanges(before, design(def([board])))).toEqual(["Deleted view Overdue"]);
	});

	it("needs every view to have a name", () => {
		expect(designIssues(design(def([{ ...overdue, name: " " }])))).toEqual([{ at: "view:overdue:name", message: "Give every view a name." }]);
	});

	it("follows renamed type and group keys", () => {
		const v = view("v", "V", { types: ["task", "@work"], place: "task", columns: [NAME_COLUMN, columnFromId("in:task.project")], filters: { mode: "all", items: [{ field: "in:task.project", op: "empty" }] } });
		const t = renameTypeKey(def([v]), "task", "job").views[0].def;
		expect(t.types).toEqual(["job", "@work"]);
		expect(t.place).toBe("job");
		expect(t.columns[1].id).toBe("in:job.project");
		expect(t.filters.items[0]).toMatchObject({ field: "in:job.project" });
		expect(renameGroupKey(def([v]), "work", "delivery").views[0].def.types).toEqual(["task", "@delivery"]);
	});

	it("deletes a type's own views with it, and takes it out of others", () => {
		const both = view("both", "Both", { types: ["task", "project"], place: "task" });
		const after = deleteType(def([overdue, both]), "task");
		expect(after.types.map((t) => t.key)).toEqual(["project", "note"]);
		expect(after.views.map((v) => v.id)).toEqual(["both"]);
		expect(after.views[0].def.types).toEqual(["project"]);
		expect(after.views[0].def).not.toHaveProperty("place");
	});
});

describe("a view's columns", () => {
	const base: ViewDef = { ...emptyView(["task"]), columns: [NAME_COLUMN, fieldColumn("due"), fieldColumn("project"), columnFromId("status")], wrap: ["project"], freeze: "project" };
	const ids = (d: ViewDef) => d.columns.map((c) => c.id);

	it("move, keeping Name first", () => {
		expect(ids(moveColumn(base, "status", 0))).toEqual(["name", "status", "due", "project"]);
		expect(ids(moveColumn(base, "due", 9))).toEqual(["name", "project", "status", "due"]);
		expect(moveColumn(base, "name", 2)).toBe(base);
	});

	it("hide with what only they used, the freeze moving back to the column before", () => {
		const d = hideColumn(base, "project");
		expect(ids(d)).toEqual(["name", "due", "status"]);
		expect(d.wrap).toEqual([]);
		expect(d.freeze).toBe("due");
		expect(hideColumn(d, "due")).not.toHaveProperty("freeze");
		expect(hideColumn(base, "name")).toBe(base);
	});

	it("freeze up to a column, Name alone (unset), or nothing", () => {
		expect(freezeUpTo(base, "due").freeze).toBe("due");
		expect(freezeUpTo(base, null)).not.toHaveProperty("freeze");
		expect(freezeUpTo(base, "name")).not.toHaveProperty("freeze");
		expect(freezeUpTo(base, false).freeze).toBe(false);
	});

	it("list what else could be shown, under headings", () => {
		const groups = hiddenColumns({ ...base, columns: [NAME_COLUMN, fieldColumn("due")] }, ctx);
		expect(groups.map((g) => g.group)).toEqual(["Fields", "Record"]);
		expect(groups[0].cols.map((c) => c.label)).toEqual(["Project"]);
		expect(groups[1].cols.map((c) => c.def.id)).toContain("created");
		expect(groups[1].cols.map((c) => c.def.id)).not.toContain("aliases");
	});
});

describe("a view's own columns", () => {
	const base: ViewDef = { ...emptyView(["task"]), columns: [NAME_COLUMN, { kind: "formula", id: "late", formula: "1", label: "Late" }] };

	it("get ids from their labels that clash with nothing the view has or could show", () => {
		expect(ownColumnId("Late", base, ctx)).toBe("late_2");
		expect(ownColumnId("Due", base, ctx)).toBe("due_2");
		expect(ownColumnId("Status", base, ctx)).toBe("status_2");
		expect(ownColumnId("Days left", base, ctx)).toBe("days_left");
	});

	it("are put in place of the one with their id, or added at the end", () => {
		const changed = putColumn(base, { kind: "formula", id: "late", formula: "2", label: "Late" });
		expect(changed.columns.map((c) => c.id)).toEqual(["name", "late"]);
		expect(changed.columns[1]).toMatchObject({ formula: "2" });
		expect(putColumn(base, { kind: "formula", id: "more", formula: "3" }).columns.map((c) => c.id)).toEqual(["name", "late", "more"]);
	});
});

describe("column widths", () => {
	const cols = [
		{ id: "name", kind: "text" as const },
		{ id: "due", kind: "date" as const },
		{ id: "done", kind: "number" as const, def: { kind: "rollup" as const, id: "done", rollup: { via: "in:task.project", agg: "percent-done" as const } } },
	];
	const base: ViewDef = { ...emptyView(["task"]), widths: { due: 150 } };

	it("are the view's, else a default for what the column shows; fixed unless the view fills the window", () => {
		expect(columnWidths(base, cols, 2000)).toEqual({ name: 240, due: 150, done: 150 });
		const filled = columnWidths({ ...base, fill: [FILL_ALL] }, cols, 1080);
		expect(filled.name + filled.due + filled.done).toBe(1080);
		expect(filled.name).toBeGreaterThan(240);
		// One column filling spare width: only it stretches.
		const one = columnWidths({ ...base, fill: ["due"] }, cols, 1080);
		expect(one).toEqual({ name: 240, due: 1080 - 240 - 150, done: 150 });
		// No room to spare: everything keeps its width.
		expect(columnWidths({ ...base, fill: ["due"] }, cols, 300)).toEqual({ name: 240, due: 150, done: 150 });
	});
});
