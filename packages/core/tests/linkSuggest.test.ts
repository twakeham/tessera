import { describe, expect, it } from "vitest";
import { atQuery } from "../src/model/linkSuggest";

describe("atQuery", () => {
	it("finds an @ at the start of a word, with what follows", () => {
		expect(atQuery("Met @")).toEqual({ start: 4, query: "" });
		expect(atQuery("@Ele")).toEqual({ start: 0, query: "Ele" });
		expect(atQuery("Met (@Elena Ro")).toEqual({ start: 5, query: "Elena Ro" });
		expect(atQuery("“@npc: Captain Vex")).toEqual({ start: 1, query: "npc: Captain Vex" });
	});

	it("ignores an @ inside a word or followed by a space", () => {
		expect(atQuery("mail ada@example.com")).toBeNull();
		expect(atQuery("see you @ home")).toBeNull();
		expect(atQuery("no at sign")).toBeNull();
	});

	it("ends once the text carries on as a sentence", () => {
		expect(atQuery("@Elena. Then")).toBeNull();
		expect(atQuery("@Elena  ")).toBeNull();
		expect(atQuery("@one two three four five")).toBeNull();
		expect(atQuery("@npc: one two three four")).not.toBeNull();
		expect(atQuery("@x [[Link")).toBeNull();
		expect(atQuery(`@${"a".repeat(61)}`)).toBeNull();
	});

	it("uses the last @ on the line", () => {
		expect(atQuery("@Elena met @Ra")).toEqual({ start: 11, query: "Ra" });
	});
});
