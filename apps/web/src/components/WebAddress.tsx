import { useQueryClient } from "@tanstack/react-query";
import { slugify, slugProblem } from "@tessera/core/urls";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useToast } from "./Toasts";

/**
 * A workspace's or app's web address: the part of it that's theirs, typed and saved at once (not with the draft). The
 * old one keeps leading there.
 */
export function WebAddress({ label = "Web address", prefix, value, endpoint, workspace, onSaved }: { label?: string; prefix: string; value: string; endpoint: string; workspace?: boolean; onSaved?: () => void }) {
	const qc = useQueryClient();
	const toast = useToast();
	const [text, setText] = useState(value);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	useEffect(() => setText(value), [value]);
	const slug = text.trim();
	const problem = slug === value ? null : slugProblem(slug, workspace);
	const save = async () => {
		if (problem || slug === value) return;
		setSaving(true);
		setError(null);
		try {
			await api(endpoint, { method: "PATCH", json: { slug } });
			await qc.invalidateQueries();
			toast.show({ message: `The web address is now ${prefix}${slug}. The old one still leads here.` });
			onSaved?.();
		} catch (e) {
			setError((e as Error).message);
		} finally {
			setSaving(false);
		}
	};
	return (
		<div className="ts-setting">
			<div className="ts-setting-label">{label}</div>
			<div className="ts-setting-body">
				<form
					className="ts-web-address"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<span className="ts-faint">{prefix}</span>
					<input className="ts-input" aria-label={label} value={text} aria-invalid={!!(problem || error)} onChange={(e) => setText(e.target.value)} onBlur={() => setText((t) => (slugProblem(t.trim(), workspace) && slugify(t) ? slugify(t) : t))} />
					{slug !== value && (
						<>
							<button type="submit" className="ts-btn is-small is-primary" disabled={!!problem || saving}>
								Save
							</button>
							<button type="button" className="ts-btn is-small" onClick={() => (setText(value), setError(null))}>
								Cancel
							</button>
						</>
					)}
				</form>
				<div className="ts-setting-hint">Changing it keeps the old address working.</div>
				{(problem || error) && (
					<div className="ts-cell-problem is-error" role="alert">
						{problem ?? error}
					</div>
				)}
			</div>
		</div>
	);
}
