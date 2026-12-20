import { useNavigate } from "@tanstack/react-router";
import { applyTweaks, fitTweaks, hasTweaks, tweaksBetween } from "@tessera/core/appViews";
import { VIEW_HEIGHTS, type LayoutView } from "@tessera/core/formLayout";
import { sourceTypes, withThisRecord, type ViewDef, type ViewRow } from "@tessera/core/views";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { AppData } from "../../lib/records";
import { useMyViews } from "../../lib/views";
import { Icon } from "../Icon";
import { ViewPanel, type MenuItem, type ViewState } from "../views/ViewPanel";

/** Where someone's changes to a form's view part are kept, and their own version of it ("…#mine"). */
export const formViewKey = (typeKey: string, partId: string) => `form:${typeKey}:${partId}`;

/**
 * A View part on a record's form: the part's view, filtered by the record, with a slim toolbar. Someone's changes
 * are kept for them ("Modified"); "Save as my version" makes them the version they see from then on. Drawn once it's
 * in sight. `preview` (the designer's): changes are kept only while it's open.
 */
export function FormView({ part, row, data, preview }: { part: LayoutView; row: ViewRow; data: AppData; preview?: boolean }) {
	const ref = useRef<HTMLElement>(null);
	const [seen, setSeen] = useState(false);
	useEffect(() => {
		const el = ref.current;
		if (!el || seen) return;
		if (typeof IntersectionObserver === "undefined") return setSeen(true);
		const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "200px" });
		io.observe(el);
		return () => io.disconnect();
	}, [seen]);
	const types = sourceTypes(part.def, data.ctx.types);
	const label = types.length === 1 ? (types[0].plural || types[0].name).toLowerCase() : "records";
	const height = VIEW_HEIGHTS[part.height ?? "medium"];
	return (
		<section ref={ref} className="ts-form-view" aria-label={part.caption || "View"} style={{ "--ts-embed-rows": height } as CSSProperties}>
			{part.caption && <h3 className="ts-form-view-caption">{part.caption}</h3>}
			{seen ? <Embedded part={part} row={row} data={data} preview={preview} label={label} /> : <div className="ts-form-view-wait" aria-hidden />}
		</section>
	);
}

function Embedded({ part, row, data, preview, label }: { part: LayoutView; row: ViewRow; data: AppData; preview?: boolean; label: string }) {
	const appId = data.app.id;
	const my = useMyViews(appId);
	const navigate = useNavigate();
	const lookup = useMemo(() => ({ types: data.ctx.types, groups: data.ctx.groups }), [data]);
	const key = formViewKey(row.type.key, part.id);
	const [local, setLocal] = useState<ViewDef | null>(null);
	useEffect(() => setLocal(null), [part.def]);

	const state = useMemo((): ViewState & { mine: boolean } => {
		if (preview) return { def: local ?? part.def, modified: !!local, mine: false, change: setLocal, reset: () => setLocal(null) };
		const mineRaw = my.tweaks[`${key}#mine`];
		const base = mineRaw ? applyTweaks(part.def, fitTweaks(mineRaw, part.def, lookup)) : part.def;
		const raw = my.tweaks[key];
		const fitted = raw ? fitTweaks(raw, base, lookup) : {};
		return {
			def: applyTweaks(base, fitted),
			modified: hasTweaks(fitted),
			mine: hasTweaks(mineRaw),
			change: (next) => my.setTweaks(key, tweaksBetween(base, next)),
			reset: () => my.setTweaks(key, {}),
		};
	}, [preview, local, part.def, my, key, lookup]);

	const more: MenuItem[] = [];
	if (!preview) {
		if (state.modified)
			more.push({
				label: "Save as my version",
				icon: "user",
				run: () => {
					my.setTweaks(`${key}#mine`, tweaksBetween(part.def, state.def));
					my.setTweaks(key, {});
				},
			});
		if (state.mine)
			more.push({
				label: "Go back to the form's version",
				icon: "undo-2",
				run: () => {
					my.setTweaks(`${key}#mine`, {});
					my.setTweaks(key, {});
				},
			});
		more.push({
			label: "Open as a view of my own",
			icon: "external-link",
			run: () =>
				void my
					.create({ name: `${part.caption || "View"}: ${row.name}`, def: withThisRecord(state.def, row, data.ctx) })
					.then((v) => navigate({ to: "/a/$app/v/$view", params: { app: appId, view: v.id } })),
		});
	}
	return (
		<div className={`ts-embed${state.def.kind === "table" ? " is-table" : ""}`}>
			{state.mine && !state.modified && (
				<span className="ts-form-view-mine" title="You've saved your own version of this view">
					<Icon name="user" size={12} /> Your version
				</span>
			)}
			<ViewPanel data={data} state={state} viewKey={key} label={label} fileNames={[part.caption || label, row.name]} host={row} toolbar={part.toolbar === false ? "none" : "slim"} more={more} />
		</div>
	);
}
