import { describe, expect, it } from "vitest";
import { moveRule, newHighlightRule, rowHighlightColor, ruleLook, styleText } from "../src/model/highlights";
import { emptyView, ROW_TARGET, type ResultRow, type ViewDef } from "../src/model/views";

describe("conditional formatting rules", () => {
	it("start with sensible defaults for each kind", () => {
		expect(newHighlightRule("highlight")).toEqual({ target: ROW_TARGET, when: { mode: "all", items: [] }, style: { fill: "yellow" } });
		expect(newHighlightRule("bar", "estimate")).toMatchObject({ kind: "bar", target: "estimate", bar: { color: "blue" } });
		expect(newHighlightRule("scale", "due")).toMatchObject({ kind: "scale", target: "due", scale: { colors: ["red", "yellow", "green"] } });
	});

	it("say what they do in words", () => {
		const label = (id: string) => ({ due: "Due", estimate: "Estimate" })[id] ?? id;
		expect(styleText({ fill: "red", text: "blue", bold: true, strike: true, icon: "flag" })).toBe("red fill, blue text, bold, struck through, icon");
		expect(styleText({})).toBe("no style");
		expect(ruleLook(newHighlightRule("highlight"), label)).toBe("Row: yellow fill");
		expect(ruleLook({ ...newHighlightRule("highlight", "due"), style: { text: "red", italic: true } }, label)).toBe("Due: red text, italic");
		expect(ruleLook(newHighlightRule("bar", "estimate"), label)).toBe("Data bar on Estimate");
		expect(ruleLook(newHighlightRule("scale", "due"), label)).toBe("Colour scale on Due");
	});

	it("give a record the colour of its row highlight, and move in priority", () => {
		const def: ViewDef = { ...emptyView(["task"]), highlight: [{ ...newHighlightRule("highlight"), style: { text: "red" } }, newHighlightRule("highlight")] };
		const row = (hl?: Record<string, number>) => ({ row: {}, cells: {}, ...(hl ? { hl } : {}) }) as unknown as ResultRow;
		expect(rowHighlightColor(def, row({ row: 0 }))).toBe("red");
		expect(rowHighlightColor(def, row({ row: 1 }))).toBe("yellow");
		expect(rowHighlightColor(def, row({ due: 1 }))).toBeNull();
		expect(rowHighlightColor(def, row())).toBeNull();
		const [a, b] = def.highlight;
		expect(moveRule([a, b], 1, 0)).toEqual([b, a]);
	});
});
