/**
 * Conditional formatting's rules beyond running them (runView applies them): new rules with sensible defaults, a
 * rule's look in words for lists, and the colour a record's row rule gives it (for edging cards and calendar entries).
 */
import { ROW_TARGET, type HighlightColor, type HighlightKind, type HighlightRule, type HighlightStyle, type ResolvedColumn, type ResultRow, type ViewDef } from "./views";

export const HIGHLIGHT_KIND_LABEL: Record<HighlightKind, string> = { highlight: "Highlight", bar: "Data bar", scale: "Colour scale" };

/** Columns a data bar or colour scale can go on: numbers and dates. */
export const scalable = (col: Pick<ResolvedColumn, "kind" | "invalid">) => !col.invalid && (col.kind === "number" || col.kind === "date");

/**
 * A new rule: a highlight (the whole row, or `target`, in yellow), a data bar or a colour scale (red → yellow → green)
 * on `target`, which should be a number or date column. `when` limits it to matching rows.
 */
export function newHighlightRule(kind: HighlightKind, target: string = ROW_TARGET, when: HighlightRule["when"] = { mode: "all", items: [] }): HighlightRule {
	if (kind === "bar") return { kind, target, when, style: {}, bar: { color: "blue" } };
	if (kind === "scale") return { kind, target, when, style: {}, scale: { colors: ["red", "yellow", "green"] } };
	return { target, when, style: { fill: "yellow" } };
}

/** A highlight's style in words: "red fill, blue text, bold, icon". */
export function styleText(style: HighlightStyle): string {
	const parts: string[] = [];
	if (style.fill) parts.push(`${style.fill} fill`);
	if (style.text) parts.push(`${style.text} text`);
	if (style.bold) parts.push("bold");
	if (style.italic) parts.push("italic");
	if (style.strike) parts.push("struck through");
	if (style.icon) parts.push("icon");
	return parts.join(", ") || "no style";
}

/** What a rule does, in words: "Row: yellow fill", "Due: red text", "Data bar on Estimate", "Colour scale on Due". */
export function ruleLook(rule: HighlightRule, labelOf: (id: string) => string): string {
	const where = rule.target === ROW_TARGET ? "Row" : labelOf(rule.target);
	if (rule.kind === "bar") return `Data bar on ${where}`;
	if (rule.kind === "scale") return `Colour scale on ${where}`;
	return `${where}: ${styleText(rule.style)}`;
}

/** The colour a record's row highlight gives it (its fill, else its text colour), for edging cards and entries. */
export function rowHighlightColor(def: ViewDef, r: ResultRow): HighlightColor | null {
	const i = r.hl?.[ROW_TARGET];
	const rule = i === undefined ? undefined : def.highlight[i];
	return rule?.style.fill ?? rule?.style.text ?? null;
}

/** The rules with one moved from `from` to `to` (rules apply in this order: the first match wins). */
export function moveRule(rules: HighlightRule[], from: number, to: number): HighlightRule[] {
	const out = [...rules];
	const [r] = out.splice(from, 1);
	out.splice(Math.max(0, Math.min(to, out.length)), 0, r);
	return out;
}
