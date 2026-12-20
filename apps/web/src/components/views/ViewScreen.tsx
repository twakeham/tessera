/**
 * A view on screen: a heading, a type's tabs (its default view, the app's others, then this person's) with each
 * view's menu (rename, what it shows, duplicate, default, export, delete), and the view itself (`ViewPanel`: its
 * toolbar, filter and records). Views of several types show on their own, without tabs.
 */
import { Link, useNavigate } from "@tanstack/react-router";
import { freeViewName, newAppView, readAppViews, typeAllView, viewPlace, type AppView } from "@tessera/core/appViews";
import type { AppDesign } from "@tessera/core/appDesign";
import { emptyView, VIEW_KIND_ICON, type ViewDef } from "@tessera/core/views";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDraft, useEditing } from "../../lib/draft";
import { useAppData } from "../../lib/records";
import { findView, tabsOf, useMyViews, useViewState, type ShownView } from "../../lib/views";
import { Toggle } from "../build/fieldControls";
import { Icon } from "../Icon";
import { Menu } from "../Menu";
import { usePopupMenu } from "../PopupMenu";
import { useToast } from "../Toasts";
import { useSqueeze } from "../useSqueeze";
import { ViewNameDialog, ViewShowsDialog } from "./ViewDialogs";
import { menuItems, ViewPanel, type MenuItem, type ViewPanelHandle } from "./ViewPanel";

type Dialog =
	| { kind: "save-mine" | "save-app" | "new-mine" | "new-app" | "copy-mine" | "copy-app" | "rename" | "shows" }
	| null;

const iconOf = (v: AppView) => v.icon || VIEW_KIND_ICON[v.def.kind];

/** The app's views in a design, to change (with ids). */
const viewsIn = (d: AppDesign) => (d.definition.views = readAppViews(d.definition.views));

