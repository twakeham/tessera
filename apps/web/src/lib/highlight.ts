/** How conditional formatting looks: palette colours, and a table cell's fill, text, icon and data bar. */
import { highlightOf, type HighlightColor, type HighlightRule, type ResultRow, type ViewDef } from "@tessera/core/views";
import type { CSSProperties } from "react";

/** A palette colour as CSS. */
export const paint = (c: HighlightColor): string => (c === "grey" ? "var(--text-faint)" : `var(--color-${c})`);

/** A colour mixed into the page's background (an opaque tint, so frozen cells still hide what scrolls under them). */
const tint = (css: string, pct: number) => `color-mix(in srgb, ${css} ${pct}%, var(--background-primary))`;

/** A colour scale's colour at `t` (0 low … 1 high), through the middle colour when there are three. */
export function scaleColor(colors: HighlightColor[], t: number): string {
	const [a, b, c] = colors.map(paint);
	const pct = (x: number) => `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`;
	if (colors.length === 3) return t <= 0.5 ? `color-mix(in srgb, ${b} ${pct(t * 2)}, ${a})` : `color-mix(in srgb, ${c} ${pct((t - 0.5) * 2)}, ${b})`;
	return `color-mix(in srgb, ${b} ${pct(t)}, ${a})`;
}

export interface CellLook {
	style?: CSSProperties;
	icon?: { name: string; color: string };
	bar?: { left: string; width: string; background: string };
	/** show only the bar (hide the value) */
	barOnly?: boolean;
}

/**
 * A table cell's look from the view's rules (`rules`: the ones the view was run with): a colour scale's fill, then a
 * highlight's (row and cell rules merged), text colour and weight, an icon, and a data bar.
 */
export function cellLook(def: ViewDef, rules: HighlightRule[], r: ResultRow, colId: string): CellLook | null {
	const hl = r.hl ? highlightOf({ ...def, highlight: rules }, r, colId) : null;
	const viz = r.viz?.[colId];
	if (!hl && !viz) return null;
	const style: CSSProperties = {};
	const out: CellLook = { style };
	if (viz?.scale) {
		const rule = rules[viz.scale.rule];
		if (rule?.scale) style.background = tint(scaleColor(rule.scale.colors, viz.scale.t), 38);
	}
	if (viz?.bar) {
		const o = rules[viz.bar.rule]?.bar ?? {};
		const color = paint(viz.bar.negative ? (o.negative ?? "red") : (o.color ?? "blue"));
		const solid = `color-mix(in srgb, ${color} 40%, transparent)`;
		out.bar = {
			left: `${viz.bar.start * 100}%`,
			width: `${Math.max(0, viz.bar.end - viz.bar.start) * 100}%`,
			background: o.gradient ? `linear-gradient(to right, ${solid}, transparent)` : solid,
		};
		if (o.barOnly) out.barOnly = true;
	}
	const s = hl?.style;
	if (s) {
		if (s.fill) style.background = tint(paint(s.fill), 24);
		if (s.text) style.color = paint(s.text);
		if (s.bold) style.fontWeight = "var(--font-bold)";
		if (s.italic) style.fontStyle = "italic";
		if (s.strike) style.textDecoration = "line-through";
		if (s.icon) out.icon = { name: s.icon, color: paint(s.text ?? s.fill ?? "grey") };
	}
	return out;
}
