import { describe, expect, it } from "vitest";
import { subtitleOf, valueDisplay } from "../src/model/card";
import { isoDateAdapter } from "../src/model/dates";
import { buildFrontmatter, defaultFieldValue, fieldDisplay, fromFormFields, mergeFrontmatter, toFormFields, toYamlValue } from "../src/model/frontmatter";
import { asArray, parseLabelledEntry, parseLink, toLabelledRef, toLinkRef } from "../src/model/links";
import { CRM_PACK, STARTER_PACK, installPack, parsePack } from "../src/model/packs";
import { propertyTypeFor, propertyTypes } from "../src/model/propertyTypes";
import { DEFAULT_FOLDER_PATTERN, effectiveFolderPattern, expandFolderPattern, joinPath, resolveEntityFolder, sanitizeFileName, uniquePath, unknownPlaceholders } from "../src/model/paths";
import { findTypeByPrefix, parseTypedQuery } from "../src/model/search";
import { defaultSettings, isPristine, mergeSettings } from "../src/model/settings";
import { defaultTemplate, renderTemplate } from "../src/model/templates";
import {
	COMMON_KEYS,
	cloneGroup,
	cloneType,
	statusesFor,
	toKey,
	typeExplicitlyTargeted,
	typeMatchesTarget,
	type EntityTypeDef,
	type GroupDef,
} from "../src/model/types";
import { typeIssues, validateType } from "../src/model/validation";

const STARTER = STARTER_PACK.types;
const GROUPS = STARTER_PACK.groups!;
const T = (key: string) => STARTER.find((t) => t.key === key)!;
const ctx = (types = STARTER, groups = GROUPS) => ({ typeKeys: types.map((t) => t.key), groupKeys: groups.map((g) => g.key) });

describe("packs", () => {
	for (const pack of [STARTER_PACK, CRM_PACK]) {
		it(`${pack.name}: every type is valid and references only known types and groups`, () => {
			for (const t of pack.types) expect(validateType(t, ctx(pack.types, pack.groups)), t.key).toEqual([]);
		});
		it(`${pack.name}: unique keys and every relation has an inverse`, () => {
			const keys = pack.types.map((t) => t.key);
			expect(new Set(keys).size).toBe(keys.length);
			for (const t of pack.types)
				for (const f of t.fields.filter((f) => f.kind === "relation")) expect(f.inverse, `${t.key}.${f.key}`).toBeTruthy();
		});
	}

	it("starter pack has the agreed types and groups", () => {
		expect(STARTER.map((t) => t.key)).toEqual(["person", "organisation", "place", "project", "note"]);
		expect(GROUPS.map((g) => g.key)).toEqual(["directory", "work"]);
		expect(T("note").folderMode).toBe("parent");
		expect(T("project").folderMode).toBe("own");
	});

	it("parses packs, single types and type lists", () => {
		expect(parsePack(JSON.stringify(CRM_PACK))).toMatchObject({ ok: true, pack: { id: "crm-basic" } });
		const one = parsePack(JSON.stringify(T("place")));
		expect(one.ok && one.pack.types.map((t) => t.key)).toEqual(["place"]);
		expect(parsePack(JSON.stringify([T("place"), T("note")])).ok).toBe(true);
	});

	it("rejects bad pack input", () => {
		expect(parsePack("  ")).toEqual({ ok: false, error: "Paste a type pack (JSON) first." });
		expect(parsePack("{nope")).toMatchObject({ ok: false, error: expect.stringMatching(/Not valid JSON/) });
		expect(parsePack("{}")).toMatchObject({ ok: false });
		expect(parsePack(JSON.stringify({ types: [] }))).toMatchObject({ ok: false, error: "The pack has no types." });
		expect(parsePack(JSON.stringify({ types: [{ name: "X" }] }))).toMatchObject({ ok: false, error: expect.stringMatching(/no field list/) });
		expect(parsePack(JSON.stringify({ types: [{ name: "X", fields: [{ key: "a", label: "A", kind: "colour" }] }] }))).toMatchObject({
			ok: false,
			error: expect.stringMatching(/unknown kind "colour"/),
		});
	});

	it("installs a pack, adding groups and renaming clashing keys (and targets that point at them)", () => {
		const pack = parsePack(JSON.stringify({ types: [{ ...T("person"), fields: [...T("person").fields] }, T("note")], groups: [{ key: "new", name: "New", root: "Old/Root" }] }));
		if (!pack.ok) throw new Error(pack.error);
		pack.pack.types[0].group = "new";
		const res = installPack(pack.pack, GROUPS, STARTER);
		expect(res.renamed).toEqual({ person: "person_2", note: "note_2" });
		expect(res.addedGroups).toEqual(["new"]);
		expect(res.groups.find((g) => g.key === "new")).toEqual({ key: "new", name: "New", icon: "folder", statuses: ["draft", "active", "done"] });
		const person2 = res.types.find((t) => t.key === "person_2")!;
		expect(person2.group).toBe("new");
		expect(person2.fields.find((f) => f.key === "knows")?.targets).toEqual(["person_2"]);
		expect(person2.fields.find((f) => f.key === "works_for")?.targets).toEqual(["organisation"]);
		expect(res.types).toHaveLength(STARTER.length + 2);
		// the inputs aren't modified
		expect(STARTER).toHaveLength(5);
	});

	it("installs the CRM pack alongside the starter pack without clashes", () => {
		const res = installPack(CRM_PACK, GROUPS, STARTER);
		expect(res.renamed).toEqual({});
		expect(res.added).toEqual(["contact", "company", "deal"]);
		expect(res.types.find((t) => t.key === "deal")?.pack).toBe("crm-basic");
		for (const t of res.types) expect(validateType(t, ctx(res.types, res.groups)), t.key).toEqual([]);
	});
});

