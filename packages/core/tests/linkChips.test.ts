import { describe, expect, it } from "vitest";
import { findLinks } from "../src/model/linkChips";

const shown = (text: string) => findLinks(text).map((l) => ({ link: l.linktext, text: text.slice(l.textFrom, l.textTo), whole: text.slice(l.from, l.to) }));

describe("findLinks", () => {
	it("finds wikilinks, with display text and headings", () => {
		expect(shown("Met [[Elena Rossi]] and [[Rachel Kim|Rachel]] about [[Customer Portal#Risks]].")).toEqual([
			{ link: "Elena Rossi", text: "Elena Rossi", whole: "[[Elena Rossi]]" },
			{ link: "Rachel Kim", text: "Rachel", whole: "[[Rachel Kim|Rachel]]" },
			{ link: "Customer Portal#Risks", text: "Customer Portal#Risks", whole: "[[Customer Portal#Risks]]" },
		]);
	});

	it("finds Markdown links to notes, decoding them, and leaves out web links", () => {
		expect(shown("See [Elena](Elena%20Rossi.md), [the portal](<Projects/Customer Portal.md>) and [site](https://example.com).")).toEqual([
			{ link: "Elena Rossi.md", text: "Elena", whole: "[Elena](Elena%20Rossi.md)" },
			{ link: "Projects/Customer Portal.md", text: "the portal", whole: "[the portal](<Projects/Customer Portal.md>)" },
		]);
	});

	it("leaves out embeds and empty links", () => {
		expect(shown("![[Map.png]] ![alt](Elena%20Rossi.md) [[ ]] [[Elena Rossi|]] [](Elena.md) [[Kept]]").map((l) => l.link)).toEqual(["Kept"]);
	});

	it("gives document positions from an offset, in order", () => {
		const links = findLinks("[a](A.md) then [[B]]", 100);
		expect(links.map((l) => [l.from, l.to, l.textFrom, l.textTo])).toEqual([
			[100, 109, 101, 102],
			[115, 120, 117, 118],
		]);
	});
});
