import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import type { Db } from "./db";
import * as schema from "./db/schema";
import { newId } from "./ids";
import { workspaceSlug } from "./slugs";

export interface AuthOptions {
	/** signs sessions; set BETTER_AUTH_SECRET in production */
	secret: string;
	/** where the API is reached, e.g. http://localhost:3000 */
	baseURL: string;
	/** web app origins allowed to sign in (the dev and preview servers) */
	trustedOrigins: string[];
}

/** "Ada Lovelace" → "Ada's workspace"; no name → "My workspace". */
export const workspaceName = (name: string): string => {
	const first = name.trim().split(/\s+/)[0];
	return first ? `${first}'s workspace` : "My workspace";
};

/**
 * Sign-in with email and password (Better Auth, sessions in cookies). Signing up also creates the person's first
 * workspace, with them as its owner. Keep the options that change tables in step with auth.config.ts.
 */
export function createAuth(db: Db, opts: AuthOptions) {
	return betterAuth({
		database: drizzleAdapter(db, { provider: "pg", schema }),
		secret: opts.secret,
		baseURL: opts.baseURL,
		trustedOrigins: opts.trustedOrigins,
		emailAndPassword: { enabled: true },
		databaseHooks: {
			user: {
				create: {
					after: async (u) => {
						const id = newId("ws");
						const name = workspaceName(u.name);
						await db.insert(schema.workspace).values({ id, name, slug: await workspaceSlug(db, name) });
						await db.insert(schema.member).values({ workspaceId: id, userId: u.id, role: "owner" });
					},
				},
			},
		},
	});
}

export type Auth = ReturnType<typeof createAuth>;
