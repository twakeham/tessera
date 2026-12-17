import type { EntityTypeDef } from "./types";

/** How links to entities look in note text: chips (icon, tint, border), subtle (icon and coloured text) or plain. */
export type LinkStyle = "chip" | "subtle" | "off";
export const LINK_STYLES: { value: LinkStyle; label: string }[] = [
	{ value: "chip", label: "Chips" },
	{ value: "subtle", label: "Subtle (icon and coloured text)" },
	{ value: "off", label: "Off (plain links)" },
];
export const isLinkStyle = (v: unknown): v is LinkStyle => LINK_STYLES.some((s) => s.value === v);

/** Whether a type's links are shown as chips in notes (the type's Display tab; on unless switched off). */
export const linkChipsOn = (t: Pick<EntityTypeDef, "card">): boolean => t.card?.linkChips !== false;

/** A link found in note text: its whole range, the link text it points at, and the range of the text shown for it. */
export interface FoundLink {
	from: number;
	to: number;
	/** e.g. "Elena Rossi#Background", without the display text */
	linktext: string;
	textFrom: number;
	textTo: number;
}

const WIKI = /(!?)\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/g;
const MD = /(!?)\[([^[\]\n]*)\]\(\s*(<[^<>\n]+>|[^()\s]+)(?:\s+"[^"\n]*")?\s*\)/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** Syntax nodes (Obsidian's Markdown in the editor) whose text isn't prose: code, front matter, maths, comments. */
export const NOT_TEXT = /code|frontmatter|math|comment/i;

/**
 * The wikilinks and Markdown links to notes in `text` (at `offset` in the document), in order. Embeds and links to
 * web addresses are left out. A link's shown text is its display text when it has one, else the link itself.
 */
export function findLinks(text: string, offset = 0): FoundLink[] {
	const out: FoundLink[] = [];
	for (const m of text.matchAll(WIKI)) {
		if (m[1]) continue;
		const from = offset + m.index;
		const to = from + m[0].length;
		const target = m[2].trim();
		if (!target) continue;
		const alias = m[3];
		const textFrom = alias !== undefined ? from + 2 + m[2].length + 1 : from + 2;
		if (alias !== undefined && !alias.trim()) continue;
		out.push({ from, to, linktext: target, textFrom, textTo: to - 2 });
	}
	for (const m of text.matchAll(MD)) {
		if (m[1] || !m[2].trim()) continue;
		let target = m[3].startsWith("<") ? m[3].slice(1, -1) : m[3];
		if (SCHEME.test(target)) continue;
		try {
			target = decodeURIComponent(target);
		} catch {
			// not encoded: use it as written
		}
		const from = offset + m.index;
		out.push({ from, to: from + m[0].length, linktext: target, textFrom: from + 1, textTo: from + 1 + m[2].length });
	}
	return out.sort((a, b) => a.from - b.from).filter((l, i, all) => i === 0 || l.from >= all[i - 1].to);
}
