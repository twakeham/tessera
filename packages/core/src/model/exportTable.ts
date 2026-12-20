import type { Cell, ResolvedColumn, ResultGroup, ResultRow, ViewResult } from "./views";

/** A view's rows as text, for a CSV file or a spreadsheet: a header row, then each row's values as shown. */
export interface TextTable {
	header: string[];
	rows: string[][];
}

/** A cell as shown, for exporting; a yes/no column says "Yes" or "No" (the table shows nothing for no). */
export function exportText(col: ResolvedColumn, cell: Cell | undefined): string {
	if (col.kind === "bool") return cell?.value === true ? "Yes" : "No";
	return cell?.text ?? "";
}

/** The rows in the order a table shows them: by group (headings left out) when grouped. */
export function rowsInOrder(result: Pick<ViewResult, "rows" | "groups">): ResultRow[] {
	if (!result.groups) return result.rows;
	const out: ResultRow[] = [];
	const walk = (gs: ResultGroup[]) => {
		for (const g of gs) {
			if (g.children) walk(g.children);
			else out.push(...g.rows);
		}
	};
	walk(result.groups);
	return out;
}

/** The shown columns (those that can show values) of `rows`, as text. */
export function textTable(columns: ResolvedColumn[], rows: ResultRow[]): TextTable {
	const cols = columns.filter((c) => !c.invalid);
	return { header: cols.map((c) => c.label), rows: rows.map((r) => cols.map((c) => exportText(c, r.cells[c.id]))) };
}

const NUMBER = /^-?[\d.,\s]+%?$/;
/** Text a spreadsheet would take for a formula (=, +, -, @ first) is kept as text with a leading apostrophe. */
const defused = (s: string) => (/^[=+\-@\t\r]/.test(s) && !NUMBER.test(s) ? `'${s}` : s);

const csvField = (s: string) => {
	const v = defused(s);
	return /[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};
/** Comma-separated, values quoted where they need it, lines ending CRLF. */
export const toCsv = (t: TextTable): string => [t.header, ...t.rows].map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";

const tsvField = (s: string) => {
	const v = defused(s);
	return /[\t\r\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};
/** Tab-separated, as spreadsheets paste: a value with a tab, line break or quote is quoted. */
export const toTsv = (t: TextTable): string => [t.header, ...t.rows].map((r) => r.map(tsvField).join("\t")).join("\n");

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A plain HTML table, for apps that paste that rather than text. */
export const toHtml = (t: TextTable): string =>
	`<table><thead><tr>${t.header.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

/** "Tasks - All tasks 2026-07-12.csv": the names joined, then the local date; characters files can't have become "-". */
export function exportFileName(names: string[], date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
	const base = names.filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "-");
	return `${base} ${day}.csv`;
}
