import { describe, expect, it } from "vitest";
import type { AppDefinition } from "../src/model/appDesign";
import { STARTER_PACK } from "../src/model/packs";
import { appRoute, codeOf, prettyPath, recordSlug, retiredSlugs, slugify, slugProblem, typeSlug, uniqueSlug, type UrlApp, type UrlData } from "../src/model/urls";
import { emptyView } from "../src/model/views";

const types = STARTER_PACK.types.filter((t) => ["project", "note", "person"].includes(t.key));
const def: AppDefinition = {
	groups: STARTER_PACK.groups ?? [],
	types,
	workflows: [],
	layoutComponents: [],
	views: [
		{ id: "board", name: "Project board", def: { ...emptyView(["project"]), kind: "board" } },
		{ id: "cal", name: "Delivery calendar", def: emptyView(["project", "note"]) },
	],
	dashboards: [],
};
const app: UrlApp = {
	id: "app_1",
	slug: "project-delivery",
	workspaceId: "ws_1",
	definition: def,
	mine: [{ id: "pv_1", name: "Project board", def: emptyView(["project"]) }],
	records: [{ id: "rec_1", name: "Café launch: phase 2", type: "project", code: "7k2p" }],
	aliases: { types: { jobs: "project" }, views: { "old-board": "board" } },
};
const data: UrlData = { workspaces: [{ id: "ws_1", slug: "acme" }], apps: [app] };
const both = (internal: string, pretty: string) => {
	expect(prettyPath(internal, data)).toBe(pretty);
	expect(appRoute(app, pretty.split("/").slice(3))).toBe(internal);
};

describe("readable addresses", () => {
	it("make slugs from names", () => {
		expect(slugify("Café launch: phase 2")).toBe("cafe-launch-phase-2");
		expect(slugify("Ada's workspace")).toBe("adas-workspace");
		expect(slugify("日本")).toBe("");
		expect(uniqueSlug("acme", (s) => ["acme", "acme-2"].includes(s))).toBe("acme-3");
		expect(slugProblem("sign-in", true)).toMatch(/used by Tessera/);
		expect(slugProblem("Not ok")).toMatch(/lowercase/);
		expect(slugProblem("fine-1")).toBeNull();
		expect(recordSlug("日本", "7k2p")).toBe("7k2p");
		expect(codeOf("cafe-launch-phase-2-7k2p")).toBe("7k2p");
		expect(typeSlug({ key: "x", name: "Edit", plural: "Edit" })).toBe("x");
	});

	it("go both ways between app routes and addresses", () => {
		expect(prettyPath("/w/ws_1", data)).toBe("/acme");
		both("/a/app_1", "/acme/project-delivery");
		both("/a/app_1/t/project", "/acme/project-delivery/projects");
		both("/a/app_1/v/board", "/acme/project-delivery/projects/project-board");
		both("/a/app_1/v/cal", "/acme/project-delivery/views/delivery-calendar");
		both("/a/app_1/v/pv_1", "/acme/project-delivery/projects/my/project-board");
		both("/a/app_1/r/rec_1", "/acme/project-delivery/projects/cafe-launch-phase-2-7k2p");
		both("/a/app_1/edit", "/acme/project-delivery/edit");
		both("/a/app_1/edit/t/project/fields", "/acme/project-delivery/edit/projects/fields");
		both("/a/app_1/edit/g/work", "/acme/project-delivery/edit/groups/work");
		// Unknown: left as it is.
		expect(prettyPath("/a/app_2/t/project", data)).toBeNull();
		expect(prettyPath("/a/app_1/r/rec_9", data)).toBeNull();
	});

	it("find records by their code whatever their name now, and things by their old slugs or keys", () => {
		expect(appRoute(app, ["projects", "an-old-name-7k2p"])).toBe("/a/app_1/r/rec_1");
		expect(appRoute(app, ["jobs"])).toBe("/a/app_1/t/project");
		expect(appRoute(app, ["project"])).toBe("/a/app_1/t/project");
		expect(appRoute(app, ["projects", "old-board"])).toBe("/a/app_1/v/board");
		expect(appRoute(app, ["projects", "nothing-zzzz"])).toBeNull();
		expect(appRoute(app, ["nowhere"])).toBeNull();
	});

	it("note the slugs a published version stops using", () => {
		const renamed: AppDefinition = { ...def, types: def.types.map((t) => (t.key === "project" ? { ...t, plural: "Jobs" } : t)), views: def.views.map((v) => (v.id === "board" ? { ...v, name: "Kanban" } : v)) };
		expect(retiredSlugs(def, renamed)).toEqual({ types: { projects: "project" }, views: { "project-board": "board" } });
		expect(retiredSlugs(def, def)).toEqual({ types: {}, views: {} });
	});
});
