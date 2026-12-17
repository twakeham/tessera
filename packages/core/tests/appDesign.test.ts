import { describe, expect, it } from "vitest";
import { designChanges, designIssues, keyFromName, linksTo, moveItem, newGroup, newType, publishEffects, renameGroupKey, renameTypeKey, type AppDefinition, type AppDesign, type DesignRecord } from "../src/model/appDesign";
import type { EntityTypeDef, FieldDef, GroupDef } from "../src/model/types";

const f = (key: string, label: string, kind: FieldDef["kind"], extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind, ...extra });
const type = (key: string, name: string, group: string, fields: FieldDef[] = []): EntityTypeDef => ({ key, name, plural: `${name}s`, icon: "x", color: "#000000", group, fields, builtIn: false });
const group = (key: string, name: string, statuses = ["todo", "done"]): GroupDef => ({ key, name, icon: "x", statuses });

const def = (groups: GroupDef[], types: EntityTypeDef[]): AppDefinition => ({ groups, types, workflows: [], layoutComponents: [], views: [], dashboards: [] });
const design = (d: AppDefinition, name = "Work"): AppDesign => ({ name, icon: "box", color: null, definition: d });
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

const TASK = type("task", "Task", "work", [f("priority", "Priority", "select", { options: ["Low", "High"] }), f("estimate", "Estimate", "number"), f("notes", "Notes", "textarea")]);
const RISK = type("risk", "Risk", "work");
const PUBLISHED = def([group("work", "Work")], [TASK, RISK]);

describe("designChanges", () => {
	it("lists nothing when the draft is what's published", () => {
		expect(designChanges(design(PUBLISHED), design(clone(PUBLISHED)))).toEqual([]);
	});

	it("describes settings, groups, types and fields in words", () => {
		const d = clone(PUBLISHED);
		d.groups.push(group("admin", "Admin"));
		d.types = [d.types[0]];
		d.types[0].fields = [d.types[0].fields[1], { ...d.types[0].fields[0], options: ["Low", "Medium", "High"] }, f("effort", "Effort", "number")];
		expect(designChanges(design(PUBLISHED), { ...design(d, "Delivery"), color: "#ff0000" })).toEqual([
			"Renamed the app to “Delivery”",
			"Changed the app's colour",
			"Added group Admin",
			"Changed Tasks: added Effort; removed Notes; changed Priority; reordered its fields",
			"Deleted type Risk",
		]);
	});

	it("notices reordering", () => {
		const d = clone(PUBLISHED);
		d.types.reverse();
		expect(designChanges(design(PUBLISHED), design(d))).toEqual(["Reordered the types"]);
	});
});

describe("designIssues", () => {
	it("finds nothing wrong with a sound design", () => {
		expect(designIssues(design(PUBLISHED))).toEqual([]);
	});

	it("locates problems with the app, its groups and its types", () => {
		const d = clone(PUBLISHED);
		d.groups.push({ ...group("work", "Work again"), statuses: [] });
		d.types.push(type("task", "Task again", "work"));
		d.types[1].group = "nowhere";
		const issues = designIssues(design(d, " "));
		expect(issues).toContainEqual({ at: "app:name", message: "Give the app a name." });
		expect(issues).toContainEqual({ at: "group:work:key", message: `Work again: A group with the key "work" already exists.` });
		expect(issues).toContainEqual({ at: "group:work:statuses", message: "Work again: A group needs at least one status." });
		expect(issues).toContainEqual({ at: "type:task:key", message: `Task again: A type with the key "task" already exists.` });
		expect(issues).toContainEqual({ at: "type:risk:group", message: "Risk: Choose a group." });
	});
});

