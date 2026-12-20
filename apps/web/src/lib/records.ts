import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isoDateAdapter } from "@tessera/core/dates";
import { autoText, emptyFormValues, nextAutoNumber } from "@tessera/core/defaults";
import { isEmptyValue } from "@tessera/core/frontmatter";
import { storedFields } from "@tessera/core/types";
import { DEFAULT_DATE_FORMAT, type FormatEnv } from "@tessera/core/fieldFormats";
import { entityProblems, type CheckContext, type FieldProblem } from "@tessera/core/form";
import { todayDays } from "@tessera/core/formConditions";
import type { MomentLike } from "@tessera/core/formats";
import { extractEdges } from "@tessera/core/relations";
import { calcCell, fieldColumn, formatCell, formatEnvOfView, resolveColumn, typeViewDef, type IncomingLink, type ViewContext, type ViewRow } from "@tessera/core/views";
import { subtitleOf } from "@tessera/core/card";
import dayjs from "dayjs";
import advancedFormat from "dayjs/plugin/advancedFormat";
import customParseFormat from "dayjs/plugin/customParseFormat";
import utc from "dayjs/plugin/utc";
import { useEffect, useMemo, useRef } from "react";
import { api, recordsQuery, type AppDetail, type RecordOut } from "./api";
import { DRAFT_HEADER, draftSaved, useEditing, useWorkingApp } from "./draft";
import { beforeOf, changesOf, entriesOf, forget, historyOf, inTurn, labelOf, labelsText, remember, revert, valueOf, type ChangeStep, type Step } from "./recordHistory";
import { useToast } from "../components/Toasts";

dayjs.extend(utc);
dayjs.extend(customParseFormat);
dayjs.extend(advancedFormat);

/** dayjs standing in for moment.js, which the core's date formats were written for. */
const moment: MomentLike = { utc: (input, pattern, strict) => dayjs.utc(input, pattern, strict), locale: () => "en" };

/** Everything the core needs to show, filter and check an app's records. */
export interface AppData {
	app: AppDetail;
	rows: ViewRow[];
	byId: Map<string, ViewRow>;
	ctx: ViewContext;
	env: FormatEnv;
	/** problems with a record's values against its type (statuses, fields, rules) */
	problems(row: ViewRow): FieldProblem[];
}

/** A record as the core sees it: its fields (with status and tags) as the "frontmatter", its ID as the "path". */
function toRow(r: RecordOut, app: AppDetail): ViewRow | null {
	const type = app.definition.types.find((t) => t.key === r.type);
	if (!type) return null;
	return {
		path: r.id,
		name: r.name,
		type,
		status: r.status,
		subtitle: null,
		tags: r.tags,
		mtime: Date.parse(r.updatedAt),
		ctime: Date.parse(r.createdAt),
		order: r.order,
		frontmatter: { ...r.fields, status: r.status, tags: r.tags },
		aliases: [],
	};
}

export function buildAppData(app: AppDetail, records: RecordOut[]): AppData {
	const rows = records.map((r) => toRow(r, app)).filter((r): r is ViewRow => !!r);
	const byId = new Map(rows.map((r) => [r.path, r]));
	const resolve = (id: string) => (byId.has(id) ? id : null);
	const incoming = new Map<string, IncomingLink[]>();
	for (const r of rows)
		for (const e of extractEdges(r.path, r.type, r.frontmatter, resolve)) {
			if (!e.target) continue;
			const list = incoming.get(e.target) ?? [];
			list.push({ source: e.source, sourceType: e.sourceType, fieldKey: e.fieldKey });
			incoming.set(e.target, list);
		}
	const today = todayDays();
	const ctx: ViewContext = {
		types: app.definition.types,
		groups: app.definition.groups,
		dates: isoDateAdapter,
		today,
		resolve,
		row: (id) => byId.get(id),
		all: () => rows,
		incoming: (id) => incoming.get(id) ?? [],
		moment,
		locale: navigator.language || "en",
		currency: "AUD",
		dateFormat: DEFAULT_DATE_FORMAT,
	};
	const env = formatEnvOfView(ctx);
	// Subtitles (the type's subtitle fields, formatted), for record pages, pickers and search.
	for (const r of rows)
		if (r.type.card?.subtitle?.length)
			r.subtitle = subtitleOf(r.type, r.frontmatter, env, (f) => formatCell(calcCell(r, f, ctx), resolveColumn(fieldColumn(f.key), typeViewDef(r.type), ctx), undefined, ctx).text);
	const check: CheckContext = {
		types: ctx.types,
		groups: ctx.groups,
		dates: ctx.dates,
		today,
		resolve: (id) => {
			const r = byId.get(id);
			return r ? { path: r.path, type: r.type } : null;
		},
		others: (typeKey, key) => rows.filter((r) => r.type.key === typeKey).map((r) => ({ path: r.path, name: r.name, value: r.frontmatter[key] })),
		showDate: (d) => isoDateAdapter.format(d, "long"),
	};
	return { app, rows, byId, ctx, env, problems: (row) => entityProblems(row.type, row.frontmatter, { ...check, path: row.path }) };
}

