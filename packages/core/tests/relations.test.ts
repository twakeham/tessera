import { describe, expect, it } from "vitest";
import { urlHref } from "../src/model/card";
import { CRM_PACK, STARTER_PACK } from "../src/model/packs";
import { addLink, extractEdges, groupRelations, removeLink, type Edge } from "../src/model/relations";
import type { EntityTypeDef } from "../src/model/types";

const TYPES = [...STARTER_PACK.types, ...CRM_PACK.types];
const T = (key: string) => TYPES.find((t) => t.key === key)!;
const typeName = (k: string) => TYPES.find((t) => t.key === k)?.name ?? k;

/** Fake vault: link path -> file path */
const files: Record<string, string> = {
	Acme: "Orgs/Acme.md",
	Globex: "Orgs/Globex.md",
	London: "Places/London.md",
	Ada: "People/Ada.md",
	Grace: "People/Grace.md",
	Alan: "People/Alan.md",
	Apollo: "Projects/Apollo.md",
	Kickoff: "Notes/Kickoff.md",
	Lore: "Notes/Lore.md",
};
const resolve = (p: string) => files[p] ?? null;
const edgesOf = (path: string, type: string | EntityTypeDef, fm: Record<string, unknown>): Edge[] =>
	extractEdges(path, typeof type === "string" ? T(type) : type, fm, resolve);
const order = (type: string) => T(type).fields.map((f) => f.key);

const adaEdges = edgesOf(files.Ada, "person", {
	works_for: "[[Acme]]",
	based_in: "[[London|the city]]",
	knows: ["[[Grace|mentor]]", "[[Alan]]", "[[Nobody|friend]]"],
	related: ["[[Lore]]"],
	role: "[[Acme]]", // not a relation field
});

describe("extractEdges", () => {
	it("extracts relation fields, labelled entries, related and unresolved links", () => {
		expect(adaEdges.map((e) => [e.fieldKey, e.linktext, e.target, e.label ?? null])).toEqual([
			["works_for", "Acme", files.Acme, null],
			["based_in", "London", files.London, null],
			["knows", "Grace", files.Grace, "mentor"],
			["knows", "Alan", files.Alan, null],
			["knows", "Nobody", null, "friend"],
			["related", "Lore", files.Lore, null],
		]);
		expect(adaEdges[0]).toMatchObject({ inverse: "People", symmetric: false, sourceType: "person", targets: ["organisation"] });
		expect(adaEdges[5]).toMatchObject({ related: true, symmetric: true, fieldLabel: "Related" });
	});

	it("skips self links and junk values, reads legacy labelled objects", () => {
		expect(edgesOf(files.Ada, "person", { works_for: "[[Ada]]", knows: [null, 3, ""] })).toEqual([]);
		const legacy = edgesOf(files.Ada, "person", { knows: [{ target: "[[Grace]]", label: "mentor" }] });
		expect(legacy.map((e) => [e.target, e.label])).toEqual([[files.Grace, "mentor"]]);
	});
});

describe("groupRelations", () => {
	it("groups outgoing links by field label and labelled links by label, in field order", () => {
		const groups = groupRelations(files.Ada, adaEdges, [], { fieldOrder: order("person") });
		expect(groups.map((g) => [g.title, g.direction, g.fieldKey, g.items.map((i) => i.path ?? `?${i.linktext}`)])).toEqual([
			["Works for", "out", "works_for", [files.Acme]],
			["Based in", "out", "based_in", [files.London]],
			["Friend", "out", "knows", ["?Nobody"]],
			["Knows", "out", "knows", [files.Alan]],
			["Mentor", "out", "knows", [files.Grace]],
			["Related", "both", "related", [files.Lore]],
		]);
	});

	it("computes inverse groups on the target, merged across sources", () => {
		const grace = edgesOf(files.Grace, "person", { works_for: "[[Acme]]" });
		const incoming = [...adaEdges, ...grace].filter((e) => e.target === files.Acme);
		const groups = groupRelations(files.Acme, [], incoming, { typeName });
		expect(groups).toHaveLength(1);
		expect(groups[0]).toMatchObject({ title: "People", direction: "in" });
		expect(groups[0].items.map((i) => i.path)).toEqual([files.Ada, files.Grace]);
	});

	it("names inverse-less incoming groups after the field and source type", () => {
		const noInverse: EntityTypeDef = { ...T("note"), fields: [{ key: "attendee", label: "Attendee", kind: "relation", targets: ["person"] }] };
		const e = edgesOf(files.Kickoff, noInverse, { attendee: "[[Ada]]" });
		expect(groupRelations(files.Ada, [], e, { typeName }).map((g) => g.title)).toEqual(["Attendee (from Note)"]);
		expect(groupRelations(files.Ada, [], e).map((g) => g.title)).toEqual(["Attendee (from note)"]);
	});

	it("shows labelled incoming links as '<Label> of' and related links both ways", () => {
		const toGrace = adaEdges.filter((e) => e.target === files.Grace);
		expect(groupRelations(files.Grace, [], toGrace).map((g) => [g.title, g.direction])).toEqual([["Mentor of", "in"]]);
		const toAlan = adaEdges.filter((e) => e.target === files.Alan);
		expect(groupRelations(files.Alan, [], toAlan, { typeName }).map((g) => g.title)).toEqual(["Known by"]);
		const lore = groupRelations(files.Lore, [], adaEdges.filter((e) => e.target === files.Lore));
		expect(lore[0]).toMatchObject({ title: "Related", direction: "both" });
		expect(lore[0].fieldKey).toBeUndefined();
	});

	it("merges symmetric relations from both directions without duplicates", () => {
		const partner: EntityTypeDef = { ...T("organisation"), fields: [{ key: "partners", label: "Partners", kind: "relation", targets: ["organisation"], multiple: true, symmetric: true }] };
		const acme = edgesOf(files.Acme, partner, { partners: ["[[Globex]]"] });
		const globex = edgesOf(files.Globex, partner, { partners: ["[[Acme]]"] });
		const groups = groupRelations(files.Acme, acme, globex.filter((e) => e.target === files.Acme));
		expect(groups).toHaveLength(1);
		expect(groups[0]).toMatchObject({ title: "Partners", direction: "both", fieldKey: "partners" });
		expect(groups[0].items.map((i) => i.path)).toEqual([files.Globex]);
	});

	it("puts outgoing groups first, then incoming, then related", () => {
		const incoming = edgesOf(files.Apollo, "project", { owner: "[[Ada]]" });
		const titles = groupRelations(files.Ada, adaEdges, incoming, { fieldOrder: order("person"), typeName }).map((g) => g.title);
		expect(titles).toEqual(["Works for", "Based in", "Friend", "Knows", "Mentor", "Owns projects", "Related"]);
	});
});

