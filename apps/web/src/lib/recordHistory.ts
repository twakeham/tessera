import type { AppDefinition } from "@tessera/core/appDesign";
import type { RecordOut } from "./api";
import type { RecordChanges } from "./records";

/**
 * What you've done to an app's records in this tab, for Ctrl+Z and Ctrl+Shift+Z: changed values (with what they
 * were and what you made them), records added and records deleted. Kept in memory, the last 50 steps per app.
 */
export type Step = ChangeStep | { kind: "create" | "delete"; id: string; name: string };
/** `name`: the record's name at the time, for messages once it's gone */
export type ChangeStep = { kind: "change"; id: string; name: string; before: RecordChanges; after: RecordChanges };

/** Take a step out of the history (one the server turned down). */
export function forget(appId: string, step: Step) {
	const h = historyOf(appId);
	h.past = h.past.filter((s) => s !== step);
	h.future = h.future.filter((s) => s !== step);
}

const queues = new Map<string, Promise<void>>();
/** Run undos and redos one after another, so each sees what the one before it did. */
export function inTurn(appId: string, run: () => Promise<void>) {
	const next = (queues.get(appId) ?? Promise.resolve()).then(run).catch(() => {});
	queues.set(appId, next);
}

const LIMIT = 50;
const stacks = new Map<string, { past: Step[]; future: Step[] }>();

export function historyOf(appId: string) {
	let s = stacks.get(appId);
	if (!s) stacks.set(appId, (s = { past: [], future: [] }));
	return s;
}

/** Add a step you've just taken; there's nothing to redo after it. */
export function remember(appId: string, step: Step) {
	const h = historyOf(appId);
	h.past.push(step);
	if (h.past.length > LIMIT) h.past.shift();
	h.future = [];
}

/** A change's values one by one: name, status and tags as themselves, fields by key. */
export function entriesOf(c: RecordChanges): [string, unknown][] {
	return [
		...(c.name !== undefined ? [["name", c.name] as [string, unknown]] : []),
		...(c.status !== undefined ? [["status", c.status] as [string, unknown]] : []),
		...(c.tags !== undefined ? [["tags", c.tags] as [string, unknown]] : []),
		...Object.entries(c.fields ?? {}),
	];
}

export function changesOf(entries: [string, unknown][]): RecordChanges {
	const c: RecordChanges = {};
	for (const [k, v] of entries) {
		if (k === "name") c.name = String(v ?? "");
		else if (k === "status") c.status = (v as string | null) ?? null;
		else if (k === "tags") c.tags = (v as string[] | null) ?? [];
		else (c.fields ??= {})[k] = v ?? null;
	}
	return c;
}

export const valueOf = (r: RecordOut, key: string): unknown => (key === "name" ? r.name : key === "status" ? r.status : key === "tags" ? r.tags : r.fields[key]);

/** The record's values now, for the keys a change sets: what undoing it goes back to. */
export const beforeOf = (r: RecordOut, c: RecordChanges): RecordChanges => changesOf(entriesOf(c).map(([k]) => [k, valueOf(r, k)]));

/** Values compared by content (object keys in any order); missing, null and empty text are the same. */
function canon(v: unknown): unknown {
	if (v === undefined || v === "") return null;
	if (Array.isArray(v)) return v.map(canon);
	if (v && typeof v === "object")
		return Object.fromEntries(
			Object.keys(v)
				.sort()
				.map((k) => [k, canon((v as Record<string, unknown>)[k])]),
		);
	return v;
}
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

/**
 * Going from `from` back to `to` on a record as it is now: the values still as `from` left them go back, the rest
 * (changed since) are left alone.
 */
export function revert(r: RecordOut, from: RecordChanges, to: RecordChanges): { changes: RecordChanges | null; kept: string[]; changed: string[] } {
	const target = new Map(entriesOf(to));
	const kept: string[] = [];
	const changed: string[] = [];
	for (const [k, v] of entriesOf(from)) (sameValue(valueOf(r, k), v) ? kept : changed).push(k);
	return { changes: kept.length ? changesOf(kept.map((k) => [k, target.get(k)])) : null, kept, changed };
}

/** A value's name, for messages: its field's label. */
export function labelOf(def: AppDefinition | undefined, r: RecordOut, key: string): string {
	if (key === "name") return "Name";
	if (key === "status") return "Status";
	if (key === "tags") return "Tags";
	return def?.types.find((t) => t.key === r.type)?.fields.find((f) => f.key === key)?.label ?? key;
}

/** "Status", "Status and Owner", "3 values". */
export function labelsText(labels: string[]): string {
	if (labels.length <= 2) return labels.join(" and ");
	return `${labels.length} values`;
}