/** An app and its records, ready for the core (undefined while loading). In Edit app, with the draft's definition. */
export function useAppData(appId: string): { data?: AppData; error: Error | null } {
	const app = useWorkingApp(appId);
	const records = useQuery(recordsQuery(appId));
	const data = useMemo(() => (app.app && records.data ? buildAppData(app.app, records.data) : undefined), [app.app, records.data]);
	return { data, error: app.error ?? records.error };
}

/** A new record's values beyond its name (the create dialog's); defaults fill the rest. */
export interface NewValues {
	status?: string | null;
	tags?: string[];
	fields?: Record<string, unknown>;
}

/** What a change sends: top-level values, and fields to merge into the record's. */
export interface RecordChanges {
	name?: string;
	status?: string | null;
	tags?: string[];
	fields?: Record<string, unknown>;
}

/** A change to one value: status and tags are the record's own; anything else is a field. */
export const changeOf = (key: string, value: unknown): RecordChanges =>
	key === "status" ? { status: (value as string | null) ?? null } : key === "tags" ? { tags: (value as string[] | null) ?? [] } : key === "name" ? { name: String(value ?? "") } : { fields: { [key]: value ?? null } };

const applyChanges = (r: RecordOut, c: RecordChanges): RecordOut => ({
	...r,
	...(c.name !== undefined ? { name: c.name } : {}),
	...(c.status !== undefined ? { status: c.status } : {}),
	...(c.tags !== undefined ? { tags: c.tags } : {}),
	...(c.fields ? { fields: { ...r.fields, ...c.fields } } : {}),
});

/**
 * Changing, adding and deleting an app's records. Changes show at once and are put back if the server turns them
 * down (with its message); deleting offers Undo. Outside Edit app, each is a step `undo` and `redo` go through.
 */