describe("types", () => {
	it("matches relation targets, including groups", () => {
		expect(typeMatchesTarget(T("person"), ["person"])).toBe(true);
		expect(typeMatchesTarget(T("person"), ["place"])).toBe(false);
		expect(typeMatchesTarget(T("person"), ["*"])).toBe(true);
		expect(typeMatchesTarget(T("person"), ["@directory"])).toBe(true);
		expect(typeMatchesTarget(T("note"), ["@directory"])).toBe(false);
		expect(typeMatchesTarget(T("note"), undefined)).toBe(true);
		expect(typeExplicitlyTargeted(T("note"), ["*"])).toBe(false);
		expect(typeExplicitlyTargeted(T("note"), ["@work"])).toBe(true);
	});

	it("derives keys from labels", () => {
		expect(toKey("Home Port")).toBe("home_port");
		expect(toKey("  Ship's Captain! ")).toBe("ship_s_captain");
		expect(toKey("1st mate")).toBe("_1st_mate");
	});

	it("uses type statuses, then group statuses", () => {
		expect(statusesFor(T("person"), GROUPS)).toEqual(["draft", "active", "archived"]);
		expect(statusesFor(T("note"), GROUPS)).toEqual(["idea", "active", "on-hold", "done"]);
		expect(statusesFor({ ...T("note"), statuses: ["open", "closed"] }, GROUPS)).toEqual(["open", "closed"]);
		expect(statusesFor({ ...T("note"), group: "gone" }, GROUPS)).toEqual(["draft", "active", "done"]);
	});

	it("drops legacy per-type folders and per-group roots when cloning", () => {
		expect(cloneType({ ...T("person"), folder: "Humans" } as EntityTypeDef)).not.toHaveProperty("folder");
		expect(cloneGroup({ ...GROUPS[0], root: "X" } as GroupDef)).not.toHaveProperty("root");
	});
});