describe("addLink / removeLink", () => {
	it("turns url values into links", () => {
		expect(urlHref("https://acme.example")).toBe("https://acme.example");
		expect(urlHref("ada@example.com")).toBe("mailto:ada@example.com");
		expect(urlHref("acme.example/about")).toBe("https://acme.example/about");
		expect(urlHref("not a link")).toBeUndefined();
		expect(urlHref("")).toBeUndefined();
	});

	it("appends to lists without duplicates and replaces single values", () => {
		expect(addLink(["rec_a"], "rec_b", { multiple: true })).toEqual(["rec_a", "rec_b"]);
		expect(addLink(["rec_a"], "rec_a", { multiple: true })).toEqual(["rec_a"]);
		expect(addLink(null, "rec_b", { multiple: true })).toEqual(["rec_b"]);
		expect(addLink("rec_a", "rec_b", { multiple: false })).toBe("rec_b");
		// re-linking a single link to the record it already has changes nothing, whatever form it was written in
		expect(addLink("[[rec_b]]", "rec_b", { multiple: false })).toBe("[[rec_b]]");
		expect(addLink({ id: "rec_b", label: "boss" }, "rec_b", { multiple: false, labelled: true, label: "peer" })).toEqual({ id: "rec_b", label: "peer" });
		expect(addLink([], "rec_b", { multiple: true, labelled: true, label: "mentor" })).toEqual([{ id: "rec_b", label: "mentor" }]);
		expect(addLink([], "rec_b", { multiple: true, labelled: true })).toEqual(["rec_b"]);
		// links written by the plugin count as duplicates too
		expect(addLink(["[[rec_a]]"], "rec_a", { multiple: true })).toEqual(["[[rec_a]]"]);
	});

	it("allows the same target with different labels but not the same label twice", () => {
		const mentor = { id: "rec_b", label: "mentor" };
		expect(addLink([mentor], "rec_b", { multiple: true, labelled: true, label: "friend" })).toEqual([mentor, { id: "rec_b", label: "friend" }]);
		expect(addLink([mentor], "rec_b", { multiple: true, labelled: true, label: "mentor" })).toEqual([mentor]);
	});

	it("removes matching links from lists, labelled lists and single values", () => {
		const isB = (p: string) => p === "rec_b";
		expect(removeLink(["rec_a", "rec_b"], isB)).toEqual(["rec_a"]);
		expect(removeLink([{ id: "rec_b", label: "mentor" }, { id: "rec_a", label: "friend" }], isB)).toEqual([{ id: "rec_a", label: "friend" }]);
		expect(removeLink("rec_b", isB)).toBeNull();
		expect(removeLink("rec_a", isB)).toBe("rec_a");
		// and the plugin's forms
		expect(removeLink(["[[rec_b|mentor]]", "[[rec_a|friend]]"], isB)).toEqual(["[[rec_a|friend]]"]);
		expect(removeLink([{ target: "[[rec_b]]", label: "x" }, { target: "[[rec_a]]" }], isB)).toEqual([{ target: "[[rec_a]]" }]);
	});
});
