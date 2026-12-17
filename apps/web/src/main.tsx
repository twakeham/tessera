import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "./components/Toasts";
import { ApiError } from "./lib/api";
import { createAppRouter } from "./router";
import "./theme.css";
import "./styles.css";

const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 30_000,
			// Retry only what might work next time: not "sign in first" or "no such app".
			retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
		},
	},
});
const router = createAppRouter(queryClient);

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<ToastProvider>
				<RouterProvider router={router} />
			</ToastProvider>
		</QueryClientProvider>
	</StrictMode>,
);
