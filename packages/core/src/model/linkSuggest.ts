/** What may come just before the "@" that starts an entity suggestion: nothing, a space, or an opening bracket or quote. */
const BEFORE = /[\s([{"'\u201c\u2018]/;
const MAX_WORDS = 4;
const MAX_LENGTH = 60;

/**
 * The "@query" being typed at the end of `lineBefore` (a line's text up to the cursor): where the "@" is and what
 * follows it, or null when there isn't one. An "@" inside a word (an email address) doesn't count, nor one followed by
 * a space. It ends once the text looks like a sentence carrying on: punctuation then a space, two spaces, more than a
 * few words, or a link.
 */
export function atQuery(lineBefore: string): { start: number; query: string } | null {
	const at = lineBefore.lastIndexOf("@");
	if (at < 0) return null;
	if (at > 0 && !BEFORE.test(lineBefore[at - 1])) return null;
	const query = lineBefore.slice(at + 1);
	if (/^\s/.test(query) || query.length > MAX_LENGTH) return null;
	// A leading "type:" filter ("npc: Captain Vex") isn't part of the name.
	const name = query.replace(/^[^:\s][^:]{0,30}:\s?/, "");
	if (/[.,;:!?]\s|\s\s|\[\[|\]\]/.test(name)) return null;
	if (name.trim().split(/\s+/).length > MAX_WORDS) return null;
	return { start: at, query };
}
