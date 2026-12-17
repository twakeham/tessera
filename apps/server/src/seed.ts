import { GALLERY } from "@tessera/core/gallery";
import { eq } from "drizzle-orm";
import { installPackApp } from "./app";
import type { Auth } from "./auth";
import type { Db } from "./db";
import { app, member, user } from "./db/schema";

/** The development account: signed in with by you and the end-to-end tests. Never created in production. */
export const DEV_ACCOUNT = { email: "dev@tessera.local", password: "tessera-dev", name: "Dev User" };

/**
 * Makes sure the development account exists, and that its workspace has an app (the Project delivery pack, with its
 * example records) the first time.
 */
export async function seedDevAccount(db: Db, auth: Auth): Promise<void> {
	let u = (await db.select().from(user).where(eq(user.email, DEV_ACCOUNT.email)))[0];
	if (!u) {
		await auth.api.signUpEmail({ body: DEV_ACCOUNT });
		u = (await db.select().from(user).where(eq(user.email, DEV_ACCOUNT.email)))[0];
	}
	const ws = (await db.select({ id: member.workspaceId }).from(member).where(eq(member.userId, u.id)))[0];
	if (!ws) return;
	const hasApp = (await db.select({ id: app.id }).from(app).where(eq(app.workspaceId, ws.id)).limit(1)).length > 0;
	const pack = GALLERY.find((p) => p.id === "project-delivery");
	if (!hasApp && pack) await installPackApp(db, ws.id, u.id, pack);
}
