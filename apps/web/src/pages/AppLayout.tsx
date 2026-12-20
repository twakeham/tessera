import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { moveItem, newGroup, newType } from "@tessera/core/appDesign";
import { VIEW_KIND_ICON } from "@tessera/core/views";
import { useMemo, useState } from "react";
import { DraftBar } from "../components/build/DraftBar";
import { Icon } from "../components/Icon";
import { TopBar } from "../components/TopBar";
import { recordsQuery, typesByGroup } from "../lib/api";
import { useDraft, useEditing, useWorkingApp } from "../lib/draft";
import { useRecordUndoKeys } from "../lib/records";
import { listedViews, tabsOf, useMyViews, type ShownView } from "../lib/views";

const route = getRouteApi("/authed/a/$app");

/** What's being dragged in the sidebar: "type:<key>" or "group:<key>". */
const DRAG_TYPE = "application/x-tessera-nav";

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
	const my = useMyViews(appId);
	useRecordUndoKeys(appId);
	const collapsedKey = `tessera:nav-collapsed:${appId}`;
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(collapsedKey) ?? "[]") as string[]));
	const toggle = (key: string) =>
		setCollapsed((c) => {
			const next = new Set(c);
			if (!next.delete(key)) next.add(key);
			localStorage.setItem(collapsedKey, JSON.stringify([...next]));
			return next;
		});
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
	const addType = (group: string) => {
		if (!draft) return;
		const t = newType("New type", group, draft.design.definition.types);
		draft.change((d) => void d.definition.types.push(t));
		void navigate({ to: "/a/$app/edit/t/$type", params: { app: appId, type: t.key } });
	};
	/** Drag and drop: a type before another (or to the end of a group), a group before another. */
	const dropType = (key: string, group: string, before: string | null) =>
		draft?.change((d) => {
			const types = d.definition.types;
			const t = types.find((x) => x.key === key);
			if (!t || key === before) return;
			const rest = types.filter((x) => x.key !== key);
			const lastInGroup = rest.map((x) => x.group).lastIndexOf(group);
			const at = before ? rest.findIndex((x) => x.key === before) : lastInGroup >= 0 ? lastInGroup + 1 : rest.length;
			rest.splice(at, 0, { ...t, group });
			d.definition.types = rest;
		});
	const dropGroup = (key: string, before: string) =>
		draft?.change((d) => {
			const gs = d.definition.groups;
			const from = gs.findIndex((g) => g.key === key);
			const to = gs.findIndex((g) => g.key === before);
			if (from >= 0 && to >= 0 && from !== to) d.definition.groups = moveItem(gs, from, from < to ? to - 1 : to);
		});
	const dragProps = (data: string) =>
		editing && draft
			? {
					draggable: true,
					onDragStart: (e: React.DragEvent) => {
						e.dataTransfer.setData(DRAG_TYPE, data);
						e.dataTransfer.effectAllowed = "move";
					},
				}
			: {};
	const dropProps = (onDrop: (dragged: string) => void) =>
		editing && draft
			? {
					onDragOver: (e: React.DragEvent) => {
						if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
						e.preventDefault();
						e.currentTarget.classList.add("is-drop-target");
					},
					onDragLeave: (e: React.DragEvent) => e.currentTarget.classList.remove("is-drop-target"),
					onDrop: (e: React.DragEvent) => {
						e.preventDefault();
						e.stopPropagation();
						e.currentTarget.classList.remove("is-drop-target");
						onDrop(e.dataTransfer.getData(DRAG_TYPE));
					},
				}
			: {};
	const onTypeDrop = (group: string, before: string | null) => (dragged: string) => {
		if (dragged.startsWith("type:")) dropType(dragged.slice(5), group, before);
	};
	const viewLink = (v: ShownView, sub: boolean) => (
		<Link
			key={v.id}
			to="/a/$app/v/$view"
			params={{ app: a.id, view: v.id }}
			className={`ts-nav-item${sub ? " ts-nav-sub" : ""}`}
			activeProps={{ className: "is-active", "aria-current": "page" }}
			draggable={false}
		>
			<Icon name={v.icon || VIEW_KIND_ICON[v.def.kind]} size={sub ? 14 : 16} />
			<span className="ts-nav-label">{v.name}</span>
			{v.source === "mine" && (
				<span className="ts-nav-mine" title="Your own view">
					<Icon name="user" size={12} />
				</span>
			)}
		</Link>
	);
	const looseViews = listedViews(a.definition, my.views, null);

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
						<section key={group?.key ?? "-"} className="ts-nav-group" data-group={group?.key} {...(group ? dropProps(onTypeDrop(group.key, null)) : {})}>
							{group && (
								<h2
									className="ts-nav-group-name"
									{...dragProps(`group:${group.key}`)}
									{...dropProps((dragged) => {
										if (dragged.startsWith("group:")) dropGroup(dragged.slice(6), group.key);
										else onTypeDrop(group.key, types[0]?.key ?? null)(dragged);
									})}
								>
									<span>{group.name}</span>
									{editing && (
										<span className="ts-nav-tools">
											<button type="button" className="ts-nav-gear" aria-label={`Add a type to ${group.name}`} title="Add type" disabled={!draft} onClick={() => addType(group.key)}>
												<Icon name="plus" size={13} />
											</button>
											<Link to="/a/$app/edit/g/$group" params={{ app: a.id, group: group.key }} className="ts-nav-gear" aria-label={`${group.name} settings`} title="Group settings">
												<Icon name="settings-2" size={13} />
											</Link>
										</span>
									)}
								</h2>
							)}
							{types.map((t) => {
								const subs = tabsOf(t, a.definition, my.views).slice(1);
								const open = !collapsed.has(t.key);
								return (
								<div key={t.key} className="ts-nav-type">
								<div className="ts-nav-row" data-type={t.key} {...dragProps(`type:${t.key}`)} {...(group ? dropProps(onTypeDrop(group.key, t.key)) : {})}>
									{subs.length > 0 && (
										<button type="button" className="ts-nav-toggle" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} ${t.plural || t.name} views`} title={open ? "Hide its views" : "Show its views"} onClick={() => toggle(t.key)}>
											<Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
										</button>
									)}
									<Link
										to="/a/$app/t/$type"
										params={{ app: a.id, type: t.key }}
										className={`ts-nav-item${recordType === t.key ? " is-active" : ""}`}
										activeProps={{ className: "is-active", "aria-current": "page" }}
										draggable={false}
									>
										<Icon name={t.icon} color={t.color} />
										<span className="ts-nav-label">{t.plural || t.name}</span>
										<span className="ts-nav-count">{records.data ? (counts.get(t.key) ?? 0) : ""}</span>
									</Link>
									{editing && (
										<Link to="/a/$app/edit/t/$type" params={{ app: a.id, type: t.key }} className="ts-nav-gear ts-nav-type-gear" aria-label={`${t.plural || t.name} settings`} title="Type settings">
											<Icon name="settings-2" size={13} />
										</Link>
									)}
								</div>
								{open && subs.length > 0 && <div className="ts-nav-subs">{subs.map((v) => viewLink(v, true))}</div>}
								</div>
								);
							})}
							{group && listedViews(a.definition, my.views, group.key).map((v) => viewLink(v, false))}
							{editing && types.length === 0 && <p className="ts-nav-empty">No types yet</p>}
						</section>
					))}
					{looseViews.length > 0 && (
						<section className="ts-nav-group" aria-label="Views">
							<h2 className="ts-nav-group-name">
								<span>Views</span>
							</h2>
							{looseViews.map((v) => viewLink(v, false))}
						</section>
					)}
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
