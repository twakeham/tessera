import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { newGroup } from "@tessera/core/appDesign";
import { useMemo } from "react";
import { DraftBar } from "../components/build/DraftBar";
import { Icon } from "../components/Icon";
import { TopBar } from "../components/TopBar";
import { recordsQuery, typesByGroup } from "../lib/api";
import { useDraft, useEditing, useWorkingApp } from "../lib/draft";

const route = getRouteApi("/authed/a/$app");

/**
 * An open app: the top bar, a sidebar of its types by group (with how many records each has), and the page. In Edit
 * app, the draft's bar, and the sidebar leads to the app's and groups' settings.
 */
export function AppLayout() {
	const { app: appId } = route.useParams();
	const { id: recordId } = useParams({ strict: false });
	const { app: a, error } = useWorkingApp(appId);
	const editing = useEditing(appId);
	const draft = useDraft(appId);
	const navigate = useNavigate();
	const records = useQuery(recordsQuery(appId));
	const counts = useMemo(() => {
		const n = new Map<string, number>();
		for (const r of records.data ?? []) n.set(r.type, (n.get(r.type) ?? 0) + 1);
		return n;
	}, [records.data]);
	// On a record's page, its type is the current one.
	const recordType = recordId ? records.data?.find((r) => r.id === recordId)?.type : undefined;

	if (error) return <p className="ts-error ts-pad">{error.message}</p>;
	if (!a) return null;
	const addGroup = () => {
		if (!draft) return;
		const g = newGroup("New group", draft.design.definition.groups);
		draft.change((d) => void d.definition.groups.push(g));
		void navigate({ to: "/a/$app/edit/g/$group", params: { app: appId, group: g.key } });
	};
	return (
		<div className="ts-page">
			<TopBar workspaceId={a.workspaceId} app={a} />
			{editing && <DraftBar appId={appId} />}
			<div className="ts-app">
				<nav className={`ts-sidebar${editing ? " is-editing" : ""}`} aria-label={`${a.name} types`}>
					{editing && (
						<Link to="/a/$app/edit" params={{ app: a.id }} className="ts-nav-item" activeOptions={{ exact: true }} activeProps={{ className: "is-active", "aria-current": "page" }}>
							<Icon name="settings" />
							<span className="ts-nav-label">App settings</span>
						</Link>
					)}
					{typesByGroup(a.definition, editing).map(({ group, types }) => (
						<section key={group?.key ?? "-"} className="ts-nav-group">
							{group && (
								<h2 className="ts-nav-group-name">
									<span>{group.name}</span>
									{editing && (
										<Link to="/a/$app/edit/g/$group" params={{ app: a.id, group: group.key }} className="ts-nav-gear" aria-label={`${group.name} settings`} title="Group settings">
											<Icon name="settings-2" size={13} />
										</Link>
									)}
								</h2>
							)}
							{types.map((t) => (
								<Link
									key={t.key}
									to="/a/$app/t/$type"
									params={{ app: a.id, type: t.key }}
									className={`ts-nav-item${recordType === t.key ? " is-active" : ""}`}
									activeProps={{ className: "is-active", "aria-current": "page" }}
								>
									<Icon name={t.icon} color={t.color} />
									<span className="ts-nav-label">{t.plural || t.name}</span>
									<span className="ts-nav-count">{records.data ? (counts.get(t.key) ?? 0) : ""}</span>
								</Link>
							))}
							{editing && types.length === 0 && <p className="ts-nav-empty">No types yet</p>}
						</section>
					))}
					{editing && (
						<button type="button" className="ts-nav-add" disabled={!draft} onClick={addGroup}>
							<Icon name="plus" size={14} />
							Add group
						</button>
					)}
				</nav>
				<main className="ts-app-main">
					<Outlet />
				</main>
			</div>
		</div>
	);
}

/** An app with no types yet. */
export function EmptyApp() {
	return <p className="ts-muted ts-pad">This app has no types yet.</p>;
}
