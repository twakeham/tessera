/**
 * Views in use: the app's (from the working definition, so a builder sees the draft's), each person's own, and their
 * tweaks to the app's views. Tweaks and changes to someone's own views show at once and are saved shortly after.
 */
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { ALL_VIEW, applyTweaks, fitTweaks, hasTweaks, readAppViews, tweaksBetween, typeAllView, typeViews, viewPlace, type AppView, type ViewTweaks } from "@tessera/core/appViews";
import type { AppDefinition } from "@tessera/core/appDesign";
import type { EntityTypeDef } from "@tessera/core/types";
import type { ViewContext, ViewDef } from "@tessera/core/views";
import { useMemo } from "react";
import { useToast } from "../components/Toasts";
import { api } from "./api";

export interface MyViews {
	views: AppView[];
	/** by view id ("all:<type>" for a type's own table) */
	tweaks: Record<string, ViewTweaks>;
}

export const myViewsQuery = (appId: string) => queryOptions({ queryKey: ["my-views", appId], queryFn: () => api<MyViews>(`/api/apps/${appId}/my-views`) });

/** A view as shown, and whose it is: a type's own table, the app's, or this person's. */
export interface ShownView extends AppView {
	source: "type" | "app" | "mine";
}

const shown = (v: AppView, source: ShownView["source"]): ShownView => ({ ...v, source });

/** The app's views, with ids. */
export const appViewsOf = (def: AppDefinition): AppView[] => readAppViews(def.views);

/** A view by id: a type's own table ("all:<type>"), one of the app's, or one of this person's. */
export function findView(def: AppDefinition, mine: AppView[], id: string): ShownView | undefined {
	if (id.startsWith(ALL_VIEW)) {
		const type = def.types.find((t) => t.key === id.slice(ALL_VIEW.length));
		return type ? shown(typeAllView(type), "type") : undefined;
	}
	const app = appViewsOf(def).find((v) => v.id === id);
	if (app) return shown(app, "app");
	const own = mine.find((v) => v.id === id);
	return own ? shown(own, "mine") : undefined;
}

/** A type's tabs: its default view, the app's others listed under it, then this person's. */
export function tabsOf(type: EntityTypeDef, def: AppDefinition, mine: AppView[]): ShownView[] {
	const app = typeViews(type, appViewsOf(def), def.types, def.groups).map((v) => shown(v, v.id.startsWith(ALL_VIEW) ? "type" : "app"));
	const own = mine.filter((v) => {
		const p = viewPlace(v.def, def.types, def.groups);
		return p.kind === "type" && p.key === type.key;
	});
	return [...app, ...own.map((v) => shown(v, "mine"))];
}

/** The views listed under a group, or (`group` null) in the Views section: the app's, then this person's. */
export function listedViews(def: AppDefinition, mine: AppView[], group: string | null): ShownView[] {
	const here = (v: AppView) => {
		const p = viewPlace(v.def, def.types, def.groups);
		return group === null ? p.kind === "views" : p.kind === "group" && p.key === group;
	};
	return [...appViewsOf(def).filter(here).map((v) => shown(v, "app")), ...mine.filter(here).map((v) => shown(v, "mine"))];
}

/** Waiting saves, by "<app>|<what>", so quick changes are sent once (and at once if the page is closed). */
const timers = new Map<string, number>();
const waiting = new Map<string, () => Promise<unknown>>();
const later = (key: string, run: () => Promise<unknown>) => {
	window.clearTimeout(timers.get(key));
	waiting.set(key, run);
	timers.set(
		key,
		window.setTimeout(() => {
			waiting.delete(key);
			void run();
		}, 500),
	);
};
window.addEventListener("pagehide", () => {
	for (const [key, run] of waiting) {
		window.clearTimeout(timers.get(key));
		void run();
	}
	waiting.clear();
});

