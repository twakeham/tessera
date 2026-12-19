import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** A new ID with a prefix saying what it is: "ws_", "app_", "rec_" and 12 random lowercase letters and digits. */
export function newId(prefix: "ws" | "app" | "rec" | "cmp" | "pv"): string {
	const bytes = randomBytes(12);
	let out = "";
	for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
	return `${prefix}_${out}`;
}
