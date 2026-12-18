/**
 * Edit app: a builder's working copy of an app's draft. Edits change it at once (so the app shows the draft straight
 * away) and are saved to the server shortly after, as the whole design, with the revision it was based on: if another
 * builder saved in between, the server refuses it and this copy is replaced by theirs. Undo and redo are for this
 * browser tab.
 */
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { designChanges, designIssues, type AppDesign, type DesignIssue } from "@tessera/core/appDesign";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useToast } from "../components/Toasts";
import { api, ApiError, appQuery, type AppDetail } from "./api";

/** Sent with record changes in Edit app, so the server checks them against the draft. */
export const DRAFT_HEADER = "x-tessera-draft";

interface Session {
	/** what's published */
	base: AppDesign;
	/** the draft as edited here */
	design: AppDesign;
	/** the server's revision of the draft this copy is based on */
	revision: number;
	/** changes not yet sent */
	pending: boolean;
	saving: boolean;
	/** earlier designs (undo) and undone ones (redo) */
	past: AppDesign[];
	future: AppDesign[];
	/** the last change's tag and time, so typing into one box is one undo step */
	lastTag?: string;
	lastAt: number;
}

const EDITING_KEY = "tessera:editing";
const editing = new Set<string>(JSON.parse(sessionStorage.getItem(EDITING_KEY) ?? "[]") as string[]);
const sessions = new Map<string, Session>();
const timers = new Map<string, number>();
const listeners = new Set<() => void>();

const emit = () => {
	for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
	listeners.add(l);
	return () => listeners.delete(l);
};
const update = (appId: string, patch: Partial<Session>) => {
	const s = sessions.get(appId);
	if (s) sessions.set(appId, { ...s, ...patch });
	emit();
};

/** What's published, as a design. */
export const publishedDesign = (a: AppDetail): AppDesign => ({ name: a.name, icon: a.icon, color: a.color, definition: a.definition });

function startSession(a: AppDetail) {
	const base = publishedDesign(a);
	sessions.set(a.id, { base, design: a.draft?.design ?? base, revision: a.draftRevision ?? 0, pending: false, saving: false, past: [], future: [], lastAt: 0 });
	emit();
}

/** Turn Edit app on or off for an app (remembered for this tab). Turning it off keeps the draft. */
export function setEditing(appId: string, on: boolean) {
	if (on) {
		editing.add(appId);
		// Start again from the server's draft, unless there are changes here still to save.
		const s = sessions.get(appId);
		if (s && !s.pending && !s.saving) sessions.delete(appId);
	} else editing.delete(appId);
	sessionStorage.setItem(EDITING_KEY, JSON.stringify([...editing]));
	emit();
}

/** Whether Edit app is on for an app (for someone who can build it). */
export function useEditing(appId: string): boolean {
	const on = useSyncExternalStore(subscribe, () => editing.has(appId));
	const canBuild = useQuery(appQuery(appId)).data?.canBuild ?? false;
	return on && canBuild;
}

/**
 * The app as this person sees it: in Edit app, with the draft's settings and definition; otherwise as published.
 * Starts the draft session when Edit app is turned on.
 */
export function useWorkingApp(appId: string): { app?: AppDetail; error: Error | null } {
	const q = useQuery(appQuery(appId));
	const on = useEditing(appId);
	const session = useSyncExternalStore(subscribe, () => sessions.get(appId));
	useEffect(() => {
		if (on && q.data && !sessions.has(appId)) startSession(q.data);
	}, [on, q.data, appId]);
	const app = useMemo(() => (q.data && on && session ? { ...q.data, ...session.design } : q.data), [q.data, on, session]);
	return { app, error: q.error };
}

async function save(appId: string, qc: QueryClient, notify: (m: string) => void): Promise<void> {
	const s = sessions.get(appId);
	if (!s || !s.pending || s.saving) return;
	update(appId, { saving: true, pending: false });
	const sent = s.design;
	try {
		const res = await api<{ revision: number }>(`/api/apps/${appId}/draft`, { method: "PUT", json: { design: sent, revision: s.revision } });
		update(appId, { revision: res.revision, saving: false });
		qc.setQueryData(appQuery(appId).queryKey, (a) => (a ? { ...a, draft: { design: sent, revision: res.revision, updatedAt: new Date().toISOString(), updatedBy: null }, draftRevision: res.revision } : a));
	} catch (e) {
		if (e instanceof ApiError && e.status === 409) {
			startSession(await qc.fetchQuery({ ...appQuery(appId), staleTime: 0 }));
			notify(e.message);
			return;
		}
		update(appId, { saving: false, pending: true });
		notify((e as Error).message);
		return;
	}
	// Changes made while it was saving.
	if (sessions.get(appId)?.pending) await save(appId, qc, notify);
}

