import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, DRAFT_HEADER } from "../src/app";
import { createAuth } from "../src/auth";
import { openDb, type Db } from "../src/db";
import { appVersion, member, record } from "../src/db/schema";

const ORIGIN = "http://localhost:5173";
let db: Db;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
	({ db, close } = await openDb());
	const auth = createAuth(db, { secret: "test-secret-test-secret-test-secret", baseURL: "http://localhost:3000", trustedOrigins: [ORIGIN] });
	app = createApp({ db, auth });
}, 30_000);
afterAll(() => close());

/** Someone signed up: requests with their session cookie. */
async function signUp(email: string, name: string) {
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: ORIGIN },
		body: JSON.stringify({ email, password: "password-123", name }),
	});
	expect(res.status).toBe(200);
	const cookie = res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");
	const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
		const r = await app.request(path, { method, headers: { cookie, origin: ORIGIN, ...headers, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
		return { status: r.status, body: r.status === 204 ? null : ((await r.json()) as any) };
	};
	return {
		get: (p: string) => call("GET", p),
		post: (p: string, b?: unknown, h?: Record<string, string>) => call("POST", p, b, h),
		put: (p: string, b: unknown) => call("PUT", p, b),
		patch: (p: string, b: unknown) => call("PATCH", p, b),
		del: (p: string) => call("DELETE", p),
	};
}

describe("the API", () => {
	it("answers health checks from the database, without signing in", async () => {
		const res = await app.request("/api/health");
		expect(res.status).toBe(200);
		expect(((await res.json()) as { database: string }).database).toMatch(/^PostgreSQL \d+/);
	});

	it("needs someone signed in for everything else", async () => {
		expect((await app.request("/api/me")).status).toBe(401);
		expect((await app.request("/api/packs")).status).toBe(401);
	});

	it("gives each new person a workspace of their own", async () => {
		const ada = await signUp("ada@example.com", "Ada Lovelace");
		const me = await ada.get("/api/me");
		expect(me.body.user).toMatchObject({ email: "ada@example.com", name: "Ada Lovelace" });
		expect(me.body.workspaces).toEqual([expect.objectContaining({ name: "Ada's workspace", role: "owner" })]);
	});

	it("installs a pack as an app, with its example records linked by ID", async () => {
		const tim = await signUp("tim@example.com", "Tim");
		const ws = (await tim.get("/api/me")).body.workspaces[0].id;
		expect((await tim.get("/api/packs")).body).toContainEqual(expect.objectContaining({ id: "project-delivery", examples: true }));
		expect((await tim.post(`/api/workspaces/${ws}/apps`, { pack: "nope" })).status).toBe(400);
		const made = await tim.post(`/api/workspaces/${ws}/apps`, { pack: "project-delivery" });
		expect(made.status).toBe(201);
		expect(made.body.records).toBeGreaterThan(20);
		expect((await tim.get(`/api/workspaces/${ws}/apps`)).body).toEqual([expect.objectContaining({ id: made.body.id, name: "Project delivery", records: made.body.records })]);
		const def = (await tim.get(`/api/apps/${made.body.id}`)).body.definition;
		expect(def.types.map((t: { key: string }) => t.key)).toEqual(expect.arrayContaining(["person", "project", "task", "risk"]));
		const records = (await tim.get(`/api/apps/${made.body.id}/records`)).body as { id: string; name: string; fields: Record<string, unknown> }[];
		const byName = (n: string) => records.find((r) => r.name === n)!;
		const portal = byName("Customer Portal");
		expect(portal.fields.owner).toBe(byName("Elena Rossi").id);
		expect(portal.fields.team).toEqual([byName("Sam Okafor").id, byName("Priya Nair").id, byName("Tom Becker").id]);
		expect(byName("Portal mobile app").fields.parent_project).toBe(portal.id);
		expect(byName("Wireframe the order history").fields.due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it("creates, changes, deletes and restores records, checking them against their type", async () => {
		const sam = await signUp("sam@example.com", "Sam");
		const ws = (await sam.get("/api/me")).body.workspaces[0].id;
		const appId = (await sam.post(`/api/workspaces/${ws}/apps`, { pack: "project-delivery" })).body.id;
		const base = `/api/apps/${appId}/records`;

		const made = await sam.post(base, { type: "task", name: "  Plan the launch  ", fields: { estimate: 3 } });
		expect(made.status).toBe(201);
		expect(made.body).toMatchObject({ type: "task", name: "Plan the launch", status: "todo", tags: [], fields: { estimate: 3 } });
		expect(made.body.id).toMatch(/^rec_[0-9a-z]{12}$/);

		expect((await sam.post(base, { type: "nope", name: "X" })).body.error).toBe("“nope” isn't one of this app's types.");
		expect((await sam.post(base, { type: "task", name: " " })).body.error).toBe("Give it a name.");
		expect((await sam.post(base, { type: "task", name: "X", fields: { colour: "red" } })).body.error).toBe("Task has no “colour” field.");
		expect((await sam.post(base, { type: "task", name: "X", status: "someday" })).body.error).toBe("“someday” isn't one of Tasks' statuses.");

		const id = made.body.id;
		const changed = await sam.patch(`/api/records/${id}`, { status: "done", tags: ["#launch", "launch", " "], fields: { priority: "High" } });
		expect(changed.body).toMatchObject({ status: "done", tags: ["launch"], fields: { estimate: 3, priority: "High" } });

		expect((await sam.del(`/api/records/${id}`)).status).toBe(204);
		expect(((await sam.get(base)).body as { id: string }[]).some((r) => r.id === id)).toBe(false);
		expect((await sam.patch(`/api/records/${id}`, { name: "Y" })).status).toBe(404);
		expect((await sam.post(`/api/records/${id}/restore`)).body).toMatchObject({ id, name: "Plan the launch" });
		expect(((await sam.get(base)).body as { id: string }[]).some((r) => r.id === id)).toBe(true);
	});

	it("checks values with the core's validation, only on what's being changed", async () => {
		const kim = await signUp("kim.components@example.com", "Kim");
		const ws = (await kim.get("/api/me")).body.workspaces[0].id;
		const appId = (await kim.post(`/api/workspaces/${ws}/apps`, { pack: "project-delivery" })).body.id;
		const base = `/api/apps/${appId}/records`;
		const records = (await kim.get(base)).body as { id: string; name: string; type: string }[];
		const person = records.find((r) => r.type === "person")!;
		const project = records.find((r) => r.type === "project")!;

		expect((await kim.post(base, { type: "task", name: "X", fields: { estimate: "lots" } })).body.error).toBe("“lots” isn't a number.");
		expect((await kim.post(base, { type: "task", name: "X", fields: { priority: "Urgent" } })).body.error).toBe("“Urgent” isn't one of the options for Priority.");
		expect((await kim.post(base, { type: "task", name: "X", fields: { assignee: project.id } })).body.error).toMatch(/is a project, but Assignee links to people/);
		expect((await kim.post(base, { type: "task", name: "X", fields: { assignee: "rec_nothere" } })).body.error).toBe("Assignee links to “rec_nothere”, which isn't a record in this app.");

		// An empty required field is a warning: it saves.
		const made = await kim.post(base, { type: "milestone", name: "Kick-off" });
		expect(made.status).toBe(201);

		// A value that stopped fitting (written before a change to the type) doesn't block changing something else.
		const task = await kim.post(base, { type: "task", name: "Y", fields: { assignee: person.id } });
		await db.update(record).set({ fields: { assignee: person.id, estimate: "lots" } }).where(eq(record.id, task.body.id));
		expect((await kim.patch(`/api/records/${task.body.id}`, { fields: { priority: "High" } })).status).toBe(200);
		expect((await kim.patch(`/api/records/${task.body.id}`, { fields: { estimate: "more" } })).body.error).toBe("“more” isn't a number.");
	});

	it("keeps a shared draft of an app's design for builders, and publishes it", async () => {
		const bo = await signUp("bo@example.com", "Bo");
		const ws = (await bo.get("/api/me")).body.workspaces[0].id;
		const appId = (await bo.post(`/api/workspaces/${ws}/apps`, { pack: "project-delivery" })).body.id;
		const url = `/api/apps/${appId}`;
		const first = (await bo.get(url)).body;
		expect(first).toMatchObject({ version: 1, canBuild: true, draft: null, draftRevision: 0 });

		// A draft: the app renamed, a type added, Risks deleted.
		const design = { name: "Delivery", icon: first.icon, color: "#336699", definition: structuredClone(first.definition) };
		design.definition.types = design.definition.types.filter((t: { key: string }) => t.key !== "risk");
		design.definition.types.push({ key: "idea", name: "Idea", plural: "Ideas", icon: "lightbulb", color: "#ffaa00", group: "delivery", fields: [], builtIn: false });
		expect((await bo.put(`${url}/draft`, { design: { nope: true }, revision: 0 })).body.error).toBe("That isn't an app design.");
		const saved = await bo.put(`${url}/draft`, { design, revision: 0 });
		expect(saved.body).toEqual({ revision: 1 });
		expect((await bo.put(`${url}/draft`, { design, revision: 0 })).status).toBe(409);
		expect((await bo.get(url)).body.draft).toMatchObject({ design: { name: "Delivery" }, revision: 1, updatedBy: "Bo" });
		// Everyone else (and records) still see what's published.
		expect((await bo.get(url)).body.name).toBe("Project delivery");

		// Records of a draft-only type can be made in Edit app (the draft header) and not otherwise.
		const records = `${url}/records`;
		expect((await bo.post(records, { type: "idea", name: "Dark mode" })).status).toBe(400);
		expect((await bo.post(records, { type: "idea", name: "Dark mode" }, { [DRAFT_HEADER]: "1" })).status).toBe(201);

		// Problems block publishing.
		const broken = structuredClone(design);
		broken.definition.types.find((t: { key: string }) => t.key === "idea").group = "nowhere";
		expect((await bo.put(`${url}/draft`, { design: broken, revision: 1 })).body.revision).toBe(2);
		expect((await bo.post(`${url}/publish`, { revision: 2 })).body.error).toBe("Fix the draft's problems first. Idea: Choose a group.");
		expect((await bo.put(`${url}/draft`, { design, revision: 2 })).body.revision).toBe(3);

		const risks = ((await bo.get(records)).body as { type: string }[]).filter((r) => r.type === "risk").length;
		expect(risks).toBeGreaterThan(0);
		expect((await bo.post(`${url}/publish`, { revision: 2 })).status).toBe(409);
		const published = await bo.post(`${url}/publish`, { revision: 3 });
		expect(published.body).toMatchObject({ name: "Delivery", color: "#336699", version: 2, draft: null });
		expect(published.body.definition.types.some((t: { key: string }) => t.key === "idea")).toBe(true);
		expect(((await bo.get(records)).body as { type: string }[]).filter((r) => r.type === "risk")).toEqual([]);
		const kept = await db.select().from(appVersion).where(eq(appVersion.appId, appId));
		expect(kept).toEqual([expect.objectContaining({ version: 1, name: "Project delivery" })]);

		// Discarding: back to no draft.
		expect((await bo.put(`${url}/draft`, { design: { ...design, name: "Again" }, revision: published.body.draftRevision })).status).toBe(200);
		expect((await bo.del(`${url}/draft`)).status).toBe(200);
		expect((await bo.get(url)).body).toMatchObject({ name: "Delivery", draft: null });
	});

	it("gives workspaces, apps and records web addresses that keep working when they change", async () => {
		const cy = await signUp("cy@example.com", "Cy Twombly");
		const cy2 = await signUp("cy2@example.com", "Cy Young");
		const ws = (await cy.get("/api/me")).body.workspaces[0];
		expect(ws.slug).toBe("cys-workspace");
		expect((await cy2.get("/api/me")).body.workspaces[0].slug).toBe("cys-workspace-2");
		const appId = (await cy.post(`/api/workspaces/${ws.id}/apps`, { pack: "project-delivery" })).body.id;
		const second = (await cy.post(`/api/workspaces/${ws.id}/apps`, { pack: "project-delivery" })).body.id;
		const detail = (await cy.get(`/api/apps/${appId}`)).body;
		expect(detail).toMatchObject({ slug: "project-delivery", workspaceSlug: "cys-workspace", aliases: { types: {}, views: {} } });
		expect((await cy.get(`/api/apps/${second}`)).body.slug).toBe("project-delivery-2");
		// Records have short codes, unique in their app; new ones too.
		const records = (await cy.get(`/api/apps/${appId}/records`)).body as { id: string; code: string }[];
		expect(new Set(records.map((r) => r.code)).size).toBe(records.length);
		expect(records.every((r) => r.id.slice(4).startsWith(r.code))).toBe(true);
		const made = await cy.post(`/api/apps/${appId}/records`, { type: "person", name: "Ann" });
		expect(made.body.code).toMatch(/^[0-9a-z]{4,12}$/);

		// Found by slug; someone else's workspace isn't.
		expect((await cy.get(`/api/resolve?ws=cys-workspace&app=project-delivery`)).body).toEqual({ workspace: { id: ws.id, slug: "cys-workspace" }, app: { id: appId, slug: "project-delivery" } });
		expect((await cy2.get(`/api/resolve?ws=cys-workspace`)).status).toBe(404);

		// A new address: checked, and the old one still leads there.
		expect((await cy.patch(`/api/apps/${appId}/slug`, { slug: "Bad Slug" })).status).toBe(400);
		expect((await cy.patch(`/api/apps/${appId}/slug`, { slug: "project-delivery-2" })).body.error).toMatch(/taken/);
		expect((await cy.patch(`/api/apps/${appId}/slug`, { slug: "delivery" })).body).toEqual({ slug: "delivery" });
		expect((await cy.get(`/api/resolve?ws=cys-workspace&app=project-delivery`)).body.app).toEqual({ id: appId, slug: "delivery" });
		expect((await cy.patch(`/api/workspaces/${ws.id}/slug`, { slug: "api" })).body.error).toMatch(/used by Tessera/);
		expect((await cy.patch(`/api/workspaces/${ws.id}/slug`, { slug: "cy" })).body).toEqual({ slug: "cy" });
		expect((await cy.get(`/api/resolve?ws=cys-workspace`)).body.workspace).toEqual({ id: ws.id, slug: "cy" });
		// Its old slug isn't free for others.
		const other = (await cy2.get("/api/me")).body.workspaces[0].id;
		expect((await cy2.patch(`/api/workspaces/${other}/slug`, { slug: "cys-workspace" })).body.error).toMatch(/taken/);

		// A type renamed and published: its old address is kept.
		const design = { name: detail.name, icon: detail.icon, color: detail.color, definition: structuredClone(detail.definition) };
		design.definition.types.find((t: { key: string }) => t.key === "task").plural = "Jobs";
		await cy.put(`/api/apps/${appId}/draft`, { design, revision: 0 });
		await cy.post(`/api/apps/${appId}/publish`, { revision: 1 });
		expect((await cy.get(`/api/apps/${appId}`)).body.aliases.types).toEqual({ tasks: "task" });
	});

	it("lets only owners and admins change an app's design", async () => {
		const owner = await signUp("lead@example.com", "Lead");
		const ws = (await owner.get("/api/me")).body.workspaces[0].id;
		const appId = (await owner.post(`/api/workspaces/${ws}/apps`, { pack: "crm-basic" })).body.id;
		const mo = await signUp("mo@example.com", "Mo");
		const moId = (await mo.get("/api/me")).body.user.id;
		await db.insert(member).values({ workspaceId: ws, userId: moId, role: "member" });

		const seen = (await mo.get(`/api/apps/${appId}`)).body;
		expect(seen.canBuild).toBe(false);
		expect(seen).not.toHaveProperty("draft");
		const design = { name: "Mine", icon: seen.icon, color: null, definition: seen.definition };
		expect((await mo.put(`/api/apps/${appId}/draft`, { design, revision: 0 })).status).toBe(403);
		expect((await mo.post(`/api/apps/${appId}/publish`, { revision: 0 })).status).toBe(403);
		expect((await mo.del(`/api/apps/${appId}/draft`)).status).toBe(403);
	});

	it("keeps each workspace's apps and records to its members", async () => {
		const owner = await signUp("owner@example.com", "Owner");
		const ws = (await owner.get("/api/me")).body.workspaces[0].id;
		const appId = (await owner.post(`/api/workspaces/${ws}/apps`, { pack: "project-delivery" })).body.id;
		const recId = (await owner.get(`/api/apps/${appId}/records`)).body[0].id;

		const other = await signUp("other@example.com", "Other");
		expect((await other.get(`/api/workspaces/${ws}/apps`)).status).toBe(404);
		expect((await other.post(`/api/workspaces/${ws}/apps`, { pack: "project-delivery" })).status).toBe(404);
		expect((await other.get(`/api/apps/${appId}`)).status).toBe(404);
		expect((await other.get(`/api/apps/${appId}/records`)).status).toBe(404);
		expect((await other.post(`/api/apps/${appId}/records`, { type: "task", name: "X" })).status).toBe(404);
		expect((await other.patch(`/api/records/${recId}`, { name: "X" })).status).toBe(404);
		expect((await other.del(`/api/records/${recId}`)).status).toBe(404);
	});
	it("keeps each person's saved layout components, for them alone", async () => {
		const kim = await signUp("kim@example.com", "Kim");
		const lee = await signUp("lee.components@example.com", "Lee");
		const clip = { node: { kind: "frame", caption: "Contact", items: [{ kind: "field", key: "email" }] }, fields: [{ key: "email", label: "Email", kind: "url" }] };
		expect((await kim.post("/api/me/components", { name: "Contact", icon: "phone", clip: { nonsense: true } })).status).toBe(400);
		expect((await kim.post("/api/me/components", { name: " ", icon: "phone", clip })).status).toBe(400);
		const made = await kim.post("/api/me/components", { name: "Contact", icon: "phone", clip });
		expect(made.status).toBe(201);
		expect(made.body).toMatchObject({ name: "Contact", icon: "phone", clip: { node: { kind: "frame", caption: "Contact" }, fields: [{ key: "email" }] } });
		expect((await kim.get("/api/me/components")).body).toHaveLength(1);
		expect((await lee.get("/api/me/components")).body).toEqual([]);

		const renamed = await kim.patch(`/api/me/components/${made.body.id}`, { name: "Contact details", icon: "contact" });
		expect(renamed.body).toMatchObject({ name: "Contact details", icon: "contact" });
		expect((await lee.patch(`/api/me/components/${made.body.id}`, { name: "Mine" })).status).toBe(404);
		expect((await lee.del(`/api/me/components/${made.body.id}`)).status).toBe(404);
		expect((await kim.del(`/api/me/components/${made.body.id}`)).status).toBe(204);
		expect((await kim.get("/api/me/components")).body).toEqual([]);
	});

	it("gives an installed app's views ids, and keeps each person's own views and tweaks to them alone", async () => {
		const jo = await signUp("jo.views@example.com", "Jo");
		const ws = (await jo.get("/api/me")).body.workspaces[0].id;
		const appId = (await jo.post(`/api/workspaces/${ws}/apps`, { pack: "project-delivery" })).body.id;
		const views = (await jo.get(`/api/apps/${appId}`)).body.definition.views as { id: string; name: string }[];
		expect(views.map((v) => v.id)).toEqual(expect.arrayContaining(["project_portfolio", "overdue"]));

		const ru = await signUp("ru.views@example.com", "Ru");
		await db.insert(member).values({ workspaceId: ws, userId: (await ru.get("/api/me")).body.user.id, role: "member" });
		const base = `/api/apps/${appId}/my-views`;
		const def = { kind: "table", types: ["task"], columns: ["name", "due"], sort: [{ by: "due", dir: "asc" }] };
		expect((await jo.post(base, { name: " ", def })).status).toBe(400);
		expect((await jo.post(base, { name: "Mine", def: "nope" })).status).toBe(400);
		const made = await jo.post(base, { name: "Mine", def });
		expect(made.status).toBe(201);
		expect(made.body.id).toMatch(/^pv_/);
		expect(made.body.def.columns.map((c: { id: string }) => c.id)).toEqual(["name", "due"]);

		const tweaks = { sort: [{ by: "name", dir: "desc" }], density: null };
		expect((await jo.put(`${base}/tweaks/all%3Atask`, { tweaks: { sort: "backwards" } })).status).toBe(400);
		expect((await jo.put(`${base}/tweaks/all%3Atask`, { tweaks })).status).toBe(204);
		expect((await jo.put(`${base}/tweaks/overdue`, { tweaks: { sort: [] } })).status).toBe(204);
		expect((await jo.put(`${base}/tweaks/overdue`, { tweaks: {} })).status).toBe(204);
		expect((await jo.get(base)).body).toEqual({ views: [expect.objectContaining({ id: made.body.id, name: "Mine" })], tweaks: { "all:task": tweaks } });
		expect((await ru.get(base)).body).toEqual({ views: [], tweaks: {} });

		expect((await ru.patch(`${base}/${made.body.id}`, { name: "Theirs" })).status).toBe(404);
		expect((await jo.patch(`${base}/${made.body.id}`, { name: "Due soon", icon: "clock" })).body).toMatchObject({ name: "Due soon", icon: "clock" });
		expect((await ru.del(`${base}/${made.body.id}`)).status).toBe(404);
		expect((await jo.del(`${base}/${made.body.id}`)).status).toBe(204);
		expect((await signUp("stranger.views@example.com", "Stranger").then((s) => s.get(base))).status).toBe(404);
	});
});
