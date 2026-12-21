/**
 * Readable web addresses in the browser. The app's routes keep their ids (`/a/<app>/r/<record>`, which still work as
 * addresses); the router shows them as `/acme/project-delivery/tasks/write-the-launch-faq-7k2p` (the output rewrite),
 * from what's already loaded, and reads them back (the input rewrite): straight away for an address it made, otherwise
 * through `/go/…`, which loads what it needs, works out the route and goes there.
 */
import type { QueryClient } from "@tanstack/react-query";
import type { AnyRouter, LocationRewrite } from "@tanstack/react-router";
import { prettyPath, type UrlApp, type UrlData } from "@tessera/core/urls";
import { appsQuery, meQuery, recordsQuery, type AppDetail, type AppSummary, type Me, type RecordOut } from "./api";
import { myViewsQuery, type MyViews } from "./views";

/** What the addresses are made from: whatever's been loaded of workspaces, apps, records and someone's own views. */
export function urlData(qc: QueryClient): UrlData {
	const me = qc.getQueryData<Me>(meQuery.queryKey);
	const apps = new Map<string, UrlApp>();
	for (const [key, list] of qc.getQueriesData<AppSummary[]>({ queryKey: ["apps"] })) {
		const ws = key[1] as string;
		for (const a of list ?? []) apps.set(a.id, { id: a.id, slug: a.slug, workspaceId: ws });
	}
	const workspaces = (me?.workspaces ?? []).map((w) => ({ id: w.id, slug: w.slug }));
	for (const [key, a] of qc.getQueriesData<AppDetail>({ queryKey: ["app"] })) {
		if (!a || key.length !== 2) continue;
		if (!workspaces.some((w) => w.id === a.workspaceId)) workspaces.push({ id: a.workspaceId, slug: a.workspaceSlug });
		apps.set(a.id, {
			id: a.id,
			slug: a.slug,
			workspaceId: a.workspaceId,
			definition: a.definition,
			draft: a.draft?.design.definition ?? null,
			aliases: a.aliases,
			mine: qc.getQueryData<MyViews>(myViewsQuery(a.id).queryKey)?.views,
			records: qc.getQueryData<RecordOut[]>(recordsQuery(a.id).queryKey),
		});
	}
	return { workspaces, apps: [...apps.values()] };
}

/** Addresses the app's routes have and readable ones don't: these are left as they are. */
const ROUTE_WORDS = new Set(["a", "w", "go", "sign-in", "sign-up", "api"]);
const isRouteAddress = (path: string) => path === "/" || ROUTE_WORDS.has(path.split("/")[1] ?? "");

/** Readable addresses made so far, and the routes they stand for. */
const routes = new Map<string, string>();

/** The router's rewrites between its routes and readable addresses. */
export function addressRewrite(qc: QueryClient): LocationRewrite {
	return {
		input: ({ url }) => {
			if (isRouteAddress(url.pathname)) return undefined;
			const route = routes.get(url.pathname);
			url.pathname = route ?? `/go${url.pathname}`;
			return url;
		},
		output: ({ url }) => {
			const pretty = prettyPath(url.pathname, urlData(qc));
			if (!pretty) return undefined;
			routes.set(pretty, url.pathname);
			url.pathname = pretty;
			return url;
		},
	};
}

/**
 * Keep the address bar readable as things load or change (a record renamed, its records arriving): when the current
 * route's address would now read differently, it's replaced in place.
 */
export function keepAddressCurrent(router: AnyRouter, qc: QueryClient) {
	let pending = 0;
	const sync = () => {
		pending = 0;
		const loc = router.state.location;
		const pretty = prettyPath(loc.pathname, urlData(qc));
		if (!pretty || pretty === window.location.pathname) return;
		routes.set(pretty, loc.pathname);
		router.history.replace(pretty + window.location.search + window.location.hash, router.history.location.state);
	};
	qc.getQueryCache().subscribe(() => {
		if (!pending) pending = window.setTimeout(sync, 50);
	});
	router.subscribe("onResolved", () => {
		if (!pending) pending = window.setTimeout(sync, 50);
	});
}