describe("validation", () => {
	const at = (t: EntityTypeDef, extra: Partial<ReturnType<typeof ctx>> & { isNew?: boolean } = {}) =>
		typeIssues(t, { ...ctx(), ...extra }).map((i) => `${i.at}: ${i.message}`);

	it("flags bad keys, names, groups and duplicates", () => {
		const bad: EntityTypeDef = {
			...T("place"),
			key: "Ship",
			name: " ",
			group: "nowhere",
			fields: [
				{ key: "status", label: "Status", kind: "text" },
				{ key: "entity", label: "Entity", kind: "text" },
				{ key: "captain", label: "Captain", kind: "relation", targets: ["pirate", "@crew", "*"] },
				{ key: "captain", label: "Dup", kind: "select" },
				{ key: "", label: "", kind: "text" },
			],
			parentFields: [],
			card: {},
		};
		const out = at(bad).join("\n");
		expect(out).toMatch(/key: Type key "Ship"/);
		expect(out).toMatch(/name: Type name is required/);
		expect(out).toMatch(/group: Choose a group/);
		expect(out).toMatch(/field:0:key: Field key "status" is reserved/);
		expect(out).toMatch(/field:1:key: Field key "entity" is reserved/);
		expect(out).toMatch(/field:2:targets: .*unknown type "pirate"/);
		expect(out).toMatch(/field:2:targets: .*unknown group "crew"/);
		expect(out).toMatch(/field:3:key: Duplicate field key "captain"/);
		expect(out).toMatch(/field:3:options: Choice field "captain" needs at least one option/);
		expect(out).toMatch(/field:4:key: Give this field a label/);
	});

	it("rejects a taken key only for new types", () => {
		expect(at(T("place"), { isNew: true })).toContain('key: A type with the key "place" already exists.');
		expect(at(T("place"))).toEqual([]);
	});

	it("checks placeholders in a folder exception", () => {
		expect(at({ ...T("place"), folderPattern: "X/{entity}" })).toEqual([]);
		expect(at({ ...T("place"), folderPattern: "X/{type}/{name}" })).toEqual(["folderPattern: Unknown placeholders in the folder: {type}, {name}. Use {group} or {entity}."]);
	});

	it("checks defaults", () => {
		const t: EntityTypeDef = {
			...T("place"),
			fields: [
				{ key: "a", label: "A", kind: "select", options: ["x"], default: "y" },
				{ key: "b", label: "B", kind: "multiselect", options: ["x"], default: ["x", "z"] },
				{ key: "c", label: "C", kind: "number", default: "lots" },
				{ key: "d", label: "D", kind: "select", options: ["x"], default: "x" },
				{ key: "e", label: "E", kind: "date", default: "next week" },
				{ key: "f", label: "F", kind: "date", default: "2026-10-28" },
			],
			parentFields: [],
			card: {},
		};
		expect(at(t)).toEqual([
			'field:0:default: Default "y" isn\'t one of the options.',
			'field:1:default: Default "z" isn\'t one of the options.',
			'field:2:default: Default "lots" isn\'t a number.',
			'field:4:default: Default "next week" isn\'t a date. Use YYYY-MM-DD.',
		]);
	});

	it("checks parent fields and the subtitle", () => {
		const t: EntityTypeDef = {
			...T("place"),
			parentFields: ["kind", "missing"],
			card: { subtitle: ["part_of", "nope"] },
		};
		expect(at(t)).toEqual([
			'parentFields: Parent field "kind" isn\'t a relation field.',
			'parentFields: Parent field "missing" doesn\'t exist.',
			'card:subtitle: Relation fields can\'t be used in the subtitle ("part_of").',
			'card:subtitle: Subtitle field "nope" doesn\'t exist.',
		]);
	});
});

describe("paths", () => {
	it("joins and normalises", () => {
		expect(joinPath("World/", "", "/Characters")).toBe("World/Characters");
		expect(joinPath("a\\b", "./c")).toBe("a/b/c");
	});

	it("sanitises file names", () => {
		expect(sanitizeFileName('Kel: "the Red" / Lord?')).toBe("Kel the Red Lord");
		expect(sanitizeFileName("[[Waterdeep]]#x")).toBe("Waterdeepx");
		expect(sanitizeFileName("..hidden")).toBe("hidden");
	});

	it("expands the folder pattern", () => {
		const dir = GROUPS[0];
		expect(expandFolderPattern(DEFAULT_FOLDER_PATTERN, T("person"), dir)).toBe("Entities/Directory/People");
		expect(expandFolderPattern("entities/{group}/{entity}/", T("person"), dir)).toBe("entities/Directory/People");
		expect(expandFolderPattern("{ Entity }", T("person"), dir)).toBe("People");
		expect(expandFolderPattern("Notes/{entity}", { ...T("person"), plural: "Q&A: misc" }, dir)).toBe("Notes/Q&A misc");
		expect(expandFolderPattern("{group}/{entity}", T("person"), undefined)).toBe("People");
		expect(expandFolderPattern("", T("person"), dir)).toBe("");
		expect(expandFolderPattern("X/{type}", T("person"), dir)).toBe("X/{type}");
		expect(unknownPlaceholders("X/{type}/{group}/{ ENTITY }")).toEqual(["type"]);
	});

	it("uses a type's folder exception instead of the global pattern", () => {
		const person = { ...T("person"), folderPattern: "Contacts/{entity}" };
		expect(effectiveFolderPattern(DEFAULT_FOLDER_PATTERN, T("person"))).toBe(DEFAULT_FOLDER_PATTERN);
		expect(effectiveFolderPattern(DEFAULT_FOLDER_PATTERN, person)).toBe("Contacts/{entity}");
		expect(effectiveFolderPattern(DEFAULT_FOLDER_PATTERN, { ...T("person"), folderPattern: "" })).toBe("");
		expect(expandFolderPattern(effectiveFolderPattern(DEFAULT_FOLDER_PATTERN, person), person, GROUPS[0])).toBe("Contacts/People");
		// folder rules apply on top of the exception
		const project = { ...T("project"), folderPattern: "Work/{entity}" };
		const base = expandFolderPattern(effectiveFolderPattern(DEFAULT_FOLDER_PATTERN, project), project, GROUPS[1]);
		expect(resolveEntityFolder(project, "Apollo", base)).toBe("Work/Projects/Apollo");
		expect(cloneType(person).folderPattern).toBe("Contacts/{entity}");
		expect(mergeSettings({ types: [person] }).types[0].folderPattern).toBe("Contacts/{entity}");
	});

	it("resolves folders for each folder mode", () => {
		const base = "Entities/Work/Notes";
		// type mode
		expect(resolveEntityFolder(T("person"), "Ada", "Entities/Directory/People")).toBe("Entities/Directory/People");
		expect(resolveEntityFolder(T("person"), "Ada", "")).toBe("");
		// parent mode
		expect(resolveEntityFolder(T("note"), "Kickoff", base, "Entities/Work/Projects/Apollo")).toBe("Entities/Work/Projects/Apollo/Notes");
		expect(resolveEntityFolder(T("note"), "Kickoff", base, null)).toBe("Entities/Work/Notes");
		// own mode
		expect(resolveEntityFolder(T("project"), "Apollo: 11", "Entities/Work/Projects")).toBe("Entities/Work/Projects/Apollo 11");
		expect(resolveEntityFolder(T("project"), "Lander", "Entities/Work/Projects", "Entities/Work/Projects/Apollo")).toBe("Entities/Work/Projects/Apollo/Lander");
	});

	it("finds a unique path", () => {
		const existing = new Set(["W/A.md", "W/A 2.md"]);
		expect(uniquePath("W", "A", (p) => existing.has(p))).toBe("W/A 3.md");
		expect(uniquePath("W", "B", (p) => existing.has(p))).toBe("W/B.md");
	});
});