describe("publishEffects", () => {
	const rec = (id: string, t: string, fields: Record<string, unknown> = {}, status: string | null = "todo"): DesignRecord => ({ id, type: t, status, tags: [], fields });
	const RECORDS = [rec("r1", "task", { priority: "High", notes: "x" }), rec("r2", "task", { priority: "Low" }), rec("r3", "task", { estimate: 3 }), rec("r4", "risk"), rec("r5", "risk")];

	it("says what happens to records, and only for what changed", () => {
		expect(publishEffects(PUBLISHED, clone(PUBLISHED), RECORDS)).toEqual([]);

		const d = clone(PUBLISHED);
		d.types = [d.types[0]];
		d.types[0].fields = [{ ...d.types[0].fields[0], options: ["Low"] }, f("estimate", "Estimate", "text")];
		expect(publishEffects(PUBLISHED, d, RECORDS)).toEqual([
			{ severity: "info", message: "Removing Notes hides its values on 1 task. They're kept, and come back if it's added again." },
			{ severity: "warning", message: "Priority: 1 task has a value that no longer fits. It shows as a problem until changed." },
			{ severity: "danger", message: "Deleting Risks also deletes its 2 records." },
		]);
	});

	it("counts records whose status was removed", () => {
		const d = clone(PUBLISHED);
		d.groups[0].statuses = ["doing", "done"];
		expect(publishEffects(PUBLISHED, d, RECORDS)).toEqual([
			{ severity: "warning", message: "Status: 3 tasks have a status that's no longer one of theirs. They show as a problem until changed." },
			{ severity: "warning", message: "Status: 2 risks have a status that's no longer one of theirs. They show as a problem until changed." },
		]);
	});
});

describe("newGroup", () => {
	it("makes a key from the name that no group has", () => {
		expect(newGroup("Work", PUBLISHED.groups)).toMatchObject({ key: "work_2", name: "Work", statuses: ["draft", "active", "done"] });
	});
});

describe("types", () => {
	it("makes a new type with a unique key, a plural and a colour", () => {
		expect(newType("Task", "work", PUBLISHED.types)).toMatchObject({ key: "task_2", name: "Task", plural: "Tasks", group: "work", fields: [] });
		expect(newType("Story", "work", []).plural).toBe("Stories");
	});

	it("changes a type's key everywhere the definition refers to it", () => {
		const d = clone(PUBLISHED);
		d.types.push(type("note", "Note", "work", [f("about", "About", "relation", { targets: ["task", "risk"] }), f("n", "N", "rollup", { rollup: { via: "in:task.parent", agg: "count" } })]));
		const out = renameTypeKey(d, "task", "job");
		expect(out.types.map((t) => t.key)).toEqual(["job", "risk", "note"]);
		expect(out.types[2].fields[0].targets).toEqual(["job", "risk"]);
		expect(out.types[2].fields[1].rollup?.via).toBe("in:job.parent");
	});

	it("lists the relations that link to a type by name", () => {
		const d = clone(PUBLISHED);
		d.types.push(type("note", "Note", "work", [f("about", "About", "relation", { targets: ["task"] }), f("any", "Any", "relation", { targets: ["*"] })]));
		expect(linksTo(d, "task")).toEqual(["Notes › About"]);
		expect(linksTo(d, "risk")).toEqual([]);
	});

	it("moves items in a list", () => {
		expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
		expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
	});
});

describe("renameGroupKey", () => {
	it("moves the group's types and the relations that target it", () => {
		const d = clone(PUBLISHED);
		d.types.push(type("note", "Note", "other", [f("about", "About", "relation", { targets: ["@work", "task"] })]));
		const out = renameGroupKey(d, "work", "delivery");
		expect(out.groups.map((g) => g.key)).toEqual(["delivery"]);
		expect(out.types.map((t) => t.group)).toEqual(["delivery", "delivery", "other"]);
		expect(out.types[2].fields[0].targets).toEqual(["@delivery", "task"]);
	});

	it("makes keys from names, unique among the others", () => {
		expect(keyFromName("Admin team", "new_group", ["work"])).toBe("admin_team");
		expect(keyFromName("Work", "new_group", ["work"])).toBe("work_2");
		expect(keyFromName("!!", "new_group", [])).toBe("new_group");
	});
});
