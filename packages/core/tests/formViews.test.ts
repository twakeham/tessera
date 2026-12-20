import { describe, expect, it } from "vitest";
import { allowedIn, newViewId, normaliseLayout, type FormLayout, type LayoutView } from "../src/model/formLayout";
import { linkedChoices } from "../src/model/formViews";
import { clipOfNode, clipSummary, placeNode } from "../src/model/layoutClipboard";
import { STARTER_PACK } from "../src/model/packs";
import { emptyView, THIS_NOTE } from "../src/model/views";

const TYPES = STARTER_PACK.types;
const T = (key: string) => TYPES.find((t) => t.key === key)!;
const part = (id: string, extra: Partial<LayoutView> = {}): LayoutView => ({ kind: "view", id, def: emptyView(["note"]), ...extra });

describe("view parts on forms", () => {
	it("are read from layouts wherever a frame can go, and dropped elsewhere or without an id", () => {
		const raw = {
			items: [
				{ kind: "view", id: "notes", caption: " Notes ", def: { types: ["note"], columns: ["name"] }, height: "tall", toolbar: false, when: { all: [{ field: "status", op: "any-of", value: ["active"] }] } },
				{ kind: "frame", items: [{ kind: "view", id: "inside", def: { types: ["note"] } }] },
				{ kind: "view", def: { types: ["note"] } },
				{ kind: "view", id: "x", def: "nonsense" },
				{ kind: "columns", columns: [[{ kind: "view", id: "col", def: { types: ["note"] }, height: "medium" }], []] },
			],
		};
		const l = normaliseLayout(raw)!;
		expect(l.items.map((n) => n.kind)).toEqual(["view", "frame", "columns"]);
		const v = l.items[0] as LayoutView;
		expect(v).toMatchObject({ id: "notes", caption: "Notes", height: "tall", toolbar: false, when: { all: [{ field: "status", op: "any-of", value: ["active"] }] } });
		expect(v.def.types).toEqual(["note"]);
		expect(l.items[1]).toMatchObject({ kind: "frame", items: [] });
		expect(l.items[2]).toMatchObject({ kind: "columns", columns: [[{ kind: "view", id: "col" }], []] });
		expect((l.items[2] as { columns: LayoutView[][] }).columns[0][0].height).toBeUndefined();
		expect(allowedIn("tab", part("a"))).toBe(true);
		expect(allowedIn("frame", part("a"))).toBe(false);
	});

	it("get ids unique in the layout, also when pasted or duplicated", () => {
		const layout: FormLayout = { items: [part("view1"), part("view3")] };
		expect(newViewId(layout)).toBe("view2");
		expect(newViewId(null)).toBe("view1");
		const copy = placeNode(layout, { at: [] }, 2, part("view1"), [])!;
		expect(copy.layout.items.map((n) => (n as LayoutView).id)).toEqual(["view1", "view3", "view2"]);
		const fresh = placeNode(layout, { at: [] }, 0, part("mine"), [])!;
		expect((fresh.layout.items[0] as LayoutView).id).toBe("mine");
		expect(clipSummary(clipOfNode(part("a", { caption: "Notes" }), T("project")))).toBe("View “Notes”");
	});

	it("start from the records linked to this one, either way", () => {
		const choices = linkedChoices(T("project"), TYPES);
		expect(choices.map((c) => c.label)).toEqual([
			"Projects whose Parent project is this record",
			"Notes whose Project is this record",
			"People in this record's Owner",
			"People in this record's Team",
			"Organisations in this record's Client",
			"Projects in this record's Parent project",
		]);
		const notes = choices[1];
		expect(notes.def.types).toEqual(["note"]);
		expect(notes.def.filters).toEqual({ mode: "all", items: [{ field: "project", op: "links-any", value: [THIS_NOTE] }] });
		// The column that's always this record isn't shown.
		expect(notes.def.columns.some((c) => c.id === "project")).toBe(false);
		expect(choices[3].def.filters.items[0]).toEqual({ field: "in:project.team", op: "links-any", value: [THIS_NOTE] });
	});
});