describe("links", () => {
	it("stores a relation as the target record's ID", () => {
		expect(toLinkRef("rec_waterdeep")).toBe("rec_waterdeep");
	});

	it("parses record IDs, and the plugin's wikilinks, markdown links and bare names", () => {
		expect(parseLink("rec_waterdeep")).toEqual({ path: "rec_waterdeep" });
		expect(parseLink("[[Waterdeep]]")).toEqual({ path: "Waterdeep", subpath: undefined, display: undefined });
		expect(parseLink("[[A/B#Heading|Alias]]")).toEqual({ path: "A/B", subpath: "#Heading", display: "Alias" });
		expect(parseLink("[City](Places/Water%20deep.md)")).toEqual({ path: "Places/Water deep", display: "City" });
		expect(parseLink("Waterdeep")).toEqual({ path: "Waterdeep" });
		expect(parseLink("")).toBeNull();
		expect(parseLink(42)).toBeNull();
		expect(parseLink("[[broken")).toBeNull();
	});

	it("parses labelled entries ({ id, label }, and the plugin's alias and object forms)", () => {
		expect(parseLabelledEntry({ id: "rec_vex", label: "rival" })).toEqual({ link: { path: "rec_vex" }, label: "rival" });
		expect(parseLabelledEntry({ id: "rec_vex", label: " " })).toEqual({ link: { path: "rec_vex" }, label: undefined });
		expect(parseLabelledEntry("rec_vex")).toEqual({ link: { path: "rec_vex" }, label: undefined });
		expect(parseLabelledEntry({ id: " ", label: "x" })).toBeNull();
		expect(parseLabelledEntry("[[Vex|rival]]")).toEqual({ link: { path: "Vex", subpath: undefined, display: "rival" }, label: "rival" });
		expect(parseLabelledEntry({ target: "[[Vex]]", label: "rival" })).toEqual({
			link: { path: "Vex", subpath: undefined, display: undefined },
			label: "rival",
		});
		expect(parseLabelledEntry("[[Vex]]")?.label).toBeUndefined();
		expect(parseLabelledEntry({ label: "x" })).toBeNull();
	});

	it("stores labelled relations as { id, label }, tidying the label", () => {
		expect(toLabelledRef("rec_vex", "rival")).toEqual({ id: "rec_vex", label: "rival" });
		expect(toLabelledRef("rec_vex", " ")).toBe("rec_vex");
		expect(toLabelledRef("rec_vex")).toBe("rec_vex");
		expect(toLabelledRef("rec_vex", "[old|friend]")).toEqual({ id: "rec_vex", label: "oldfriend" });
	});

	it("normalises to arrays", () => {
		expect(asArray(null)).toEqual([]);
		expect(asArray("x")).toEqual(["x"]);
		expect(asArray(["x", "y"])).toEqual(["x", "y"]);
	});
});

