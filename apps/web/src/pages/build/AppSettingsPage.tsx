import { getRouteApi } from "@tanstack/react-router";
import { Icon } from "../../components/Icon";
import { WebAddress } from "../../components/WebAddress";
import { ColorPicker, IconPicker, Setting, TextSetting } from "../../components/build/controls";
import { issuesOf } from "../../lib/draft";
import { BuildPage, useBuildPage } from "./common";

const route = getRouteApi("/authed/a/$app/edit");

/** The app's own settings: its name, icon, colour and web address. */
export function AppSettingsPage() {
	const { app: appId } = route.useParams();
	const { app, draft, denied } = useBuildPage(appId);
	if (denied) return <BuildPage title="App settings" denied />;
	if (!draft || !app) return null;
	const d = draft.design;
	const issues = issuesOf(d);
	const at = (key: string) => issues.filter((i) => i.at === key).map((i) => i.message);

	return (
		<BuildPage title="App settings" icon={<Icon name="settings" size={20} />} denied={false}>
			<TextSetting label="Name" value={d.name} problems={at("app:name")} onChange={(v) => draft.change((x) => void (x.name = v), "app:name")} />
			<Setting label="Icon">
				<IconPicker label="App icon" value={d.icon} color={d.color ?? undefined} onChange={(icon) => draft.change((x) => void (x.icon = icon))} />
			</Setting>
			<Setting label="Colour" hint="Used for the app's icon.">
				<ColorPicker label="App colour" value={d.color} none="The theme's accent" onChange={(c) => draft.change((x) => void (x.color = c))} />
			</Setting>
			<Setting label="Published">
				<span className="ts-muted">Version {app.version}</span>
			</Setting>
			<WebAddress prefix={`/${app.workspaceSlug}/`} value={app.slug} endpoint={`/api/apps/${app.id}/slug`} />
			{at("app:groups").map((m, i) => (
				<p key={i} className="ts-error">
					{m}
				</p>
			))}
		</BuildPage>
	);
}
