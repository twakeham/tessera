import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useRef } from "react";
import { deleteType, keyFromName, linksTo, renameTypeKey, viewsOnlyOf } from "@tessera/core/appDesign";
import { pluralOf } from "@tessera/core/inferType";
import { ColorPicker, IconPicker, Setting, StatusList, TextSetting } from "../../components/build/controls";
import { recordsQuery } from "../../lib/api";
import { BuildPage, useBuildPage, useNavigateSoon } from "./common";
import { issuesOf } from "../../lib/draft";
import { TypeBuildPage } from "./TypeBuildPage";

const route = getRouteApi("/authed/a/$app/edit/t/$type");

/** A type's General tab: name and plural, icon, colour, group, statuses; and Delete. */
export function TypeGeneralPage() {
	const { app: appId, type: urlKey } = route.useParams();
	const { draft, denied } = useBuildPage(appId);
	const records = useQuery(recordsQuery(appId)).data;
	const navigate = useNavigate();
	const navigateSoon = useNavigateSoon();
	const last = useRef(-1);
	if (denied) return <BuildPage title="Type" denied />;
	if (!draft) return null;
	const def = draft.design.definition;
	const found = def.types.findIndex((t) => t.key === urlKey);
	// While its key follows its name, the address briefly names the old key: stay on the one last shown.
	const index = found >= 0 ? found : last.current < def.types.length ? last.current : -1;
	last.current = index;
	const type = def.types[index];
	if (!type)
		return (
			<p className="ts-muted ts-pad">
				This type isn't in the draft. <Link to="/a/$app/edit" params={{ app: appId }}>App settings</Link>
			</p>
		);
	const key = type.key;
	const published = draft.base.definition.types.some((t) => t.key === key);
	const count = (records ?? []).filter((r) => r.type === key).length;
	const group = def.groups.find((g) => g.key === type.group);
	const issues = issuesOf(draft.design).filter((i) => i.at.startsWith(`type:${key}:`));
	const at = (...keys: string[]) => issues.filter((i) => keys.some((k) => i.at === `type:${key}:${k}`)).map((i) => i.message.replace(/^[^:]*: /, ""));
	const incoming = linksTo(def, key);
	const views = viewsOnlyOf(def, key).map((v) => `“${v.name}”`);
	const viewsGo = views.length ? ` Its ${views.length === 1 ? "view" : "views"} ${views.join(", ")} ${views.length === 1 ? "goes" : "go"} too.` : "";
	// Its key follows its name until it's published (or has records: they're stored under it).
	const keyFixed = published || count > 0;

	const rename = (name: string) => {
		const others = def.types.filter((t) => t.key !== key).map((t) => t.key);
		const next = keyFixed ? key : keyFromName(name, key, others);
		draft.change((d) => {
			const t = d.definition.types[index];
			// The plural follows the name while it's the usual plural of it.
			if (!t.plural || t.plural === pluralOf(t.name)) t.plural = pluralOf(name);
			t.name = name;
			if (next !== key) d.definition = renameTypeKey(d.definition, key, next);
		}, `type:${index}:name`);
		if (next !== key) navigateSoon(() => void navigate({ to: "/a/$app/edit/t/$type", params: { app: appId, type: next }, replace: true }));
	};
	const set = (fn: (t: (typeof def.types)[number]) => void, tag?: string) => draft.change((d) => void fn(d.definition.types[index]), tag);
	const remove = () => {
		draft.change((d) => {
			d.definition = deleteType(d.definition, key);
		});
		void navigate({ to: "/a/$app/edit", params: { app: appId } });
	};
	const own = !!type.statuses?.length;

	return (
		<TypeBuildPage appId={appId} type={type}>
			<TextSetting
				label="Name"
				value={type.name}
				problems={at("name", "key")}
				hint={keyFixed ? `Key: ${key}. It's fixed now ${published ? "the type is published" : "it has records"}.` : `Key: ${key}. It follows the name until the type is published.`}
				onChange={rename}
			/>
			<TextSetting label="Plural" value={type.plural} placeholder={pluralOf(type.name || "Ship")} onChange={(v) => set((t) => void (t.plural = v), `type:${index}:plural`)} />
			<Setting label="Icon">
				<IconPicker label="Type icon" value={type.icon} color={type.color} onChange={(icon) => set((t) => void (t.icon = icon))} />
			</Setting>
			<Setting label="Colour">
				<ColorPicker label="Type colour" value={type.color} onChange={(c) => set((t) => void (t.color = c ?? t.color))} />
			</Setting>
			<Setting label="Group" problems={at("group")}>
				<select className="ts-input" aria-label="Group" value={type.group} onChange={(e) => set((t) => void (t.group = e.target.value))}>
					{!group && <option value={type.group}>(missing group)</option>}
					{def.groups.map((g) => (
						<option key={g.key} value={g.key}>
							{g.name}
						</option>
					))}
				</select>
			</Setting>
			<Setting label="Statuses" problems={at("statuses")}>
				<div className="ts-radios" role="radiogroup" aria-label="Statuses">
					<label>
						<input
							type="radio"
							name="statuses"
							checked={!own}
							onChange={() =>
								set((t) => {
									delete t.statuses;
									delete t.statusColors;
								})
							}
						/>
						Its group's: {group?.statuses.join(", ") ?? "none"}
					</label>
					<label>
						<input
							type="radio"
							name="statuses"
							checked={own}
							onChange={() =>
								set((t) => {
									t.statuses = [...(group?.statuses ?? ["draft", "active", "done"])];
									if (group?.statusColors) t.statusColors = { ...group.statusColors };
								})
							}
						/>
						Its own
					</label>
				</div>
				{own && (
					<StatusList
						statuses={type.statuses!}
						colors={type.statusColors}
						onChange={(statuses, colors) =>
							set((t) => {
								t.statuses = statuses;
								if (colors) t.statusColors = colors;
								else delete t.statusColors;
							})
						}
					/>
				)}
			</Setting>
			<div className="ts-build-danger">
				<button type="button" className="ts-btn is-danger" disabled={incoming.length > 0} onClick={remove}>
					Delete type
				</button>
				<span className="ts-faint">
					{incoming.length > 0
						? `Change the relations that link to it first: ${incoming.join(", ")}.`
						: count > 0
							? `Its ${count === 1 ? "record is" : `${count} records are`} deleted when the draft is published (they can be recovered).${viewsGo}`
							: published
								? `It goes when the draft is published.${viewsGo}`
								: viewsGo.trim()}
				</span>
			</div>
		</TypeBuildPage>
	);
}
