import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { Icon } from "../components/Icon";
import { TopBar } from "../components/TopBar";
import { WebAddress } from "../components/WebAddress";
import { api, appsQuery, meQuery, packsQuery, type AppSummary } from "../lib/api";

const route = getRouteApi("/authed/w/$ws");

/** A workspace's home: its apps as tiles, and New app. */
export function WorkspaceHome() {
	const { ws } = route.useParams();
	const me = useQuery(meQuery).data;
	const apps = useQuery(appsQuery(ws));
	const dialog = useRef<HTMLDialogElement>(null);
	const workspace = me?.workspaces.find((w) => w.id === ws);

	return (
		<div className="ts-page">
			<TopBar workspaceId={ws} />
			<main className="ts-home">
				<h1>{workspace?.name ?? "Workspace"}</h1>
				{apps.isError && <p className="ts-error">{apps.error.message}</p>}
				<div className="ts-tiles">
					{apps.data?.map((a) => (
						<Link key={a.id} to="/a/$app" params={{ app: a.id }} className="ts-tile">
							<Icon name={a.icon} size={28} color={a.color ?? "var(--interactive-accent)"} />
							<span className="ts-tile-name">{a.name}</span>
							<span className="ts-faint">{a.records === 1 ? "1 record" : `${a.records} records`}</span>
						</Link>
					))}
					<button type="button" className="ts-tile is-new" onClick={() => dialog.current?.showModal()}>
						<Icon name="plus" size={28} />
						<span className="ts-tile-name">New app</span>
						<span className="ts-faint">Start from a template</span>
					</button>
				</div>
				{apps.data?.length === 0 && <p className="ts-muted">No apps yet. Start one from a template with New app.</p>}
				{workspace && (workspace.role === "owner" || workspace.role === "admin") && (
					<details className="ts-ws-settings">
						<summary>Workspace settings</summary>
						<WebAddress prefix={`${window.location.host}/`} value={workspace.slug} endpoint={`/api/workspaces/${ws}/slug`} workspace />
					</details>
				)}
			</main>
			<NewAppDialog ref={dialog} workspaceId={ws} />
		</div>
	);
}

/** Choose a pack to start a new app from; it opens once it's made. */
function NewAppDialog({ ref, workspaceId }: { ref: React.RefObject<HTMLDialogElement | null>; workspaceId: string }) {
	const packs = useQuery(packsQuery);
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const create = useMutation({
		mutationFn: (pack: string) => api<AppSummary>(`/api/workspaces/${workspaceId}/apps`, { method: "POST", json: { pack } }),
		onSuccess: async (app) => {
			await queryClient.invalidateQueries({ queryKey: ["apps", workspaceId] });
			ref.current?.close();
			await navigate({ to: "/a/$app", params: { app: app.id } });
		},
	});
	const { reset } = create;
	useEffect(() => {
		const d = ref.current;
		d?.addEventListener("close", reset);
		return () => d?.removeEventListener("close", reset);
	}, [ref, reset]);

	return (
		<dialog ref={ref} className="ts-dialog" aria-labelledby="ts-new-app-title">
			<header className="ts-dialog-head">
				<h2 id="ts-new-app-title">New app</h2>
				<button type="button" className="ts-icon-btn" aria-label="Close" onClick={() => ref.current?.close()}>
					<Icon name="x" />
				</button>
			</header>
			<p className="ts-muted">Start from a template. You can change everything about it later.</p>
			{packs.isError && <p className="ts-error">{packs.error.message}</p>}
			{create.isError && (
				<p className="ts-error" role="alert">
					{create.error.message}
				</p>
			)}
			<div className="ts-pack-list">
				{packs.data?.map((p) => (
					<button key={p.id} type="button" className="ts-pack" disabled={create.isPending} onClick={() => create.mutate(p.id)}>
						<Icon name={p.icon} size={22} color="var(--interactive-accent)" />
						<span className="ts-pack-body">
							<span className="ts-pack-name">
								{p.name}
								{create.isPending && create.variables === p.id && <span className="ts-faint"> · setting up…</span>}
							</span>
							<span className="ts-muted">{p.description}</span>
							<span className="ts-faint">
								{p.types.join(", ")}
								{p.examples && " · with example records"}
							</span>
						</span>
					</button>
				))}
			</div>
		</dialog>
	);
}
