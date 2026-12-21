import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "./components/Toasts";
import { ApiError } from "./lib/api";
import { keepAddressCurrent } from "./lib/address";
import { createAppRouter } from "./router";
import "./theme.css";
import "./styles.css";

// Tell components about cache changes before the browser does anything else (the default waits a
// tick), so inputs that show cached state, like a view's options, don't flick back after a click.
notifyManager.setScheduler(queueMicrotask);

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
keepAddressCurrent(router, queryClient);

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<ToastProvider>
				<RouterProvider router={router} />
			</ToastProvider>
		</QueryClientProvider>
	</StrictMode>,
);
