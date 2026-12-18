import { getRouteApi, Link } from "@tanstack/react-router";
import type { EntityTypeDef } from "@tessera/core/types";
import { useRef } from "react";
import { Setting } from "../../components/build/controls";
import { KIND_INFO } from "../../components/build/fieldPanes";
import { OrderedPicker, Toggle } from "../../components/build/fieldControls";
import { issuesOf } from "../../lib/draft";
import { BuildPage, useBuildPage } from "./common";
import { TypeBuildPage } from "./TypeBuildPage";

const route = getRouteApi("/authed/a/$app/edit/t/$type/display");

/** How a type's records are shown: what they sit inside (parent fields), their subtitle, and their page. */
export function TypeDisplayPage() {
	const { app: appId, type: urlKey } = route.useParams();
	const { draft, denied } = useBuildPage(appId);
	const last = useRef(-1);
	if (denied) return <BuildPage title="Type" denied />;
	if (!draft) return null;
	const def = draft.design.definition;
	const found = def.types.findIndex((t) => t.key === urlKey);
	const index = found >= 0 ? found : last.current < def.types.length ? last.current : -1;
	last.current = index;
	const t = def.types[index];
	if (!t)
		return (
			<p className="ts-muted ts-pad">
				This type isn't in the draft. <Link to="/a/$app/edit" params={{ app: appId }}>App settings</Link>
			</p>
		);
	const issues = issuesOf(draft.design);
	const at = (what: string) => issues.filter((i) => i.at === `type:${t.key}:${what}`).map((i) => i.message.replace(/^[^:]*: /, ""));
	const set = (fn: (x: EntityTypeDef) => void) => draft.change((d) => void fn(d.definition.types[index]));
	const relations = t.fields.filter((f) => f.kind === "relation" && f.key);
	const parent = relations.find((f) => f.key === t.parentFields?.[0]);
	const parentNames = parent ? (parent.targets ?? []).map((k) => def.types.find((x) => x.key === k)?.name.toLowerCase() ?? k).join(" or ") : "";
	const plural = (t.plural || t.name || "records").toLowerCase();

	return (
		<TypeBuildPage appId={appId} type={t}>
			<h2 className="ts-build-section">What they sit inside</h2>
			<Setting
				label="Parent fields"
				hint={
					parent
						? `${t.plural || "These records"} sit inside their ${parentNames || "parent"} (through “${parent.label}”), shown above the name on their page. With several fields, the first one filled in wins.`
						: "Relation fields that point at the record a record sits inside, such as a task's project. Its page shows where it sits."
				}
				problems={at("parentFields")}
			>
				<OrderedPicker
					label="Parent fields"
					empty={relations.length ? `None: ${plural} don't sit inside anything.` : "Add a relation field first."}
					values={t.parentFields ?? []}
					options={relations.map((f) => ({ value: f.key, label: f.label || f.key, icon: "link" }))}
					onChange={(v) => set((x) => (v.length ? (x.parentFields = v) : delete x.parentFields))}
				/>
			</Setting>

			<h2 className="ts-build-section">Subtitle</h2>
			<Setting label="Subtitle fields" hint="A line under a record's name: on its page, in link pickers and in search. Values are joined with “ · ”; empty ones are skipped." problems={at("card:subtitle")}>
				<OrderedPicker
					label="Subtitle fields"
					empty="No subtitle."
					values={t.card?.subtitle ?? []}
					options={t.fields.filter((f) => f.kind !== "relation" && f.key).map((f) => ({ value: f.key, label: f.label || f.key, icon: KIND_INFO[f.kind].icon }))}
					onChange={(v) =>
						set((x) => {
							if (v.length) x.card = { ...x.card, subtitle: v };
							else if (x.card) {
								delete x.card.subtitle;
								if (!Object.keys(x.card).length) delete x.card;
							}
						})
					}
				/>
			</Setting>

			<h2 className="ts-build-section">Record page</h2>
			<Setting label="Hide empty fields" hint="List only fields with a value, with a “Show empty fields” button for the rest. Fields with a problem always show.">
				<Toggle
					label="Hide empty fields"
					value={!!t.form?.hideEmpty}
					onChange={(v) =>
						set((x) => {
							if (v) x.form = { ...x.form, hideEmpty: true };
							else if (x.form) {
								delete x.form.hideEmpty;
								if (!Object.keys(x.form).length) delete x.form;
							}
						})
					}
				/>
			</Setting>
		</TypeBuildPage>
	);
}
