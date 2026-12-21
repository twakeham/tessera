import { doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

export * from "./auth-schema";

/** A team's space: its members, apps and data. */
export const workspace = pgTable(
	"workspace",
	{
		id: text("id").primaryKey(),
		name: text("name").notNull(),
		/** its web address ("/acme"); set when it's made (and for older ones, when the server starts) */
		slug: text("slug"),
		/** WorkspacePrefs (currency, date format, financial year, week start) */
		prefs: jsonb("prefs").notNull().default({}),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [uniqueIndex("workspace_slug_idx").on(t.slug)],
);

/** Who belongs to a workspace, and as what ("owner" for now). */
export const member = pgTable(
	"member",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("member_user_idx").on(t.userId)],
);

/**
 * An app in a workspace. Its definition (groups, types, workflows, views) is one JSON document: `AppDefinition`.
 * Builders change a draft (`draft`: an `AppDesign`, its settings and definition), shared by them, until they publish
 * it; each publish keeps the version it replaces in `app_version`. `draftRevision` goes up with every change to the
 * draft, so a stale editor's save is refused rather than overwriting someone else's.
 */
export const app = pgTable(
	"app",
	{
		id: text("id").primaryKey(),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** its web address within the workspace ("/acme/project-delivery") */
		slug: text("slug"),
		icon: text("icon").notNull(),
		color: text("color"),
		/** the pack it was installed from, if any */
		pack: text("pack"),
		definition: jsonb("definition").notNull(),
		/** the published version's number (1 when installed) */
		version: integer("version").notNull().default(1),
		draft: jsonb("draft"),
		draftRevision: integer("draft_revision").notNull().default(0),
		draftUpdatedAt: timestamp("draft_updated_at"),
		draftUpdatedBy: text("draft_updated_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(t) => [index("app_workspace_idx").on(t.workspaceId), uniqueIndex("app_workspace_slug_idx").on(t.workspaceId, t.slug)],
);

/** A published version of an app's design, kept when a newer one replaces it (for history and, later, rolling back). */
export const appVersion = pgTable(
	"app_version",
	{
		appId: text("app_id")
			.notNull()
			.references(() => app.id, { onDelete: "cascade" }),
		version: integer("version").notNull(),
		name: text("name").notNull(),
		icon: text("icon").notNull(),
		color: text("color"),
		definition: jsonb("definition").notNull(),
		/** when it was replaced, and by whom */
		replacedAt: timestamp("replaced_at").defaultNow().notNull(),
		replacedBy: text("replaced_by").references(() => user.id, { onDelete: "set null" }),
	},
	(t) => [primaryKey({ columns: [t.appId, t.version] })],
);

/**
 * A record of one of an app's types. Its field values are JSON, by field key; relations hold the target records' IDs
 * (`LinkRef`). Deleting a record marks it deleted, so it can be restored (Undo).
 */
export const record = pgTable(
	"record",
	{
		id: text("id").primaryKey(),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		appId: text("app_id")
			.notNull()
			.references(() => app.id, { onDelete: "cascade" }),
		type: text("type").notNull(),
		name: text("name").notNull(),
		/** a short code, unique in its app and fixed when it's made: the end of its web address ("…-7k2p") */
		code: text("code"),
		status: text("status"),
		tags: text("tags").array().notNull().default([]),
		/** position among its siblings, for types with a parent */
		order: doublePrecision("order"),
		fields: jsonb("fields").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		deletedAt: timestamp("deleted_at"),
	},
	(t) => [index("record_app_type_idx").on(t.appId, t.type), index("record_workspace_idx").on(t.workspaceId), uniqueIndex("record_app_code_idx").on(t.appId, t.code)],
);

/**
 * Web addresses something used to have, so old links keep working: a workspace's or app's earlier slugs (`kind`
 * "workspace", `scope` ""; "app", the workspace), and a type's or view's from before it was renamed ("type" / "view",
 * the app). `target` is what it was: the workspace's or app's id, the type's key or the view's id.
 */
export const oldSlug = pgTable(
	"old_slug",
	{
		kind: text("kind").notNull(),
		scope: text("scope").notNull(),
		slug: text("slug").notNull(),
		target: text("target").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [primaryKey({ columns: [t.kind, t.scope, t.slug] })],
);

/**
 * A person's saved layout components ("Saved" in the Layout tab's palette): frames, columns or tabs they reuse in any
 * type of any app. `clip` is a `LayoutClip`: the part, and the definitions of the fields it places.
 */
export const layoutComponent = pgTable(
	"layout_component",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		icon: text("icon").notNull(),
		clip: jsonb("clip").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(t) => [index("layout_component_user_idx").on(t.userId)],
);

/** Someone's own views of an app ("Save as my view"): seen only by them. `def` is a `ViewDef`. */
export const personalView = pgTable(
	"personal_view",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		appId: text("app_id")
			.notNull()
			.references(() => app.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		icon: text("icon"),
		def: jsonb("def").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(t) => [index("personal_view_user_app_idx").on(t.userId, t.appId)],
);

/**
 * Someone's tweaks to one of an app's views (filters, sorting, columns...), laid over it while they use it: a
 * `ViewTweaks`. `view` is the app view's id, or "all:<type>" for a type's own table.
 */
export const viewTweaks = pgTable(
	"view_tweaks",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		appId: text("app_id")
			.notNull()
			.references(() => app.id, { onDelete: "cascade" }),
		view: text("view").notNull(),
		tweaks: jsonb("tweaks").notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.appId, t.view] })],
);
