/**
 * Moving cards on a board: what dropping a card in a bucket (or swimlane) writes, and the bucket's manual order.
 */
import { boardOf, BUCKET_NONE, defaultBuckets, isBucketColumn } from "./board";
import type { EntityTypeDef, GroupDef } from "./types";
import type { BoardDef, ResolvedColumn, ViewDef } from "./views";

/** The value a card gets from a bucket or swimlane key: a status or choice, true / false, a record id, or null (none). */
export function valueOfKey(col: ResolvedColumn, key: string): string | boolean | null {
	if (key === BUCKET_NONE || key === "") return null;
	if (col.kind === "bool") return key === "yes";
	return key;
}

/** The record value a column writes ("status", or the field's key); null when cards can't be moved by it. */
export function writeKeyOf(col: ResolvedColumn | null | undefined): string | null {
	if (!col || !isBucketColumn(col)) return null;
	if (col.def.kind === "builtin") return "status";
	return col.field?.key ?? null;
}

/** Whether a card of `type` can be moved by the column: it's writable and the type has the field (or it's status). */
export function canMoveCard(col: ResolvedColumn | null | undefined, type: EntityTypeDef): boolean {
	const key = writeKeyOf(col);
	if (!key) return false;
	return key === "status" || type.fields.some((f) => f.key === key);
}

/**
 * The board with a card's manual order changed: taken out of `from`'s order and put in `to`'s before `before`
 * (the end when null). `shown` is the target bucket's cards in their current order (the card itself included or
 * not). Orders that end up empty are dropped.
 */
export function withCardMoved(board: BoardDef, id: string, from: string, to: string, shown: string[], before: string | null): BoardDef {
	const order = { ...board.order };
	if (from !== to && order[from]) order[from] = order[from].filter((p) => p !== id);
	const list = shown.filter((p) => p !== id);
	const at = before ? list.indexOf(before) : -1;
	list.splice(at < 0 ? list.length : at, 0, id);
	order[to] = list;
	for (const k of Object.keys(order)) if (!order[k].length) delete order[k];
	return { ...board, order };
}

/**
 * A board view with its defaults filled in (not saved): the buckets (status, or the first usable field) and the
 * swimlanes (the view's first grouping level, unless the board names its own).
 */
export function withBoardDefaults(def: ViewDef, lookup: { types: EntityTypeDef[]; groups: GroupDef[] }): ViewDef {
	const b = boardOf(def);
	const swimlanes = b.swimlanes ?? def.group[0];
	return { ...def, board: { ...b, buckets: b.buckets ?? defaultBuckets(def, lookup), ...(swimlanes ? { swimlanes } : {}) } };
}
