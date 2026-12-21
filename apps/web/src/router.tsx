import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, createRoute, createRouter, Link, notFound, Outlet, redirect } from "@tanstack/react-router";
import { appRoute as routeInApp } from "@tessera/core/urls";
import { addressRewrite, urlData } from "./lib/address";
import { api, ApiError, appQuery, appsQuery, meQuery, recordsQuery } from "./lib/api";
import { myViewsQuery } from "./lib/views";
import { AppLayout, EmptyApp } from "./pages/AppLayout";
import { AppSettingsPage } from "./pages/build/AppSettingsPage";
import { GroupPage } from "./pages/build/GroupPage";
import { TypeGeneralPage } from "./pages/build/TypeGeneralPage";
import { TypeFieldsPage } from "./pages/build/TypeFieldsPage";
import { TypeRelationshipsPage } from "./pages/build/TypeRelationshipsPage";
import { TypeDisplayPage } from "./pages/build/TypeDisplayPage";
import { TypeLayoutPage } from "./pages/build/TypeLayoutPage";
import { RecordPage } from "./pages/RecordPage";
import { SignInPage } from "./pages/SignIn";
import { TypePage, ViewPage } from "./pages/TypePage";
import { WorkspaceHome } from "./pages/WorkspaceHome";

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
	component: Outlet,
	notFoundComponent: () => (
		<main className="ts-pad">
			<h1>Not found</h1>
			<p className="ts-muted">
				There's nothing here. <Link to="/">Go home</Link>
			</p>
		</main>
	),
	errorComponent: ({ error }) => (
		<main className="ts-pad">
			<h1>Something went wrong</h1>
			<p className="ts-error">{error instanceof Error ? error.message : String(error)}</p>
			<p>
				<Link to="/">Go home</Link>
			</p>
		</main>
	),
});

const nextSearch = (s: Record<string, unknown>): { next?: string } => (typeof s.next === "string" ? { next: s.next } : {});

const signInRoute = createRoute({ getParentRoute: () => rootRoute, path: "/sign-in", validateSearch: nextSearch, component: () => <SignInPage mode="sign-in" next={signInRoute.useSearch().next} /> });
const signUpRoute = createRoute({ getParentRoute: () => rootRoute, path: "/sign-up", validateSearch: nextSearch, component: () => <SignInPage mode="sign-up" next={signUpRoute.useSearch().next} /> });

/** Everything that needs someone signed in: sends anyone else to sign in, then back. */
const authedRoute = createRoute({
	getParentRoute: () => rootRoute,
	id: "authed",
	beforeLoad: async ({ context, location }) => {
		try {
			return { me: await context.queryClient.ensureQueryData(meQuery) };
		} catch (e) {
			if (e instanceof ApiError && e.status === 401) throw redirect({ to: "/sign-in", search: location.href === "/" ? {} : { next: location.publicHref.startsWith("/go/") ? location.publicHref.slice(3) : location.publicHref } });
			throw e;
		}
	},
});

/** Home is the first workspace. */
const indexRoute = createRoute({
	getParentRoute: () => authedRoute,
	path: "/",
	beforeLoad: ({ context }) => {
		const ws = context.me.workspaces[0];
		if (ws) throw redirect({ to: "/w/$ws", params: { ws: ws.id } });
	},
	component: () => <p className="ts-muted ts-pad">You're not in any workspace yet.</p>,
});

const workspaceRoute = createRoute({ getParentRoute: () => authedRoute, path: "/w/$ws", component: WorkspaceHome });

/**
 * A readable address the router hasn't made itself (typed, bookmarked, from a link elsewhere): the workspace and app
 * by their slugs (now or before), then what's in the app by its type, view or record, and on to that route.
 */
