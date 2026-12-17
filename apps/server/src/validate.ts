import { isoDateAdapter } from "@tessera/core/dates";
import { entityProblems, type CheckContext } from "@tessera/core/form";
import { asArray, parseLabelledEntry, parseLink } from "@tessera/core/links";
import type { EntityTypeDef, GroupDef } from "@tessera/core/types";

/** Another record in the app, as validation needs it. */
export interface OtherRecord {
	id: string;
	type: string;
	name: string;
	fields: Record<string, unknown>;
}

/** The record IDs a relation value holds. */
const linkedIds = (value: unknown, labelled: boolean): string[] =>
	asArray(value)
		.map((v) => (labelled ? parseLabelledEntry(v)?.link.path : parseLink(v)?.path))
		.filter((id): id is string => !!id);

/**
 * Why the values being changed can't be saved, or null when they can. Checks the record as it will be (`values`:
 * its fields with status and tags) with the core's validation, as the browser does, but only reports errors on the
 * keys being changed (`changed`): a value that stopped fitting after the type changed doesn't block other edits.
 * Warnings (a required field left empty) don't block saving. New links must be to records in the app.
 */
export function valuesProblem(
	type: EntityTypeDef,
	values: Record<string, unknown>,
	before: Record<string, unknown>,
	changed: string[],
	ctx: { types: EntityTypeDef[]; groups: GroupDef[]; records: OtherRecord[]; id?: string },
): string | null {
	const byId = new Map(ctx.records.map((r) => [r.id, r]));
	const check: CheckContext = {
		types: ctx.types,
		groups: ctx.groups,
		dates: isoDateAdapter,
		resolve: (id) => {
			const r = byId.get(id);
			return r ? { path: r.id, type: ctx.types.find((t) => t.key === r.type) ?? null } : null;
		},
		path: ctx.id,
		others: (typeKey, key) => ctx.records.filter((r) => r.type === typeKey).map((r) => ({ path: r.id, name: r.name, value: r.fields[key] })),
	};
	const keys = new Set(changed);
	const problem = entityProblems(type, values, check).find((p) => p.severity === "error" && keys.has(p.key));
	if (problem) return problem.message;
	for (const f of type.fields) {
		if (f.kind !== "relation" || !keys.has(f.key)) continue;
		const had = new Set(linkedIds(before[f.key], !!f.labelled));
		const missing = linkedIds(values[f.key], !!f.labelled).find((id) => !had.has(id) && !byId.has(id));
		if (missing) return `${f.label} links to “${missing}”, which isn't a record in this app.`;
	}
	return null;
}
