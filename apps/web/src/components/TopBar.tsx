import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { appQuery, appsQuery, meQuery, type AppDetail } from "../lib/api";
import { authClient } from "../lib/auth";
import { setEditing, useEditing } from "../lib/draft";
import { Icon } from "./Icon";
import { Menu } from "./Menu";

/** Edit app, for builders when they're not already editing; it says when there's a draft in progress. */
function EditAppButton({ appId }: { appId: string }) {
	const app = useQuery(appQuery(appId)).data;
	const editing = useEditing(appId);
	const queryClient = useQueryClient();
	if (!app?.canBuild || editing) return null;
	const start = async () => {
		// The latest draft, in case another builder has changed it.
		await queryClient.invalidateQueries({ queryKey: appQuery(appId).queryKey });
		setEditing(appId, true);
	};
	return (
		<button type="button" className="ts-btn is-small" onClick={() => void start()} title={app.draft ? `A draft is in progress${app.draft.updatedBy ? ` (last changed by ${app.draft.updatedBy})` : ""}.` : undefined}>
			<Icon name="pencil-ruler" size={14} />
			Edit app
			{app.draft && <span className="ts-badge">Draft</span>}
		</button>
	);
}

/** The bar across the top: home, the workspace, the open app (with a switcher) and the account menu. */
export function TopBar({ workspaceId, app }: { workspaceId: string; app?: Pick<AppDetail, "id" | "name" | "icon" | "color"> }) {
	const me = useQuery(meQuery).data;
	const apps = useQuery(appsQuery(workspaceId)).data ?? [];
	const ws = me?.workspaces.find((w) => w.id === workspaceId);
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const signOut = async () => {
		await authClient.signOut();
		queryClient.clear();
		await navigate({ to: "/sign-in", search: {} });
	};
	const initials = (me?.user.name ?? "?")
		.split(/\s+/)
		.map((p) => p[0])
		.join("")
		.slice(0, 2)
		.toUpperCase();

	return (
		<header className="ts-topbar">
			<Link to="/w/$ws" params={{ ws: workspaceId }} className="ts-brand" aria-label="Workspace home">
				<span className="ts-brand-mark" aria-hidden />
				<span className="ts-brand-name">{ws?.name ?? "Tessera"}</span>
			</Link>
			{app && (
				<>
					<span className="ts-crumb-sep" aria-hidden>
						/
					</span>
					<Menu
						label="Switch app"
						className="ts-app-switch"
						button={
							<>
								<Icon name={app.icon} color={app.color ?? undefined} />
								<span>{app.name}</span>
								<Icon name="chevron-down" size={14} className="ts-faint" />
							</>
						}
					>
						{(close) => (
							<>
								{apps.map((a) => (
									<Link key={a.id} to="/a/$app" params={{ app: a.id }} className={`ts-menu-item${a.id === app.id ? " is-active" : ""}`} role="menuitem" onClick={close}>
										<Icon name={a.icon} color={a.color ?? undefined} />
										<span>{a.name}</span>
									</Link>
								))}
								<div className="ts-menu-sep" />
								<Link to="/w/$ws" params={{ ws: workspaceId }} className="ts-menu-item" role="menuitem" onClick={close}>
									<Icon name="layout-grid" />
									<span>All apps</span>
								</Link>
							</>
						)}
					</Menu>
				</>
			)}
			<div className="ts-topbar-end">
				{app && <EditAppButton appId={app.id} />}
				<Menu label="Account" className="ts-avatar" align="end" button={initials}>
					{() => (
						<>
							<div className="ts-menu-head">
								<div className="ts-menu-title">{me?.user.name}</div>
								<div className="ts-faint">{me?.user.email}</div>
							</div>
							<div className="ts-menu-sep" />
							<button type="button" className="ts-menu-item" role="menuitem" onClick={() => void signOut()}>
								<Icon name="log-out" />
								<span>Sign out</span>
							</button>
						</>
					)}
				</Menu>
			</div>
		</header>
	);
}
