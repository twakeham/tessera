import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { designChanges, designIssues, publishEffects } from "@tessera/core/appDesign";
import { useEffect, useRef, useState } from "react";
import { recordsQuery } from "../../lib/api";
import { setEditing, useDraft, type Draft } from "../../lib/draft";
import { Icon } from "../Icon";
import { Menu } from "../Menu";
import { useToast } from "../Toasts";

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** Across the top in Edit app: how the draft stands, undo and redo, its problems, Discard, Publish and Done. */
export function DraftBar({ appId }: { appId: string }) {
	const draft = useDraft(appId);
	const publish = useRef<HTMLDialogElement>(null);
	const discard = useRef<HTMLDialogElement>(null);
	const navigate = useNavigate();
	const { pathname } = useLocation();
	// Builder pages turn Edit app on, so leaving it starts by leaving them.
	const done = async () => {
		if (/\/edit(\/|$)/.test(pathname)) await navigate({ to: "/a/$app", params: { app: appId } });
		setEditing(appId, false);
	};

	// Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) undo and redo the draft, except while typing in a box (the box's own undo).
	useEffect(() => {
		if (!draft) return;
		const onKey = (e: KeyboardEvent) => {
			if (!(e.ctrlKey || e.metaKey) || typing(e.target)) return;
			const k = e.key.toLowerCase();
			if (k === "z" && !e.shiftKey) draft.undo();
			else if ((k === "z" && e.shiftKey) || k === "y") draft.redo();
			else return;
			e.preventDefault();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [draft]);

	if (!draft) return <div className="ts-draftbar">Opening the draft…</div>;
	const changes = designChanges(draft.base, draft.design);
	const issues = designIssues(draft.design);
	const state = draft.saving ? "Saving…" : draft.pending ? "Not saved yet" : "Saved";

	return (
		<div className="ts-draftbar" role="region" aria-label="Draft">
			<Icon name="pencil-ruler" size={16} />
			<span className="ts-draftbar-title">
				Editing draft · {changes.length === 0 ? "no changes" : changes.length === 1 ? "1 change" : `${changes.length} changes`}
			</span>
			<span className="ts-draftbar-state" aria-live="polite">
				{state}
			</span>
			<button type="button" className="ts-icon-btn" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!draft.past.length} onClick={draft.undo}>
				<Icon name="undo-2" />
			</button>
			<button type="button" className="ts-icon-btn" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!draft.future.length} onClick={draft.redo}>
				<Icon name="redo-2" />
			</button>
			{issues.length > 0 && (
				<Menu label={issues.length === 1 ? "1 problem" : `${issues.length} problems`} className="ts-btn is-small is-warning" button={<>{issues.length === 1 ? "1 problem" : `${issues.length} problems`}</>}>
					{() => (
						<ul className="ts-issue-list">
							{issues.map((i, n) => (
								<li key={n}>{i.message}</li>
							))}
						</ul>
					)}
				</Menu>
			)}
			<div className="ts-draftbar-end">
				<button type="button" className="ts-btn is-small" disabled={!changes.length && !draft.past.length} onClick={() => discard.current?.showModal()}>
					Discard
				</button>
				<button type="button" className="ts-btn is-small is-primary" disabled={!changes.length} onClick={() => publish.current?.showModal()}>
					Publish
				</button>
				<button type="button" className="ts-btn is-small" title="Leave Edit app (the draft is kept)" onClick={() => void done()}>
					Done
				</button>
			</div>
			<PublishDialog ref={publish} appId={appId} draft={draft} />
			<DiscardDialog ref={discard} draft={draft} changes={changes.length} />
		</div>
	);
}