/** This person's own views of an app and their tweaks, with ways to change them. */
export function useMyViews(appId: string) {
	const qc = useQueryClient();
	const toast = useToast();
	const q = useQuery(myViewsQuery(appId));
	return useMemo(() => {
		const key = myViewsQuery(appId).queryKey;
		const current = () => qc.getQueryData<MyViews>(key) ?? { views: [], tweaks: {} };
		const set = (fn: (m: MyViews) => MyViews) => qc.setQueryData<MyViews>(key, (m) => fn(m ?? { views: [], tweaks: {} }));
		const fail = (e: unknown) => {
			toast.show({ message: (e as Error).message, tone: "error" });
			void qc.invalidateQueries({ queryKey: key });
		};
		const create = async (v: { name: string; icon?: string; def: ViewDef }): Promise<AppView> => {
			const made = await api<AppView>(`/api/apps/${appId}/my-views`, { method: "POST", json: v }).catch((e) => {
				fail(e);
				throw e;
			});
			set((m) => ({ ...m, views: [...m.views, made] }));
			return made;
		};
		return {
			loaded: !!q.data,
			views: q.data?.views ?? [],
			tweaks: q.data?.tweaks ?? {},
			/** Someone's tweaks to one of the app's views (none: Reset). */
			setTweaks(viewId: string, tweaks: ViewTweaks) {
				set((m) => {
					const next = { ...m.tweaks };
					if (hasTweaks(tweaks)) next[viewId] = tweaks;
					else delete next[viewId];
					return { ...m, tweaks: next };
				});
				later(`${appId}|t|${viewId}`, () =>
					api(`/api/apps/${appId}/my-views/tweaks/${encodeURIComponent(viewId)}`, { method: "PUT", keepalive: true, json: { tweaks: current().tweaks[viewId] ?? {} } }).catch(fail),
				);
			},
			create,
			/** Change one of their views: its name, icon or definition. */
			change(id: string, patch: { name?: string; icon?: string | null; def?: ViewDef }) {
				set((m) => ({ ...m, views: m.views.map((v) => (v.id === id ? withPatch(v, patch) : v)) }));
				later(`${appId}|v|${id}`, async () => {
					const v = current().views.find((x) => x.id === id);
					if (v) await api(`/api/apps/${appId}/my-views/${id}`, { method: "PATCH", keepalive: true, json: { name: v.name, icon: v.icon ?? null, def: v.def } }).catch(fail);
				});
			},
			/** Delete one of their views, with Undo (which makes it again). */
			async remove(v: AppView) {
				window.clearTimeout(timers.get(`${appId}|v|${v.id}`));
				waiting.delete(`${appId}|v|${v.id}`);
				set((m) => ({ ...m, views: m.views.filter((x) => x.id !== v.id) }));
				await api(`/api/apps/${appId}/my-views/${v.id}`, { method: "DELETE" }).catch(fail);
				toast.show({ message: `Deleted “${v.name}”.`, action: { label: "Undo", run: () => void create({ name: v.name, ...(v.icon ? { icon: v.icon } : {}), def: v.def }) } });
			},
		};
	}, [appId, qc, toast, q.data]);
}

export type MyViewsApi = ReturnType<typeof useMyViews>;

const withPatch = (v: AppView, patch: { name?: string; icon?: string | null; def?: ViewDef }): AppView => {
	const out: AppView = { ...v, ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.def ? { def: patch.def } : {}) };
	if (patch.icon === null) delete out.icon;
	else if (patch.icon !== undefined) out.icon = patch.icon;
	return out;
};

/**
 * A view as this person sees it: the app's with their tweaks (those that still fit) laid over it, or their own as it
 * is. `change` takes the whole new definition: for the app's views it's kept as tweaks; their own views change.
 */
export function useViewState(view: ShownView | undefined, my: MyViewsApi, ctx: Pick<ViewContext, "types" | "groups">) {
	const raw = view && view.source !== "mine" ? my.tweaks[view.id] : undefined;
	return useMemo(() => {
		if (!view) return undefined;
		if (view.source === "mine") return { def: view.def, modified: false, change: (next: ViewDef) => my.change(view.id, { def: next }), reset: () => {} };
		const fitted = raw ? fitTweaks(raw, view.def, ctx) : {};
		return {
			def: applyTweaks(view.def, fitted),
			modified: hasTweaks(fitted),
			change: (next: ViewDef) => my.setTweaks(view.id, tweaksBetween(view.def, next)),
			reset: () => my.setTweaks(view.id, {}),
		};
	}, [view, raw, my, ctx]);
}
