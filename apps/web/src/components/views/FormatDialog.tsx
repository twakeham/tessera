/** A number or date column's display format: the default, a preset, or a pattern of your own, with a preview. */
import { DATE_PRESETS, formatIssue, NUMBER_PRESETS } from "@tessera/core/formats";
import { defaultFormat, formatCell, formatKind, type Cell, type ResolvedColumn, type ViewContext } from "@tessera/core/views";
import { useState } from "react";
import { Setting } from "../build/controls";
import { Modal } from "../Modal";

export function FormatDialog({ col, format, sample, ctx, onSave, onClose }: { col: ResolvedColumn; format: string | undefined; sample: Cell | undefined; ctx: ViewContext; onSave: (f: string | undefined) => void; onClose: () => void }) {
	const kind = formatKind(col);
	const presets = kind === "date" ? DATE_PRESETS : NUMBER_PRESETS;
	const isPreset = (f: string | undefined) => f === undefined || presets.some((p) => p.format === f);
	const [choice, setChoice] = useState(format === undefined ? "" : isPreset(format) ? format : "custom");
	const [custom, setCustom] = useState(format && !isPreset(format) ? format : kind === "date" ? "ddd D MMM YYYY" : "#,##0.00");
	const chosen = choice === "" ? undefined : choice === "custom" ? custom.trim() : choice;
	const issue = kind && chosen ? formatIssue(kind, chosen) : null;
	const show = (f: string | undefined) => (sample && sample.value !== null && sample.value !== undefined ? formatCell(sample, col, f, ctx).text : "");
	const fallback = defaultFormat(col, ctx);
	const label = (text: string, f: string | undefined) => {
		const s = show(f);
		return s ? `${text} (${s})` : text;
	};
	if (!kind) return null;
	return (
		<Modal title={`Format ${col.label}`} onClose={onClose} className="ts-format-dialog">
			<Setting label="Show as">
				<select className="ts-input" aria-label="Show as" value={choice} onChange={(e) => setChoice(e.target.value)}>
					<option value="">{label("The column's own", fallback)}</option>
					{presets.map((p) => (
						<option key={p.format} value={p.format}>
							{label(p.label, p.format)}
						</option>
					))}
					<option value="custom">A pattern of my own…</option>
				</select>
			</Setting>
			{choice === "custom" && (
				<Setting label="Pattern" hint={kind === "date" ? "Like ddd D MMM YYYY or DD/MM/YY." : "Like #,##0.00, 0%, or currency:EUR."} problems={issue ? [issue] : []}>
					<input className="ts-input" aria-label="Pattern" value={custom} autoFocus onChange={(e) => setCustom(e.target.value)} />
				</Setting>
			)}
			{sample && !issue && show(chosen) && (
				<p className="ts-muted">
					Shows as <strong>{show(chosen)}</strong>
				</p>
			)}
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={onClose}>
					Cancel
				</button>
				<button
					type="button"
					className="ts-btn is-primary"
					disabled={!!issue || (choice === "custom" && !custom.trim())}
					onClick={() => {
						onSave(chosen);
						onClose();
					}}
				>
					Save
				</button>
			</footer>
		</Modal>
	);
}
