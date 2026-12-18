import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { appQuery } from "../../lib/api";
import { setEditing, useDraft, useEditing } from "../../lib/draft";

/**
 * For a builder's page: turns Edit app on (opening one by its address starts editing) and gives the draft, or why
 * there isn't one.
 */
export function useBuildPage(appId: string) {
	const app = useQuery(appQuery(appId)).data;
	const on = useEditing(appId);
	const draft = useDraft(appId);
	useEffect(() => {
		if (app?.canBuild && !on) setEditing(appId, true);
	}, [app?.canBuild, on, appId]);
	return { app, draft, denied: !!app && !app.canBuild };
}

/**
 * Navigate once typing pauses: a new item's key follows its name, and moving the address on every letter is wasted
 * work (the pages stay on the item while the address catches up). Cancelled if the page goes first.
 */
export function useNavigateSoon() {
	const timer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	return (go: () => void) => {
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(go, 400);
	};
}

/** A builder page's frame: its title, and the message for people who can't build. */
export function BuildPage({ title, icon, denied, children }: { title: string; icon?: React.ReactNode; denied: boolean; children?: React.ReactNode }) {
	if (denied) return <p className="ts-muted ts-pad">Only the workspace's owners and admins can change this app.</p>;
	return (
		<div className="ts-build">
			<header className="ts-build-head">
				{icon}
				<h1>{title}</h1>
			</header>
			{children}
		</div>
	);
}
