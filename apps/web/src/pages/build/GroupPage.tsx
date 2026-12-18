import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useRef } from "react";
import { keyFromName, renameGroupKey } from "@tessera/core/appDesign";
import { Icon } from "../../components/Icon";
import { IconPicker, Setting, StatusList, TextSetting } from "../../components/build/controls";
import { issuesOf } from "../../lib/draft";
import { BuildPage, useBuildPage, useNavigateSoon } from "./common";

const route = getRouteApi("/authed/a/$app/edit/g/$group");

/** A group's settings: name, icon and statuses (its types use them unless they have their own); and Delete. */
export function GroupPage() {
	const { app: appId, group: urlKey } = route.useParams();
	const { draft, denied } = useBuildPage(appId);
	const navigate = useNavigate();
	const navigateSoon = useNavigateSoon();
	const last = useRef(-1);
	if (denied) return <BuildPage title="Group" denied />;
	if (!draft) return null;
	const def = draft.design.definition;
	const found = def.groups.findIndex((g) => g.key === urlKey);
	// While its key follows its name, the address briefly names the old key: stay on the one last shown.
	const index = found >= 0 ? found : last.current < def.groups.length ? last.current : -1;
	last.current = index;
	const group = def.groups[index];
	if (!group)
		return (
			<p className="ts-muted ts-pad">
				This group isn't in the draft. <Link to="/a/$app/edit" params={{ app: appId }}>App settings</Link>
			</p>
		);
	const key = group.key;
	const published = draft.base.definition.groups.some((g) => g.key === key);
	const types = def.types.filter((t) => t.group === key);
	const using = types.filter((t) => !t.statuses?.length);
	const usedBy = !types.length ? "None of the app's types are in it yet." : using.length ? `Used by ${using.map((t) => t.plural || t.name).join(", ")}.` : "Its types all have statuses of their own, so these aren't used.";
	const issues = issuesOf(draft.design).filter((i) => i.at.startsWith(`group:${key}:`));
	const at = (...keys: string[]) => issues.filter((i) => keys.some((k) => i.at === `group:${key}:${k}`)).map((i) => i.message.replace(/^[^:]*: /, ""));

	const rename = (name: string) => {
		// Until it's published, its key follows its name.
		const others = def.groups.filter((g) => g.key !== key).map((g) => g.key);
		const next = published ? key : keyFromName(name, key, others);
		draft.change((d) => {
			d.definition.groups[index].name = name;
			if (next !== key) d.definition = renameGroupKey(d.definition, key, next);
		}, `group:${index}:name`);
		if (next !== key) navigateSoon(() => void navigate({ to: "/a/$app/edit/g/$group", params: { app: appId, group: next }, replace: true }));
	};
	const remove = () => {
		draft.change((d) => void d.definition.groups.splice(index, 1));
		void navigate({ to: "/a/$app/edit", params: { app: appId } });
	};

	return (
		<BuildPage title={group.name || "Group"} icon={<Icon name={group.icon} size={20} />} denied={false}>
			<TextSetting label="Name" value={group.name} problems={at("name", "key")} hint={published ? `Key: ${key}. It's fixed now the group is published.` : `Key: ${key}. It follows the name until the group is published.`} onChange={rename} />
			<Setting label="Icon">
				<IconPicker label="Group icon" value={group.icon} onChange={(icon) => draft.change((d) => void (d.definition.groups[index].icon = icon))} />
			</Setting>
			<Setting label="Statuses" hint={`${usedBy} Types without statuses of their own use these; new records start with the first.`} problems={at("statuses")}>
				<StatusList
					statuses={group.statuses}
					colors={group.statusColors}
					onChange={(statuses, colors) =>
						draft.change((d) => {
							const g = d.definition.groups[index];
							g.statuses = statuses;
							if (colors) g.statusColors = colors;
							else delete g.statusColors;
						})
					}
				/>
			</Setting>
			<Setting label="Types">
				{types.length ? (
					<div className="ts-chips">
						{types.map((t) => (
							<Link key={t.key} to="/a/$app/t/$type" params={{ app: appId, type: t.key }} className="ts-chip is-link">
								<Icon name={t.icon} size={13} color={t.color} />
								{t.plural || t.name}
							</Link>
						))}
					</div>
				) : (
					<span className="ts-faint">None yet.</span>
				)}
			</Setting>
			<div className="ts-build-danger">
				<button type="button" className="ts-btn is-danger" disabled={types.length > 0 || def.groups.length === 1} onClick={remove}>
					<Icon name="trash-2" size={14} />
					Delete group
				</button>
				<span className="ts-faint">{types.length > 0 ? "Move or delete its types first." : def.groups.length === 1 ? "An app needs at least one group." : published ? "It goes when the draft is published." : ""}</span>
			</div>
		</BuildPage>
	);
}
