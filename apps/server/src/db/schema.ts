import { doublePrecision, index, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

export * from "./auth-schema";

/** A team's space: its members, apps and data. */
export const workspace = pgTable("workspace", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	/** WorkspacePrefs (currency, date format, financial year, week start) */
	prefs: jsonb("prefs").notNull().default({}),
	createdAt: timestamp("created_at").defaultNow().notNull(),
});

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

/** An app in a workspace. Its definition (groups, types, workflows, views) is one JSON document: `AppDefinition`. */
export const app = pgTable(
	"app",
	{
		id: text("id").primaryKey(),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		icon: text("icon").notNull(),
		color: text("color"),
		/** the pack it was installed from, if any */
		pack: text("pack"),
		definition: jsonb("definition").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(t) => [index("app_workspace_idx").on(t.workspaceId)],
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
	(t) => [index("record_app_type_idx").on(t.appId, t.type), index("record_workspace_idx").on(t.workspaceId)],
);