describe("frontmatter", () => {
	it("builds frontmatter with every field present and no summary", () => {
		const fm = buildFrontmatter(T("person"), {
			name: "Ada",
			status: "active",
			tags: ["vip"],
			fields: { role: "CTO", works_for: "rec_acme", knows: [{ target: "rec_grace", label: "mentor" }], email: "ada@example.com" },
		});
		expect(fm).toEqual({
			entity: "person",
			status: "active",
			role: "CTO",
			works_for: "rec_acme",
			based_in: null,
			email: "ada@example.com",
			phone: null,
			birthday: null,
			knows: [{ id: "rec_grace", label: "mentor" }],
			related: [],
			tags: ["vip"],
		});
		expect(Object.keys(fm)[0]).toBe(COMMON_KEYS.type);
	});

	it("adds order to hierarchical types", () => {
		const empty = { name: "x", status: "", tags: [], fields: {} };
		expect(buildFrontmatter(T("place"), empty)).toHaveProperty("order", null);
		expect(buildFrontmatter(T("person"), empty)).not.toHaveProperty("order");
		expect(buildFrontmatter(T("place"), empty).status).toBeNull();
	});

	it("converts values for each kind", () => {
		const f = (kind: string, extra = {}) => ({ key: "k", label: "K", kind, ...extra }) as never;
		expect(toYamlValue(f("list"), "a, b ,")).toEqual(["a", "b"]);
		expect(toYamlValue(f("multiselect", { options: ["a", "b"] }), ["a"])).toEqual(["a"]);
		expect(toYamlValue(f("multiselect"), null)).toEqual([]);
		expect(toYamlValue(f("number"), "4.5")).toBe(4.5);
		expect(toYamlValue(f("number"), "x")).toBeNull();
		expect(toYamlValue(f("boolean"), null)).toBe(false);
		expect(toYamlValue(f("boolean"), "true")).toBe(true);
		expect(toYamlValue(f("url"), " https://x.y ")).toBe("https://x.y");
		expect(toYamlValue(f("relation"), "rec_a")).toBe("rec_a");
		expect(toYamlValue(f("relation", { multiple: true }), ["rec_a", "rec_b"])).toEqual(["rec_a", "rec_b"]);
		expect(toYamlValue(f("relation", { labelled: true }), [{ target: "rec_a", label: "boss" }, { target: "rec_b", label: "" }])).toEqual([{ id: "rec_a", label: "boss" }, "rec_b"]);
		expect(toYamlValue(f("relation", { labelled: true }), null)).toEqual([]);
	});

	it("reads field defaults for the create dialog", () => {
		expect(defaultFieldValue({ key: "a", label: "A", kind: "select", options: ["x"], default: "x" })).toBe("x");
		expect(defaultFieldValue({ key: "a", label: "A", kind: "multiselect", default: ["x"] })).toEqual(["x"]);
		expect(defaultFieldValue({ key: "a", label: "A", kind: "relation", default: "x" })).toBeUndefined();
		expect(defaultFieldValue({ key: "a", label: "A", kind: "text" })).toBeUndefined();
	});

	it("merges generated frontmatter over a template", () => {
		const existing: Record<string, unknown> = { tags: ["npc"], role: "Smith", custom: 1 };
		mergeFrontmatter(existing, { role: null, status: "draft", tags: ["npc", "dwarf"] });
		expect(existing).toEqual({ tags: ["npc", "dwarf"], role: "Smith", custom: 1, status: "draft" });
	});

	it("keeps existing values when converting a note", () => {
		const existing: Record<string, unknown> = { status: "complete", tags: "solo" };
		mergeFrontmatter(existing, { status: "draft", role: null, tags: [] }, true);
		expect(existing).toEqual({ status: "complete", role: null, tags: ["solo"] });
	});

	it("displays form values", () => {
		expect(fieldDisplay(["A", "B"])).toBe("A, B");
		expect(fieldDisplay([{ target: "Vex", label: "rival" }])).toBe("Vex (rival)");
		expect(fieldDisplay(null)).toBe("");
		expect(fieldDisplay(3)).toBe("3");
	});
});

