import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link, Outlet, useParams } from "@tanstack/react-router";
import { useMemo } from "react";
import { Icon } from "../components/Icon";
import { TopBar } from "../components/TopBar";
import { appQuery, recordsQuery, typesByGroup } from "../lib/api";

const route = getRouteApi("/authed/a/$app");

/** An open app: the top bar, a sidebar of its types by group (with how many records each has), and the page. */
export function AppLayout() {
	const { app: appId } = route.useParams();
	const { id: recordId } = useParams({ strict: false });
	const app = useQuery(appQuery(appId));
	const records = useQuery(recordsQuery(appId));
	const counts = useMemo(() => {
		const n = new Map<string, number>();
		for (const r of records.data ?? []) n.set(r.type, (n.get(r.type) ?? 0) + 1);
		return n;
	}, [records.data]);
	// On a record's page, its type is the current one.
	const recordType = recordId ? records.data?.find((r) => r.id === recordId)?.type : undefined;

	if (app.isError) return <p className="ts-error ts-pad">{app.error.message}</p>;
	if (!app.data) return null;
	const a = app.data;
	return (
		<div className="ts-page">
			<TopBar workspaceId={a.workspaceId} app={a} />
			<div className="ts-app">
				<nav className="ts-sidebar" aria-label={`${a.name} types`}>
					{typesByGroup(a.definition).map(({ group, types }) => (
						<section key={group?.key ?? "-"} className="ts-nav-group">
							{group && <h2 className="ts-nav-group-name">{group.name}</h2>}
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
						</section>
					))}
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
