import { defineConfig } from "vitest/config";

// Each package and app has its own vitest.config.mts; `pnpm test` runs them all.
export default defineConfig({
	test: {
		projects: ["packages/*", "apps/*"],
	},
});