describe("card subtitle", () => {
	it("joins subtitle fields, skipping empties", () => {
		expect(subtitleOf(T("place"), { kind: "City", address: "1 Main St\nSpringfield" }, isoDateAdapter)).toBe("City · 1 Main St");
		expect(subtitleOf(T("place"), { kind: "City", address: null }, isoDateAdapter)).toBe("City");
		expect(subtitleOf(T("place"), {}, isoDateAdapter)).toBeNull();
		expect(subtitleOf(T("note"), { noted_on: "2026-10-28" }, isoDateAdapter)).toBe("28 October 2026");
	});

	it("is empty without subtitle fields, and ignores relation or missing fields", () => {
		expect(subtitleOf({ ...T("person"), card: undefined }, { role: "CTO" }, isoDateAdapter)).toBeNull();
		expect(subtitleOf({ ...T("person"), card: { subtitle: ["works_for", "gone", "role"] } }, { works_for: "[[Acme]]", role: "CTO" }, isoDateAdapter)).toBe("CTO");
	});

	it("displays each kind", () => {
		const f = (kind: string) => ({ key: "k", label: "K", kind }) as never;
		expect(valueDisplay(f("boolean"), true, isoDateAdapter)).toBe("Yes");
		expect(valueDisplay(f("boolean"), false, isoDateAdapter)).toBe("");
		expect(valueDisplay(f("multiselect"), ["a", "b"], isoDateAdapter)).toBe("a, b");
		expect(valueDisplay(f("date"), "someday", isoDateAdapter)).toBe("someday");
		expect(valueDisplay(f("number"), 0, isoDateAdapter)).toBe("0");
		expect(valueDisplay(f("relation"), ["[[People/Ada|boss]]", "[[Grace]]"], isoDateAdapter)).toBe("Ada, Grace");
	});
});

describe("dates", () => {
	it("parses and formats ISO dates", () => {
		const r = isoDateAdapter.parse("2027-03-31");
		expect(r).toMatchObject({ ok: true, display: "31 March 2027" });
		if (r?.ok) expect(isoDateAdapter.format(r.value, "short")).toBe("2027-03-31");
		expect(isoDateAdapter.parse("1970-01-02")).toMatchObject({ ok: true, value: 1 });
		expect(isoDateAdapter.parse(new Date(Date.UTC(2000, 1, 29)))).toMatchObject({ ok: true, display: "29 February 2000" });
	});

	it("rejects invalid dates and ignores empty ones", () => {
		expect(isoDateAdapter.parse("2023-02-29")).toEqual({ ok: false, error: "February 2023 has no day 29." });
		expect(isoDateAdapter.parse("2023-13-01")).toEqual({ ok: false, error: "Month 13 doesn't exist." });
		expect(isoDateAdapter.parse("next week")).toMatchObject({ ok: false });
		expect(isoDateAdapter.parse("")).toBeNull();
		expect(isoDateAdapter.parse(null)).toBeNull();
	});

	it("orders dates", () => {
		const v = (s: string) => (isoDateAdapter.parse(s) as { value: number }).value;
		expect(v("2026-01-01")).toBeLessThan(v("2026-01-02"));
		expect(v("1999-12-31")).toBeLessThan(v("2000-01-01"));
	});

	it("converts to and from the browser's date picker", () => {
		expect(isoDateAdapter.toPicker!("1815-12-10")).toBe("1815-12-10");
		expect(isoDateAdapter.toPicker!("2026-1-5")).toBe("2026-01-05");
		expect(isoDateAdapter.toPicker!("")).toBeNull();
		expect(isoDateAdapter.toPicker!("someday")).toBeNull();
		expect(isoDateAdapter.toPicker!("-44-03-15")).toBeNull();
		expect(isoDateAdapter.fromPicker!("2027-03-31")).toBe("2027-03-31");
	});
});

describe("property types", () => {
	it("maps field kinds to Obsidian property types", () => {
		const f = (kind: string, extra = {}) => ({ key: "k", label: "K", kind, ...extra }) as never;
		expect(propertyTypeFor(f("date"))).toBe("date");
		expect(propertyTypeFor(f("number"))).toBe("number");
		expect(propertyTypeFor(f("boolean"))).toBe("checkbox");
		expect(propertyTypeFor(f("list"))).toBe("multitext");
		expect(propertyTypeFor(f("multiselect"))).toBe("multitext");
		expect(propertyTypeFor(f("relation", { multiple: true }))).toBe("multitext");
		expect(propertyTypeFor(f("relation", { labelled: true }))).toBe("multitext");
		expect(propertyTypeFor(f("relation"))).toBeNull();
		expect(propertyTypeFor(f("text"))).toBeNull();
		expect(propertyTypeFor(f("url"))).toBeNull();
	});

	it("covers every starter type and skips keys used for different kinds", () => {
		const { types, conflicts } = propertyTypes(STARTER);
		expect(types).toMatchObject({ birthday: "date", due: "date", start: "date", noted_on: "date", knows: "multitext", team: "multitext", about: "multitext", related: "multitext", order: "number" });
		expect(types).not.toHaveProperty("role");
		expect(types).not.toHaveProperty("works_for");
		expect(conflicts).toEqual([]);
		const clash: EntityTypeDef = { ...T("place"), key: "x", fields: [{ key: "due", label: "Due", kind: "text" }, { key: "budget", label: "Budget", kind: "number" }] };
		const r = propertyTypes([...STARTER, clash]);
		expect(r.conflicts).toEqual(["due"]);
		expect(r.types).not.toHaveProperty("due");
		expect(r.types.budget).toBe("number");
	});
});

