import { describe, expect, it } from "vitest";
import { exportFileName, rowsInOrder, textTable, toCsv, toHtml, toTsv } from "../src/model/exportTable";
import type { ResolvedColumn, ResultGroup, ResultRow } from "../src/model/views";

const col = (id: string, kind: ResolvedColumn["kind"], extra: Partial<ResolvedColumn> = {}) => ({ id, label: id[0].toUpperCase() + id.slice(1), kind, ...extra }) as ResolvedColumn;
const row = (name: string, cells: Record<string, { value: unknown; text: string }>) => ({ row: { path: name }, cells }) as unknown as ResultRow;

describe("exporting a view", () => {
	const columns = [col("name", "text"), col("done", "bool"), col("tags", "multi"), col("broken", "number", { invalid: "No such field" })];
	const rows = [row("a", { name: { value: "Launch, \"v2\"", text: "Launch, \"v2\"" }, done: { value: true, text: "Yes" }, tags: { value: ["x", "y"], text: "x, y" } }), row("b", { name: { value: "=SUM(A1)", text: "=SUM(A1)" }, done: { value: null, text: "" }, tags: { value: [], text: "" } })];

	it("gives the shown columns as text, yes/no as Yes or No, leaving out columns that can't show values", () => {
		expect(textTable(columns, rows)).toEqual({
			header: ["Name", "Done", "Tags"],
			rows: [
				["Launch, \"v2\"", "Yes", "x, y"],
				["=SUM(A1)", "No", ""],
			],
		});
	});

	it("writes CSV, TSV and HTML, quoting what needs it and keeping formulas as text", () => {
		const t = textTable(columns, rows);
		expect(toCsv(t)).toBe('Name,Done,Tags\r\n"Launch, ""v2""",Yes,"x, y"\r\n\'=SUM(A1),No,\r\n');
		expect(toTsv(t)).toBe('Name\tDone\tTags\n"Launch, ""v2"""\tYes\tx, y\n\'=SUM(A1)\tNo\t');
		expect(toCsv({ header: ["n"], rows: [["-5"], ["-1.5%"], ["two\nlines"]] })).toBe('n\r\n-5\r\n-1.5%\r\n"two\nlines"\r\n');
		expect(toHtml({ header: ["A<b>"], rows: [["x & y"]] })).toBe("<table><thead><tr><th>A&lt;b&gt;</th></tr></thead><tbody><tr><td>x &amp; y</td></tr></tbody></table>");
	});

	it("takes rows in the order a grouped table shows them", () => {
		const [a, b, c] = ["a", "b", "c"].map((n) => row(n, {}));
		const g = (rows: ResultRow[], children?: ResultGroup[]) => ({ rows, children }) as unknown as ResultGroup;
		expect(rowsInOrder({ rows: [a, b, c], groups: [g([c, a], [g([c]), g([a])]), g([b])] })).toEqual([c, a, b]);
		expect(rowsInOrder({ rows: [a, b], groups: null })).toEqual([a, b]);
	});

	it("names the file after the view and the day", () => {
		expect(exportFileName(["Tasks", "All tasks"], new Date(2026, 6, 2))).toBe("Tasks - All tasks 2026-07-02.csv");
		expect(exportFileName(["", "Q1/Q2: plan?"], new Date(2026, 0, 15))).toBe("Q1-Q2- plan- 2026-01-15.csv");
	});
});
