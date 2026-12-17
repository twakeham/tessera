import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";

/**
 * Only for Better Auth's CLI (`pnpm auth:schema`), which reads a config to generate `src/db/auth-schema.ts`. Keep its
 * options in step with `createAuth` in auth.ts wherever they change the tables (plugins, extra user fields).
 */
export const auth = betterAuth({
	database: drizzleAdapter({} as never, { provider: "pg" }),
	emailAndPassword: { enabled: true },
});