describe("templates", () => {
	const tctx = { name: "Apollo", type: T("project"), fields: { description: "Moonshot" }, formatDate: (f: string) => `<${f}>` };

	it("renders placeholders and leaves unknown ones", () => {
		const out = renderTemplate("# {{name}} ({{type}}) {{ description }} {{date}} {{date:YYYY}} {{summary}} {{unknown}} <% tp.x %>", tctx);
		expect(out).toBe("# Apollo (Project) Moonshot <YYYY-MM-DD> <YYYY> {{summary}} {{unknown}} <% tp.x %>");
	});

	it("uses the type's sections or generic ones", () => {
		expect(defaultTemplate(T("project"))).toBe("## Goal\n\n## Scope\n\n## Plan\n\n## Decisions\n\n## Risks\n\n## Notes\n");
		expect(defaultTemplate({ ...T("project"), sections: undefined })).toBe("## Overview\n\n## Details\n\n## Notes\n");
	});
});

describe("search", () => {
	it("parses colon prefixes", () => {
		expect(parseTypedQuery("person: ada", STARTER)).toMatchObject({ type: { key: "person" }, text: "ada", via: "colon" });
		expect(parseTypedQuery("People:", STARTER)).toMatchObject({ type: { key: "person" }, text: "" });
		expect(parseTypedQuery("org: acme", STARTER)).toMatchObject({ type: { key: "organisation" }, text: "acme" });
		expect(parseTypedQuery("Meeting: a title", STARTER)).toEqual({ type: null, text: "Meeting: a title" });
	});

	it("parses shortcut-space prefixes (exact shortcuts only)", () => {
		expect(parseTypedQuery("p ada", STARTER)).toMatchObject({ type: { key: "person" }, text: "ada", via: "shortcut" });
		expect(parseTypedQuery("proj apollo", STARTER)).toMatchObject({ type: { key: "project" }, text: "apollo" });
		expect(parseTypedQuery("person ada", STARTER)).toEqual({ type: null, text: "person ada" });
		expect(parseTypedQuery("p", STARTER)).toEqual({ type: null, text: "p" });
		expect(parseTypedQuery("ada", STARTER)).toEqual({ type: null, text: "ada" });
	});

	it("prefers exact prefix matches", () => {
		expect(findTypeByPrefix("note", STARTER)?.key).toBe("note");
		expect(findTypeByPrefix("pla", STARTER)?.key).toBe("place");
		expect(findTypeByPrefix("", STARTER)).toBeNull();
	});
});

