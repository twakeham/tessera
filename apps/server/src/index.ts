import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { defaultDataDir, openDb } from "./db";

const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.TESSERA_DATA ?? defaultDataDir();

const { db, close } = await openDb(dataDir);
const server = serve({ fetch: createApp(db).fetch, port }, (info) => console.log(`Tessera server on http://localhost:${info.port} (data in ${dataDir})`));

for (const signal of ["SIGINT", "SIGTERM"] as const)
	process.on(signal, () => {
		server.close();
		void close().then(() => process.exit(0));
	});
