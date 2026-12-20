import { toHtml, toTsv, type TextTable } from "@tessera/core/exportTable";

/** Download `csv` as a file, with a byte-order mark so Excel reads it as UTF-8. */
export function downloadCsv(fileName: string, csv: string) {
	const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
	const a = document.createElement("a");
	a.href = url;
	a.download = fileName;
	document.body.append(a);
	a.click();
	a.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Put a table on the clipboard as tab-separated text, and as HTML for apps that paste that. */
export async function copyTable(t: TextTable) {
	const text = toTsv(t);
	if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
		try {
			await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([toHtml(t)], { type: "text/html" }) })]);
			return;
		} catch {
			// Some browsers take only text.
		}
	}
	await navigator.clipboard.writeText(text);
}

export const copiedText = (n: number) => `Copied ${n} ${n === 1 ? "row" : "rows"}.`;