describe("settings", () => {
	it("ribbon icons: a new install shows the browser and side panel; settings from before keep every icon", () => {
		expect(mergeSettings(null).ribbonIcons).toEqual({ create: false, browser: true, "side-panel": true, types: false, workflows: false });
		expect(mergeSettings({ openInNewTab: true }).ribbonIcons).toEqual({ create: true, browser: true, "side-panel": true, types: true, workflows: true });
		// Saved choices win; icons added since take the new-install default.
		expect(mergeSettings({ ribbonIcons: { create: true, browser: false } as never }).ribbonIcons).toEqual({ create: true, browser: false, "side-panel": true, types: false, workflows: false });
	});

	it("starts a new vault empty: one group, no types, the starter types not added on their own", () => {
		const s = mergeSettings(null);
		expect(s).toEqual(defaultSettings());
		expect(s.types).toEqual([]);
		expect(s.groups.map((g) => g.key)).toEqual(["entities"]);
		expect(isPristine(s)).toBe(true);
		// Saved like that, it stays empty when read again.
		expect(mergeSettings(JSON.parse(JSON.stringify(s))).types).toEqual([]);
		// Settings from before the picker still get the starter types they're missing.
		expect(mergeSettings({ openInNewTab: true }).types.map((t) => t.key)).toEqual(["person", "organisation", "place", "project", "note"]);
		expect(mergeSettings({ openInNewTab: true }).types.every((t) => t.pack === "starter")).toBe(true);
		expect(isPristine(mergeSettings({ openInNewTab: true }))).toBe(false);
	});

	it("keeps saved types and groups and adds missing starter types unless deleted", () => {
		const custom: EntityTypeDef = { ...T("place"), key: "ship", name: "Ship", plural: "Ships", builtIn: false };
		const s = mergeSettings({
			openInNewTab: true,
			groups: [GROUPS[0]],
			types: [{ ...T("person"), color: "#000000" }, custom],
			deletedPackTypes: ["note"],
		});
		expect(s.openInNewTab).toBe(true);
		expect(s.types.find((t) => t.key === "person")?.color).toBe("#000000");
		expect(s.types.map((t) => t.key)).toEqual(["person", "ship", "organisation", "place", "project"]);
		expect(s.groups.map((g) => g.key)).toEqual(["directory", "work"]);
	});

	it("always has a group with statuses, and a folder pattern", () => {
		const s = mergeSettings({ groups: [], types: [], deletedPackTypes: STARTER.map((t) => t.key) });
		expect(s.groups).toEqual([{ key: "entities", name: "Entities", icon: "shapes", statuses: ["draft", "active", "done"] }]);
		expect(s.folderPattern).toBe("Entities/{group}/{entity}");
		const t = mergeSettings({ groups: [{ ...GROUPS[0], statuses: [] }] });
		expect(t.groups[0].statuses).toEqual(["draft", "active", "done"]);
		expect(mergeSettings({ folderPattern: "Notes/{entity}" }).folderPattern).toBe("Notes/{entity}");
	});

	it("replaces the info card settings with the properties form (version 3)", () => {
		expect(mergeSettings(null).useForm).toBe(true);
		const s = mergeSettings({ showCard: true, cardCollapsed: true, settingsVersion: 2 } as never);
		expect(s.useForm).toBe(true);
		expect(s).not.toHaveProperty("showCard");
		expect(s).not.toHaveProperty("cardCollapsed");
		expect(s.settingsVersion).toBe(3);
		expect(mergeSettings({ useForm: false, settingsVersion: 3 }).useForm).toBe(false);
	});

	it("drops info card options from saved types, keeping the subtitle", () => {
		const s = mergeSettings({ types: [{ ...T("person"), card: { subtitle: ["role"], fields: ["role"], incoming: false, show: false } } as EntityTypeDef] });
		expect(s.types[0].card).toEqual({ subtitle: ["role"] });
		const t = mergeSettings({ types: [{ ...T("person"), card: { fields: ["role"] } } as EntityTypeDef] });
		expect(t.types[0]).not.toHaveProperty("card");
	});

	it("drops folders saved before the folder pattern existed", () => {
		const s = mergeSettings({
			groups: [{ ...GROUPS[0], root: "Old" } as GroupDef],
			types: [{ ...T("person"), folder: "Humans" } as EntityTypeDef],
		});
		expect(s.groups[0]).not.toHaveProperty("root");
		expect(s.types[0]).not.toHaveProperty("folder");
	});

	it("does not share objects with the defaults", () => {
		const a = mergeSettings({});
		a.types[0].fields.push({ key: "x", label: "x", kind: "text" });
		a.groups[0].statuses.push("x");
		expect(mergeSettings({}).types[0].fields.some((f) => f.key === "x")).toBe(false);
		expect(STARTER_PACK.groups![0].statuses).not.toContain("x");
		expect(STARTER_PACK.types[0].fields.some((f) => f.key === "x")).toBe(false);
		mergeSettings(null).groups[0].statuses.push("y");
		expect(mergeSettings(null).groups[0].statuses).not.toContain("y");
	});
});

describe("create dialog values ↔ form controls", () => {
	const person = STARTER_PACK.types.find((t) => t.key === "person")!;
	const project = STARTER_PACK.types.find((t) => t.key === "project")!;
	it("relations become stored relations for the controls, and record IDs again for creating", () => {
		const dialog = { role: "CTO", works_for: "rec_acme", knows: [{ target: "rec_grace", label: "friend" }, { target: "rec_alan", label: "" }] };
		const form = toFormFields(person, dialog);
		expect(form).toEqual({ role: "CTO", works_for: "rec_acme", knows: [{ id: "rec_grace", label: "friend" }, "rec_alan"] });
		expect(fromFormFields(person, form)).toEqual({ role: "CTO", works_for: "rec_acme", knows: [{ target: "rec_grace", label: "friend" }, { target: "rec_alan", label: "" }] });
		// a multi-link field stays a list; an empty link field is left out of the controls' values
		expect(toFormFields(project, { team: ["rec_ada", "rec_grace"], owner: null })).toEqual({ team: ["rec_ada", "rec_grace"], owner: null });
		expect(fromFormFields(project, { team: ["rec_ada"], owner: "rec_ada", client: null })).toEqual({ team: ["rec_ada"], owner: "rec_ada", client: null });
		// round trip into the record's fields
		const fm = buildFrontmatter(person, { name: "Ada", status: "active", tags: [], fields: fromFormFields(person, form) });
		expect([fm.works_for, fm.knows]).toEqual(["rec_acme", [{ id: "rec_grace", label: "friend" }, "rec_alan"]]);
	});
});
