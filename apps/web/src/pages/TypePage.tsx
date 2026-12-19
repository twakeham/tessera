import { getRouteApi } from "@tanstack/react-router";
import { ViewScreen } from "../components/views/ViewScreen";

const typeRoute = getRouteApi("/authed/a/$app/t/$type");
const viewRoute = getRouteApi("/authed/a/$app/v/$view");

/** A type's records: its default view, with its other views as tabs. */
export function TypePage() {
	const { app, type } = typeRoute.useParams();
	return <ViewScreen key={`${app}/t/${type}`} appId={app} typeKey={type} />;
}

/** One view, by id. */
export function ViewPage() {
	const { app, view } = viewRoute.useParams();
	return <ViewScreen key={`${app}/v/${view}`} appId={app} viewId={view} />;
}
