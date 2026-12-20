/**
 * Views on a type's form (the layout's View parts): what one can start as, and the record-linked conditions that make
 * it show the records linked to the one the form is on.
 */
import { typeAllView } from "./appViews";
import { relationFields, typeExplicitlyTargeted, type EntityTypeDef } from "./types";
import { fieldColumn, THIS_NOTE, type ViewDef } from "./views";

/** A way to start a view part: records linked to this one, one way or the other. */
export interface LinkedChoice {
	/** "in:<type>.<field>" (their field links here) or "out:<field>" (this record's field links there), with the type shown */
	key: string;
	/** "Tasks whose Project is this record", "Milestones in this record's Milestones" */
	label: string;
	/** the type of the records shown */
	type: EntityTypeDef;
	/** the view to start with: that type's table, filtered to them (without the column that's always this record) */
	def: ViewDef;
}

const plural = (t: EntityTypeDef) => t.plural || t.name;

/** A type's table filtered by one condition: its "links to any of: this record". */
function linkedDef(shown: EntityTypeDef, columnId: string): ViewDef {
	const base = typeAllView(shown).def;
	return { ...structuredClone(base), columns: base.columns.filter((c) => c.id !== columnId), filters: { mode: "all", items: [{ field: columnId, op: "links-any", value: [THIS_NOTE] }] } };
}

/**
 * The ways a view on `type`'s form can show records linked to the record: each type's relation fields that name this
 * type ("Tasks whose Project is this record"), then this type's relation fields, per type they name ("Milestones in this
 * record's Milestones"). Fields open to any type aren't offered (they'd list every type); a blank view can use them.
 */
export function linkedChoices(type: EntityTypeDef, types: EntityTypeDef[]): LinkedChoice[] {
	const out: LinkedChoice[] = [];
	for (const t of types)
		for (const f of relationFields(t))
			if (typeExplicitlyTargeted(type, f.targets)) {
				const id = fieldColumn(f.key).id;
				out.push({ key: `in:${t.key}.${f.key}`, label: `${plural(t)} whose ${f.label} is this record`, type: t, def: linkedDef(t, id) });
			}
	for (const f of relationFields(type))
		for (const t of types)
			if (typeExplicitlyTargeted(t, f.targets)) {
				const id = `in:${type.key}.${f.key}`;
				out.push({ key: `out:${f.key}:${t.key}`, label: `${plural(t)} in this record's ${f.label}`, type: t, def: linkedDef(t, id) });
			}
	return out;
}