/** One view: a type's default (`typeKey`) or any view by id (`viewId`). */
export function ViewScreen({ appId, typeKey, viewId }: { appId: string; typeKey?: string; viewId?: string }) {
	const { data, error } = useAppData(appId);
	const my = useMyViews(appId);
	const editing = useEditing(appId);
	const draft = useDraft(appId);
	const navigate = useNavigate();
	const toast = useToast();
	const [dialog, setDialog] = useState<Dialog>(null);
	// The tab's menu floats over the page: the tab bar scrolls sideways, so a menu inside it would be cut off.
	const tabMenu = usePopupMenu();
	const panelRef = useRef<ViewPanelHandle>(null);

	const def = data?.app.definition;
	const lookup = useMemo(() => ({ types: def?.types ?? [], groups: def?.groups ?? [] }), [def]);
	const view = useMemo(() => (def && viewId ? findView(def, my.views, viewId) : undefined), [def, my.views, viewId]);
	// Whose tabs show: the page's type, or the type the view is listed under.
	const type = useMemo(() => {
		if (!def) return undefined;
		if (typeKey) return def.types.find((t) => t.key === typeKey);
		if (!view) return undefined;
		const p = viewPlace(view.def, def.types, def.groups);
		return p.kind === "type" ? def.types.find((t) => t.key === p.key) : undefined;
	}, [def, typeKey, view]);
	const tabs = useMemo(() => (def && type ? tabsOf(type, def, my.views) : []), [def, type, my.views]);
	const current: ShownView | undefined = typeKey ? tabs[0] : view;
	// Cells edit in place only while "Edit in grid" is on; it starts off on each view.
	const [gridEdit, setGridEdit] = useState(false);
	useEffect(() => setGridEdit(false), [current?.id]);
	const state = useViewState(current, my, lookup);
	const layout = state?.def.kind ?? "table";
	const headRef = useRef<HTMLElement>(null);
	const headSqueeze = useSqueeze(headRef, 1, `${current?.id}|${layout}`);

	if (error) return <p className="ts-error ts-pad">{error.message}</p>;
	if (!data || !def) return null;
	if (typeKey && !type) return <p className="ts-muted ts-pad">This app has no “{typeKey}” type.</p>;
	if (!current || !state) {
		if (!my.loaded) return null;
		return (
			<p className="ts-muted ts-pad">
				There's no such view: it may have been deleted. <Link to="/a/$app" params={{ app: appId }}>Go to the app</Link>
			</p>
		);
	}

	const allViews = [...readAppViews(def.views), ...my.views];
	const plural = type ? type.plural || type.name : "";
	const count = type ? data.rows.filter((r) => r.type.key === type.key).length : null;
	const canDraft = editing && !!draft;

	const open = (v: { id: string }, isDefault = false) =>
		void (isDefault && type ? navigate({ to: "/a/$app/t/$type", params: { app: appId, type: type.key } }) : navigate({ to: "/a/$app/v/$view", params: { app: appId, view: v.id } }));
	/** A new view of this person's own. */
	const makeMine = async (name: string, icon: string, d: ViewDef) => open(await my.create({ name, ...(icon ? { icon } : {}), def: d }));
	/** A new view of the app's, in the draft. */
	const makeApp = (name: string, icon: string, d: ViewDef) => {
		if (!draft) return;
		let made: AppView | undefined;
		draft.change((x) => {
			const vs = viewsIn(x);
			made = newAppView(name, d, vs, icon || undefined);
			vs.push(made);
		});
		if (made) open(made);
	};
	const changeApp = (id: string, fn: (v: AppView) => AppView, tag?: string) =>
		draft?.change((x) => {
			x.definition.views = viewsIn(x).map((v) => (v.id === id ? fn(v) : v));
		}, tag);
	const blank = (): ViewDef => (type ? typeAllView(type).def : { ...emptyView(current.def.types) });
	const isDefault = !!type && tabs[0]?.id === current.id;

	const removeView = () => {
		if (current.source === "mine") {
			void my.remove(current);
		} else if (current.source === "app" && draft) {
			draft.change((x) => {
				x.definition.views = viewsIn(x).filter((v) => v.id !== current.id);
				for (const t of x.definition.types) if (t.defaultView === current.id) delete t.defaultView;
			});
			toast.show({ message: `Deleted the view “${current.name}” from the draft.`, action: { label: "Undo", run: () => draft.undo() } });
		}
		void (type ? navigate({ to: "/a/$app/t/$type", params: { app: appId, type: type.key } }) : navigate({ to: "/a/$app", params: { app: appId } }));
	};
	const setDefault = (on: boolean) => {
		if (!draft || !type) return;
		draft.change((x) => {
			const t = x.definition.types.find((y) => y.key === type.key);
			if (!t) return;
			if (on) t.defaultView = current.id;
			else delete t.defaultView;
		});
		open(current, on);
	};

	const menu: MenuItem[] = [];
	const mine = current.source === "mine";
	const ownable = mine || (current.source === "app" && canDraft);
	if (ownable) menu.push({ label: "Rename…", icon: "pencil", run: () => setDialog({ kind: "rename" }) }, { label: "What it shows…", icon: "filter", run: () => setDialog({ kind: "shows" }) });
	menu.push({ label: mine ? "Duplicate" : "Duplicate as my view", icon: "copy", run: () => setDialog({ kind: "copy-mine" }) });
	if (canDraft) menu.push({ label: mine ? "Copy into the app" : "Duplicate in the app", icon: "copy-plus", run: () => setDialog({ kind: "copy-app" }) });
	if (canDraft && current.source === "app" && type) {
		if (isDefault && type.defaultView === current.id) menu.push({ label: `Stop being ${plural.toLowerCase()}' default`, icon: "star-off", run: () => setDefault(false) });
		else if (!isDefault) menu.push({ label: `Make it ${plural.toLowerCase()}' default`, icon: "star", run: () => setDefault(true) });
	}
	menu.push({ label: "Export as CSV", icon: "download", run: () => panelRef.current?.exportCsv() });
	if (ownable) menu.push({ label: "Delete", icon: "trash-2", danger: true, run: removeView });

	const saves: MenuItem[] = [];
	if (!mine) saves.push({ label: "Save as my view…", icon: "user", run: () => setDialog({ kind: "save-mine" }) });
	if (canDraft && current.source === "app" && state.modified)
		saves.push({
			label: "Save to the app",
			icon: "upload",
			run: () => {
				const next = state.def;
				changeApp(current.id, (v) => ({ ...v, def: next }));
				state.reset();
			},
		});
	if (canDraft) saves.push({ label: "Save to the app as a new view…", icon: "copy-plus", run: () => setDialog({ kind: "save-app" }) });

	return (
		<div className={`ts-type${layout === "table" ? " is-table" : ""}`}>
			<header className="ts-type-head" ref={headRef}>
				{type ? (
					<>
						<Icon name={type.icon} size={20} color={type.color} />
						<h1>{plural}</h1>
						<span className="ts-faint">{count}</span>
					</>
				) : (
					<>
						<Icon name={iconOf(current)} size={20} />
						<h1>{current.name}</h1>
						{mine && <span className="ts-faint">· your view</span>}
						<Menu label={`${current.name} view actions`} className="ts-icon-btn" button={<Icon name="ellipsis" />}>
							{(close) => menuItems(menu, close)}
						</Menu>
					</>
				)}
				{layout === "table" && (
					<label className="ts-grid-edit" title={headSqueeze ? "Edit in grid" : undefined}>
						<Toggle label="Edit in grid" value={gridEdit} onChange={setGridEdit} />
						{!headSqueeze && <span aria-hidden>Edit in grid</span>}
					</label>
				)}
			</header>
			{type && (
				<div className="ts-view-tabs">
					<nav className="ts-tab-bar" aria-label={`${plural} views`}>
						{tabs.map((t, i) => {
							const active = t.id === current.id;
							const body = (
								<>
									<Icon name={iconOf(t)} size={14} />
									<span>{t.name}</span>
									{t.source === "mine" && (
										<span className="ts-view-mine" title="Your own view">
											<Icon name="user" size={12} />
										</span>
									)}
								</>
							);
							return (
								<div key={t.id} className={`ts-view-tab${active ? " is-active" : ""}`}>
									{i === 0 ? (
										<Link to="/a/$app/t/$type" params={{ app: appId, type: type.key }} className={`ts-tab${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
											{body}
										</Link>
									) : (
										<Link to="/a/$app/v/$view" params={{ app: appId, view: t.id }} className={`ts-tab${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
											{body}
										</Link>
									)}
									{active && (
										<button
											type="button"
											className="ts-icon-btn ts-view-tab-menu"
											aria-label={`${t.name} view actions`}
											aria-haspopup="menu"
											onClick={(e) => {
												const r = e.currentTarget.getBoundingClientRect();
												tabMenu.open({ x: r.left, y: r.bottom + 2 }, menu.map((it) => ({ label: it.label, icon: it.icon, danger: it.danger, onSelect: it.run })), `${t.name} view actions`);
											}}
										>
											<Icon name="ellipsis" size={14} />
										</button>
									)}
								</div>
							);
						})}
					</nav>
					<Menu label="New view" className="ts-icon-btn ts-view-add" button={<Icon name="plus" size={14} />}>
						{(close) =>
							menuItems(
								[
									{ label: "New view for me", icon: "user", run: () => setDialog({ kind: "new-mine" }) },
									...(canDraft ? [{ label: "New view for everyone", icon: "users", run: () => setDialog({ kind: "new-app" }) }] : []),
								],
								close,
							)
						}
					</Menu>
				</div>
			)}
			<ViewPanel
				data={data}
				state={state}
				viewKey={current.id}
				label={(type ? plural : current.name).toLowerCase()}
				fileNames={type ? [plural, current.name] : [current.name]}
				preferType={type}
				saves={saves}
				gridEdit={gridEdit}
				keys
				idPrefix="ts-"
				handle={panelRef}
			/>
			{tabMenu.menu}
			{dialog && dialog.kind === "shows" && (
				<ViewShowsDialog
					init={{ types: current.def.types, place: current.def.place }}
					types={def.types}
					groups={def.groups}
					auto={(types) => viewPlace({ ...current.def, types, place: undefined }, def.types, def.groups)}
					onClose={() => setDialog(null)}
					onSave={({ types, place }) => {
						const next = (d: ViewDef): ViewDef => {
							const out = { ...d, types, place };
							if (!place) delete out.place;
							return out;
						};
						if (mine) my.change(current.id, { def: next(current.def) });
						else changeApp(current.id, (v) => ({ ...v, def: next(v.def) }));
					}}
				/>
			)}
			{dialog && dialog.kind !== "shows" && (
				<ViewNameDialog
					{...nameDialog(dialog.kind, current, allViews)}
					onClose={() => setDialog(null)}
					onSave={({ name, icon }) => {
						const k = dialog.kind;
						if (k === "rename") {
							if (mine) my.change(current.id, { name, icon: icon || null });
							else
								changeApp(current.id, (v) => {
									const out: AppView = { ...v, name, icon };
									if (!icon) delete out.icon;
									return out;
								});
						} else if (k === "new-mine") void makeMine(name, icon, blank());
						else if (k === "new-app") makeApp(name, icon, blank());
						else if (k === "save-mine" || k === "copy-mine") {
							void makeMine(name, icon, state.def);
							if (k === "save-mine") state.reset();
						} else if (k === "save-app" || k === "copy-app") {
							makeApp(name, icon, state.def);
							if (k === "save-app" && !mine) state.reset();
						}
					}}
				/>
			)}
		</div>
	);
}

/** The name dialog's title, starting values, note and button for each use. */
function nameDialog(kind: Exclude<NonNullable<Dialog>["kind"], "shows">, v: ShownView, all: { name: string }[]) {
	const icon = v.icon ?? "";
	const copy = { name: freeViewName(v.name, all), icon };
	switch (kind) {
		case "rename":
			return { title: "Rename the view", init: { name: v.name, icon }, action: "Rename" };
		case "new-mine":
			return { title: "New view for you", init: { name: freeViewName("New view", all), icon: "" }, note: "It's yours: only you see it.", action: "Create" };
		case "new-app":
			return { title: "New view for everyone", init: { name: freeViewName("New view", all), icon: "" }, note: "It's added to the draft: everyone sees it once you publish.", action: "Create" };
		case "save-mine":
		case "copy-mine":
			return { title: kind === "save-mine" ? "Save as my view" : "Duplicate as my view", init: copy, note: "It's yours: only you see it.", action: "Save" };
		default:
			return { title: kind === "save-app" ? "Save to the app as a new view" : "Duplicate in the app", init: copy, note: "It's added to the draft: everyone sees it once you publish.", action: "Save" };
	}
}