const goRoute = createRoute({
	getParentRoute: () => authedRoute,
	path: "/go/$",
	beforeLoad: async ({ context, params }) => {
		const [wsSlug, appSlug, ...rest] = (params._splat ?? "").split("/").filter(Boolean);
		if (!wsSlug) throw redirect({ to: "/", replace: true });
		const qc = context.queryClient;
		const known = context.me.workspaces.find((w) => w.slug === wsSlug);
		let ws = known?.id;
		let appId: string | undefined;
		if (!ws || appSlug) {
			const found = await api<{ workspace: { id: string }; app?: { id: string } }>(`/api/resolve?ws=${encodeURIComponent(wsSlug)}${appSlug ? `&app=${encodeURIComponent(appSlug)}` : ""}`).catch(() => null);
			if (!found) throw notFound();
			ws = found.workspace.id;
			appId = found.app?.id;
		}
		if (!appSlug) throw redirect({ to: "/w/$ws", params: { ws }, replace: true });
		if (!appId) throw notFound();
		await Promise.all([qc.ensureQueryData(appQuery(appId)), qc.ensureQueryData(recordsQuery(appId)), qc.ensureQueryData(myViewsQuery(appId)), qc.ensureQueryData(appsQuery(ws))]);
		const app = urlData(qc).apps.find((a) => a.id === appId);
		const route = app && routeInApp(app, rest);
		if (!route) throw notFound();
		throw redirect({ href: route, replace: true });
	},
});

const appRoute = createRoute({
	getParentRoute: () => authedRoute,
	path: "/a/$app",
	loader: ({ context, params }) => context.queryClient.ensureQueryData(appQuery(params.app)),
	component: AppLayout,
});

/** An app opens on its first type. */
const appIndexRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/",
	beforeLoad: async ({ context, params }) => {
		const app = await context.queryClient.ensureQueryData(appQuery(params.app));
		const first = app.definition.groups.flatMap((g) => app.definition.types.filter((t) => t.group === g.key))[0] ?? app.definition.types[0];
		if (first) throw redirect({ to: "/a/$app/t/$type", params: { app: params.app, type: first.key }, replace: true });
	},
	component: EmptyApp,
});

const typeRoute = createRoute({ getParentRoute: () => appRoute, path: "/t/$type", component: TypePage });

const viewRoute = createRoute({ getParentRoute: () => appRoute, path: "/v/$view", component: ViewPage });

const recordRoute = createRoute({ getParentRoute: () => appRoute, path: "/r/$id", component: RecordPage });

const appSettingsRoute = createRoute({ getParentRoute: () => appRoute, path: "/edit", component: AppSettingsPage });
const groupSettingsRoute = createRoute({ getParentRoute: () => appRoute, path: "/edit/g/$group", component: GroupPage });
const typeGeneralRoute = createRoute({ getParentRoute: () => appRoute, path: "/edit/t/$type", component: TypeGeneralPage });
const typeFieldsRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/edit/t/$type/fields",
	// The chosen field, by key (a new field's key is "" until it has a label).
	validateSearch: (s: Record<string, unknown>): { field?: string } => (typeof s.field === "string" ? { field: s.field } : {}),
	component: TypeFieldsPage,
});
const typeRelationshipsRoute = createRoute({ getParentRoute: () => appRoute, path: "/edit/t/$type/relationships", component: TypeRelationshipsPage });
const typeDisplayRoute = createRoute({ getParentRoute: () => appRoute, path: "/edit/t/$type/display", component: TypeDisplayPage });
const typeLayoutRoute = createRoute({ getParentRoute: () => appRoute, path: "/edit/t/$type/layout", component: TypeLayoutPage });

const routeTree = rootRoute.addChildren([
	signInRoute,
	signUpRoute,
	authedRoute.addChildren([
		indexRoute,
		workspaceRoute,
		goRoute,
		appRoute.addChildren([appIndexRoute, typeRoute, viewRoute, recordRoute, appSettingsRoute, groupSettingsRoute, typeGeneralRoute, typeFieldsRoute, typeRelationshipsRoute, typeDisplayRoute, typeLayoutRoute]),
	]),
]);

export const createAppRouter = (queryClient: QueryClient) =>
	createRouter({ routeTree, context: { queryClient }, defaultPreload: "intent", defaultPreloadStaleTime: 0, rewrite: addressRewrite(queryClient) });

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof createAppRouter>;
	}
}
