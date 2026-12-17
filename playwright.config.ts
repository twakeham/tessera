import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests against the production build of the web app (`vite preview`, so run `pnpm build` first; `pnpm check`
 * does) and the server on a fresh in-memory database. Locally they use the installed Microsoft Edge, so no browser
 * download is needed; set PW_CHANNEL to use another (e.g. "chrome"), or leave it empty in CI after `playwright install`.
 */
const channel = process.env.PW_CHANNEL ?? (process.env.CI ? undefined : "msedge");

export default defineConfig({
	testDir: "e2e",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? "github" : "list",
	use: {
		baseURL: "http://localhost:4173",
		...(channel ? { channel } : {}),
		trace: "retain-on-failure",
	},
	webServer: [
		// Their own ports (3100 and 4173), so they can run while `pnpm dev` (3000 and 5173) is running.
		{
			command: "pnpm --filter @tessera/server start",
			url: "http://localhost:3100/api/health",
			env: { TESSERA_DATA: "memory://", PORT: "3100" },
			reuseExistingServer: false,
			timeout: 60_000,
		},
		{
			command: "pnpm --filter @tessera/web preview --port 4173 --strictPort",
			url: "http://localhost:4173",
			env: { TESSERA_API: "http://localhost:3100" },
			reuseExistingServer: false,
			timeout: 60_000,
		},
	],
});