/** Send anything not yet saved, and wait for it. */
async function flush(appId: string, qc: QueryClient, notify: (m: string) => void) {
	window.clearTimeout(timers.get(appId));
	for (let i = 0; i < 50; i++) {
		const s = sessions.get(appId);
		if (!s || (!s.pending && !s.saving)) return;
		if (s.pending && !s.saving) await save(appId, qc, notify);
		else await new Promise((r) => setTimeout(r, 50));
	}
}

/** How each app's draft is flushed (set by the editor), so record changes can wait for the draft to be saved. */
const flushers = new Map<string, () => Promise<void>>();

/** Wait until the app's draft is saved: the server checks records in Edit app against the saved draft. */
export async function draftSaved(appId: string): Promise<void> {
	await flushers.get(appId)?.();
}

window.addEventListener("beforeunload", (e) => {
	if ([...sessions.values()].some((s) => s.pending || s.saving)) e.preventDefault();
});

/** The draft being edited (undefined until Edit app is on and the app has loaded), and what can be done to it. */
export function useDraft(appId: string) {
	const s = useSyncExternalStore(subscribe, () => sessions.get(appId));
	const on = useEditing(appId);
	const qc = useQueryClient();
	const toast = useToast();
	return useMemo(() => {
		if (!s || !on) return undefined;
		const notify = (message: string) => toast.show({ message, tone: "error" });
		flushers.set(appId, () => flush(appId, qc, notify));
		const schedule = () => {
			window.clearTimeout(timers.get(appId));
			timers.set(appId, window.setTimeout(() => void save(appId, qc, notify), 400));
		};
		return {
			...s,
			/**
			 * Change the draft: `fn` gets a copy to change (or returns a new one). Changes with the same `tag` in quick
			 * succession (typing into one box) are one undo step.
			 */
			change(fn: (d: AppDesign) => AppDesign | void, tag?: string) {
				const cur = sessions.get(appId)!;
				const copy = structuredClone(cur.design);
				const next = fn(copy) ?? copy;
				const now = Date.now();
				const merge = !!tag && tag === cur.lastTag && now - cur.lastAt < 1500;
				update(appId, { design: next, pending: true, past: merge ? cur.past : [...cur.past.slice(-99), cur.design], future: [], lastTag: tag, lastAt: now });
				schedule();
			},
			undo() {
				const cur = sessions.get(appId)!;
				const prev = cur.past[cur.past.length - 1];
				if (!prev) return;
				update(appId, { design: prev, past: cur.past.slice(0, -1), future: [...cur.future, cur.design], pending: true, lastTag: undefined });
				schedule();
			},
			redo() {
				const cur = sessions.get(appId)!;
				const next = cur.future[cur.future.length - 1];
				if (!next) return;
				update(appId, { design: next, future: cur.future.slice(0, -1), past: [...cur.past, cur.design], pending: true, lastTag: undefined });
				schedule();
			},
			/** Throw the draft away (for every builder): back to what's published. */
			async discard() {
				window.clearTimeout(timers.get(appId));
				const res = await api<{ revision: number }>(`/api/apps/${appId}/draft`, { method: "DELETE" });
				const cur = sessions.get(appId)!;
				sessions.set(appId, { ...cur, design: cur.base, revision: res.revision, pending: false, past: [], future: [], lastTag: undefined });
				emit();
				qc.setQueryData(appQuery(appId).queryKey, (a) => (a ? { ...a, draft: null, draftRevision: res.revision } : a));
			},
			/** Publish the draft: it becomes the app for everyone. */
			async publish(): Promise<AppDetail> {
				await flush(appId, qc, notify);
				const cur = sessions.get(appId)!;
				const app = await api<AppDetail>(`/api/apps/${appId}/publish`, { method: "POST", json: { revision: cur.revision } });
				qc.setQueryData(appQuery(appId).queryKey, app);
				startSession(app);
				void qc.invalidateQueries({ queryKey: ["records", appId] });
				void qc.invalidateQueries({ queryKey: ["apps", app.workspaceId] });
				return app;
			},
		};
	}, [s, on, appId, qc, toast]);
}

export type Draft = NonNullable<ReturnType<typeof useDraft>>;

/*
 * A design's problems and changes, worked out once per design: every edit makes a new design, and the draft bar, the
 * publish dialog and the builder pages all ask.
 */
const issuesCache = new WeakMap<AppDesign, DesignIssue[]>();
const changesCache = new WeakMap<AppDesign, { base: AppDesign; changes: string[] }>();

export function issuesOf(design: AppDesign): DesignIssue[] {
	let out = issuesCache.get(design);
	if (!out) issuesCache.set(design, (out = designIssues(design)));
	return out;
}

export function changesOf(base: AppDesign, design: AppDesign): string[] {
	const hit = changesCache.get(design);
	if (hit && hit.base === base) return hit.changes;
	const changes = designChanges(base, design);
	changesCache.set(design, { base, changes });
	return changes;
}
