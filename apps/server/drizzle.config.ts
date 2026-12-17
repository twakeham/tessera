import { defineConfig } from "drizzle-kit";

// `pnpm db:generate` writes a migration for changes to src/db/schema.ts; the server applies them when it starts.
export default defineConfig({
	dialect: "postgresql",
	schema: "./src/db/schema.ts",
	out: "./drizzle",
});
