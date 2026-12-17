import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { defaultDataDir, openDb } from "./db";
import { seedDevAccount } from "./seed";

const production = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.TESSERA_DATA ?? defaultDataDir();
const secret = process.env.BETTER_AUTH_SECRET ?? (production ? "" : "tessera-development-secret-not-for-production");
if (!secret) throw new Error("Set BETTER_AUTH_SECRET: it signs sign-in sessions.");

const { db, close } = await openDb(dataDir);
const auth = createAuth(db, {
	secret,
	baseURL: process.env.BETTER_AUTH_URL ?? `http://localhost:${port}`,
	// The web app's dev and preview servers, and any set in TESSERA_ORIGINS (comma-separated).
	trustedOrigins: ["http://localhost:5173", "http://localhost:4173", ...(process.env.TESSERA_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean)],
});
if (!production && process.env.TESSERA_SEED !== "0") await seedDevAccount(db, auth);

const server = serve({ fetch: createApp({ db, auth }).fetch, port }, (info) => console.log(`Tessera server on http://localhost:${info.port} (data in ${dataDir})`));

for (const signal of ["SIGINT", "SIGTERM"] as const)
	process.on(signal, () => {
		server.close();
		void close().then(() => process.exit(0));
	});