/** What publishing will do (the changes, their effect on records, and any problems), and Publish. */
function PublishDialog({ ref, appId, draft }: { ref: React.RefObject<HTMLDialogElement | null>; appId: string; draft: Draft }) {
	const records = useQuery(recordsQuery(appId)).data ?? [];
	const toast = useToast();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [open, setOpen] = useState(false);
	useEffect(() => {
		const d = ref.current;
		const sync = () => setOpen(!!d?.open);
		const obs = new MutationObserver(sync);
		if (d) obs.observe(d, { attributes: true, attributeFilter: ["open"] });
		return () => obs.disconnect();
	}, [ref]);
	const changes = open ? designChanges(draft.base, draft.design) : [];
	const issues = open ? designIssues(draft.design) : [];
	const effects = open ? publishEffects(draft.base.definition, draft.design.definition, records) : [];
	const go = async () => {
		setBusy(true);
		setError(null);
		try {
			const app = await draft.publish();
			ref.current?.close();
			toast.show({ message: `Published version ${app.version}.` });
		} catch (e) {
			setError((e as Error).message);
		} finally {
			setBusy(false);
		}
	};
	return (
		<dialog ref={ref} className="ts-dialog" aria-labelledby="ts-publish-title">
			<header className="ts-dialog-head">
				<h2 id="ts-publish-title">Publish the draft</h2>
				<button type="button" className="ts-icon-btn" aria-label="Close" onClick={() => ref.current?.close()}>
					<Icon name="x" />
				</button>
			</header>
			<p className="ts-muted">Everyone using the app gets these changes. Records aren't rewritten: anything that no longer fits shows as a problem to fix.</p>
			<h3 className="ts-dialog-sub">Changes</h3>
			<ul className="ts-change-list">
				{changes.map((c, i) => (
					<li key={i}>{c}</li>
				))}
			</ul>
			{effects.length > 0 && (
				<>
					<h3 className="ts-dialog-sub">Effect on records</h3>
					<ul className="ts-effect-list">
						{effects.map((e, i) => (
							<li key={i} className={`is-${e.severity}`}>
								<Icon name={e.severity === "danger" ? "trash-2" : e.severity === "warning" ? "triangle-alert" : "eye-off"} size={14} />
								{e.message}
							</li>
						))}
					</ul>
				</>
			)}
			{issues.length > 0 && (
				<>
					<h3 className="ts-dialog-sub">Fix these first</h3>
					<ul className="ts-effect-list">
						{issues.map((i, n) => (
							<li key={n} className="is-danger">
								<Icon name="circle-alert" size={14} />
								{i.message}
							</li>
						))}
					</ul>
				</>
			)}
			{error && (
				<p className="ts-error" role="alert">
					{error}
				</p>
			)}
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={() => ref.current?.close()}>
					Cancel
				</button>
				<button type="button" className="ts-btn is-primary" disabled={busy || issues.length > 0 || changes.length === 0} onClick={() => void go()}>
					{busy ? "Publishing…" : "Publish"}
				</button>
			</footer>
		</dialog>
	);
}

/** Make sure, then throw the draft away. */
function DiscardDialog({ ref, draft, changes }: { ref: React.RefObject<HTMLDialogElement | null>; draft: Draft; changes: number }) {
	const toast = useToast();
	const go = async () => {
		try {
			await draft.discard();
			ref.current?.close();
			toast.show({ message: "Discarded the draft." });
		} catch (e) {
			toast.show({ message: (e as Error).message, tone: "error" });
		}
	};
	return (
		<dialog ref={ref} className="ts-dialog is-small" aria-labelledby="ts-discard-title">
			<h2 id="ts-discard-title">Discard the draft?</h2>
			<p className="ts-muted">
				This throws away {changes === 1 ? "its change" : `all ${changes} of its changes`} for every builder, and goes back to what's published. Records aren't affected.
			</p>
			<footer className="ts-dialog-foot">
				<button type="button" className="ts-btn" onClick={() => ref.current?.close()}>
					Keep editing
				</button>
				<button type="button" className="ts-btn is-danger" onClick={() => void go()}>
					Discard
				</button>
			</footer>
		</dialog>
	);
}
