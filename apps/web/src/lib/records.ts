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
import { useMemo } from "react";
import { api, recordsQuery, type AppDetail, type RecordOut } from "./api";
import { DRAFT_HEADER, draftSaved, useEditing, useWorkingApp } from "./draft";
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
 * down (with its message); deleting offers Undo.
 */
export function useRecordActions(appId: string) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const { app } = useWorkingApp(appId);
	const headers = useEditing(appId) ? { [DRAFT_HEADER]: "1" } : undefined;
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
		mutationFn: async ({ id, changes }: { id: string; changes: RecordChanges }) => {
			if (headers) await draftSaved(appId);
			return api<RecordOut>(`/api/records/${id}`, { method: "PATCH", json: changes, headers });
		},
		onMutate: ({ id, changes }) => snapshot((list) => list.map((r) => (r.id === id ? applyChanges(r, changes) : r))),
		onError: rollBack,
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
		onSuccess: (rec) => queryClient.setQueryData(key, (list) => (list ? [...list, rec] : [rec])),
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

	const remove = useMutation({
		mutationKey,
		mutationFn: (rec: Pick<RecordOut, "id" | "name">) => api<void>(`/api/records/${rec.id}`, { method: "DELETE" }),
		onMutate: (rec) => snapshot((list) => list.filter((r) => r.id !== rec.id)),
		onSuccess: (_v, rec) => toast.show({ message: `Deleted “${rec.name}”.`, action: { label: "Undo", run: () => restore.mutate(rec.id) } }),
		onError: rollBack,
		onSettled: settle,
	});

	return {
		update: (id: string, changes: RecordChanges) => update.mutate({ id, changes }),
		create: (typeKey: string, name: string, values?: NewValues) => create.mutateAsync({ typeKey, name, values }),
		remove: (rec: Pick<RecordOut, "id" | "name">) => remove.mutate(rec),
	};
}
