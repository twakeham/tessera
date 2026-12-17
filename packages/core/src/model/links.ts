/**
 * How a relation is stored in a record's fields: the target record's ID ("rec_42"), or, in a labelled relation with a
 * label, `{ id, label }`. A field holding several stores a list of them.
 */
export type LinkRef = string | { id: string; label: string };

/** A relation to record `id`, as stored. */
export function toLinkRef(id: string): string {
	return id;
}

export interface ParsedLink {
	path: string;
	display?: string;
	subpath?: string;
}

const WIKILINK_RE = /^\s*\[\[([^\]|#]*)(#[^\]|]*)?(?:\|([^\]]*))?\]\]\s*$/;

/**
 * Parse a stored relation value: a record ID. Also reads the Obsidian plugin's forms, for importing its packs and data:
 * a wikilink ("[[Target|Alias]]"), a markdown link ("[x](Target.md)") or a bare note name. The ID (or note name) is
 * the result's `path`.
 */
export function parseLink(value: unknown): ParsedLink | null {
	if (typeof value !== "string") return null;
	const s = value.trim();
	if (!s) return null;
	const m = WIKILINK_RE.exec(s);
	if (m) {
		const path = m[1].trim();
		if (!path) return null;
		return { path, subpath: m[2] || undefined, display: m[3]?.trim() || undefined };
	}
	const md = /^\[([^\]]*)\]\(([^)]+)\)$/.exec(s);
	if (md) return { path: decodeURI(md[2]).replace(/\.md$/, ""), display: md[1] || undefined };
	if (s.includes("[[") || s.includes("]]")) return null;
	return { path: s };
}

/** Normalise a single frontmatter value or list into an array of raw values. */
export function asArray(value: unknown): unknown[] {
	if (value === undefined || value === null || value === "") return [];
	return Array.isArray(value) ? value : [value];
}

export interface LabelledLink {
	target: string;
	label?: string;
}

/** Tidy a relation's label (trimmed; the characters that broke the plugin's wikilink aliases removed). */
export function cleanLabel(label: string): string {
	return label.replace(/[|[\]]/g, "").trim();
}

/** A labelled relation to record `id`, as stored: `{ id, label }`, or just the ID without a label. */
export function toLabelledRef(id: string, label?: string): LinkRef {
	const l = label ? cleanLabel(label) : "";
	return l ? { id, label: l } : id;
}

/**
 * Read a labelled relation entry: `{ id, label }` or a bare ID. Also reads the plugin's forms: a wikilink whose alias
 * is the label ("[[Vex|rival]]") and the older `{ target: "[[Vex]]", label: "rival" }`.
 */
export function parseLabelledEntry(value: unknown): { link: ParsedLink; label?: string } | null {
	if (value && typeof value === "object" && !Array.isArray(value)) {
		const v = value as Record<string, unknown>;
		const link = typeof v.id === "string" ? (v.id.trim() ? { path: v.id.trim() } : null) : parseLink(v.target);
		if (!link) return null;
		const label = typeof v.label === "string" && v.label.trim() ? v.label.trim() : undefined;
		return { link, label };
	}
	const link = parseLink(value);
	return link ? { link, label: link.display } : null;
}