export function useRecordActions(appId: string) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const { app } = useWorkingApp(appId);
	const editing = useEditing(appId);
	const headers = editing ? { [DRAFT_HEADER]: "1" } : undefined;
	const key = recordsQuery(appId).queryKey;
	const mutationKey = ["records", appId, "write"];
	const settle = () => {
		// Refetch once the last write is in, so a slow early reply can't undo a later change.
		if (queryClient.isMutating({ mutationKey }) === 1) void queryClient.invalidateQueries({ queryKey: key });
	};
	const snapshot = async (change: (list: RecordOut[]) => RecordOut[]) => {
		await queryClient.cancelQueries({ queryKey: key });
		const before = queryClient.getQueryData(key);
		queryClient.setQueryData(key, (list) => (list ? change(list) : list));
		return { before };
	};
	const rollBack = (e: Error, _v: unknown, c: { before?: RecordOut[] } | undefined) => {
		if (c?.before) queryClient.setQueryData(key, c.before);
		toast.show({ message: e.message, tone: "error" });
	};

	const update = useMutation({
		mutationKey,
		mutationFn: async ({ id, changes }: { id: string; changes: RecordChanges; step?: ChangeStep }) => {
			if (headers) await draftSaved(appId);
			return api<RecordOut>(`/api/records/${id}`, { method: "PATCH", json: changes, headers });
		},
		onMutate: ({ id, changes }) => snapshot((list) => list.map((r) => (r.id === id ? applyChanges(r, changes) : r))),
		// What the server kept (it may tidy a value) is what undoing looks for.
		onSuccess: (rec, { step }) => {
			if (step) step.after = changesOf(entriesOf(step.after).map(([k]) => [k, valueOf(rec, k)]));
		},
		onError: (e, v, c) => {
			if (v.step) forget(appId, v.step);
			rollBack(e, v, c);
		},
		onSettled: settle,
	});

	const create = useMutation({
		mutationKey,
		mutationFn: async ({ typeKey, name, values }: { typeKey: string; name: string; values?: NewValues }) => {
			if (headers) await draftSaved(appId);
			const type = app?.definition.types.find((t) => t.key === typeKey);
			const blank = type && app ? emptyFormValues(type, app.definition.groups, name) : null;
			const fields: Record<string, unknown> = { ...(blank?.fields ?? {}), ...(values?.fields ?? {}) };
			// Auto-numbered fields: one more than the highest the type's records have.
			const others = (queryClient.getQueryData(key) ?? []).filter((r) => r.type === typeKey);
			for (const f of type ? storedFields(type) : []) {
				const d = f.defaultFrom;
				if (d?.kind === "auto" && isEmptyValue(fields[f.key])) {
					const n = nextAutoNumber(f, d, others.map((r) => r.fields[f.key]));
					fields[f.key] = f.kind === "number" ? n : autoText(d, n);
				}
			}
			const status = values?.status !== undefined ? values.status : blank?.status;
			return api<RecordOut>(`/api/apps/${appId}/records`, { method: "POST", headers, json: { type: typeKey, name, ...(status !== undefined ? { status } : {}), ...(values?.tags?.length ? { tags: values.tags } : {}), fields } });
		},
		onSuccess: (rec) => {
			queryClient.setQueryData(key, (list) => (list ? [...list, rec] : [rec]));
			if (!editing) remember(appId, { kind: "create", id: rec.id, name: rec.name });
		},
		onError: (e) => toast.show({ message: e.message, tone: "error" }),
		onSettled: settle,
	});

	const restore = useMutation({
		mutationKey,
		mutationFn: (id: string) => api<RecordOut>(`/api/records/${id}/restore`, { method: "POST" }),
		onSuccess: (rec) => queryClient.setQueryData(key, (list) => (list ? [...list.filter((r) => r.id !== rec.id), rec] : [rec])),
		onError: (e) => toast.show({ message: e.message, tone: "error" }),
		onSettled: settle,
	});

	/** `step`: the delete's own step, for its toast's Undo; `quiet`: no toast (undoing or redoing). */
	const remove = useMutation({
		mutationKey,
		mutationFn: ({ rec }: { rec: Pick<RecordOut, "id" | "name">; step?: Step; quiet?: boolean }) => api<void>(`/api/records/${rec.id}`, { method: "DELETE" }),
		onMutate: ({ rec }) => snapshot((list) => list.filter((r) => r.id !== rec.id)),
		onSuccess: (_v, { rec, step, quiet }) => {
			if (!quiet) toast.show({ message: `Deleted “${rec.name}”.`, action: { label: "Undo", run: () => (step ? go("undo", step) : restore.mutate(rec.id)) } });
		},
		onError: (e, v, c) => {
			if (v.step) forget(appId, v.step);
			rollBack(e, v, c);
		},
		onSettled: settle,
	});

	/**
	 * Undo the last step (or redo the last undone one), or `which` (a toast's). A value changed since isn't put back;
	 * the toast says so, and offers the opposite.
	 */
	const go = (dir: "undo" | "redo", which?: Step) => {
		if (editing) return;
		const h = historyOf(appId);
		const from = dir === "undo" ? h.past : h.future;
		const s = which ?? from[from.length - 1];
		const at = s ? from.lastIndexOf(s) : -1;
		if (!s || at < 0) {
			if (!which) toast.show({ message: dir === "undo" ? "Nothing to undo." : "Nothing to redo." });
			return;
		}
		from.splice(at, 1);
		(dir === "undo" ? h.future : h.past).push(s);
		inTurn(appId, async () => {
			// What the server has now (someone may have changed it), unless a change of ours is still on its way.
			if (!queryClient.isMutating({ mutationKey })) await queryClient.fetchQuery({ ...recordsQuery(appId), staleTime: 0 }).catch(() => {});
			const rec = (queryClient.getQueryData(key) ?? []).find((r) => r.id === s.id);
			const name = `“${rec?.name ?? s.name}”`;
			const done = dir === "undo" ? "Undid" : "Redid";
			const again = { label: dir === "undo" ? "Redo" : "Undo", run: () => go(dir === "undo" ? "redo" : "undo", s) };
			const failed = (why: string) => toast.show({ message: `Couldn't ${dir}: ${why}`, tone: "error" });
			if (s.kind === "change") {
				if (!rec) return failed(`${name} has been deleted.`);
				const [f, t] = dir === "undo" ? [s.after, s.before] : [s.before, s.after];
				const { changes, kept, changed } = revert(rec, f, t);
				const labels = (keys: string[]) => labelsText(keys.map((k) => labelOf(app?.definition, rec, k)));
				const since = changed.length ? `${labels(changed)} of ${name} ${changed.length === 1 ? "was" : "were"} changed since` : "";
				if (!changes) return failed(`${since}.`);
				toast.show({ message: `${done}: ${labels(kept)} of ${name}.${since ? ` (${since}.)` : ""}`, action: again });
				return void (await update.mutateAsync({ id: s.id, changes }).catch(() => {}));
			}
			const adding = s.kind === "create";
			// Undoing an add, or redoing a delete, deletes; the others bring the record back.
			if (adding === (dir === "undo")) {
				if (!rec) return failed(`${name} has already been deleted.`);
				toast.show({ message: `${done}: ${adding ? "adding" : "deleting"} ${name}.`, action: again });
				await remove.mutateAsync({ rec, quiet: true }).catch(() => {});
			} else {
				toast.show({ message: `${done}: ${adding ? "adding" : "deleting"} ${name}.`, action: again });
				await restore.mutateAsync(s.id).catch(() => {});
			}
		});
	};

	return {
		update: (id: string, changes: RecordChanges) => {
			const rec = queryClient.getQueryData(key)?.find((r) => r.id === id);
			const before = rec ? beforeOf(rec, changes) : null;
			const step: ChangeStep | undefined = rec && before && !editing && revert(rec, changes, before).changed.length ? { kind: "change", id, name: rec.name, before, after: changes } : undefined;
			if (step) remember(appId, step);
			update.mutate({ id, changes, step });
		},
		create: (typeKey: string, name: string, values?: NewValues) => create.mutateAsync({ typeKey, name, values }),
		remove: (rec: Pick<RecordOut, "id" | "name">) => {
			const step: Step | undefined = editing ? undefined : { kind: "delete", id: rec.id, name: rec.name };
			if (step) remember(appId, step);
			remove.mutate({ rec, step });
		},
		undo: () => go("undo"),
		redo: () => go("redo"),
	};
}

/** Whether a key goes to a box you type in (which has its own undo); ticks and buttons don't count. */
const typingIn = (el: EventTarget | null) =>
	el instanceof HTMLElement && (!!el.closest("textarea, select, [contenteditable]") || (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "reset", "range", "color"].includes(el.type)));

/** Ctrl+Z undoes your last change to the app's records, Ctrl+Shift+Z or Ctrl+Y redoes; not in Edit app (the draft's). */
export function useRecordUndoKeys(appId: string) {
	const actions = useRecordActions(appId);
	const editing = useEditing(appId);
	const latest = useRef(actions);
	latest.current = actions;
	useEffect(() => {
		if (editing) return;
		const onKey = (e: KeyboardEvent) => {
			if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || typingIn(e.target)) return;
			const k = e.key.toLowerCase();
			if (k === "z" && !e.shiftKey) latest.current.undo();
			else if ((k === "z" && e.shiftKey) || k === "y") latest.current.redo();
			else return;
			e.preventDefault();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [editing]);
}
