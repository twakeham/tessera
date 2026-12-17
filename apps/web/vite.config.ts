import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [react()],
	server: {
		port: 5173,
		// The API runs separately in development (apps/server); production serves both from one place. The e2e tests
		// point it at their own server with TESSERA_API.
		proxy: { "/api": process.env.TESSERA_API ?? "http://localhost:3000" },
	},
});
