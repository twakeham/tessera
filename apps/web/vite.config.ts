import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [react()],
	server: {
		port: 5173,
		// The API runs separately in development (apps/server); production serves both from one place.
		proxy: { "/api": "http://localhost:3000" },
	},
});
