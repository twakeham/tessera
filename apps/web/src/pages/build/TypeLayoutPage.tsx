import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useRef } from "react";
import { LayoutDesigner } from "../../components/build/layout/LayoutDesigner";
import { useAppData } from "../../lib/records";
import { BuildPage, useBuildPage } from "./common";
import { TypeBuildPage } from "./TypeBuildPage";

const route = getRouteApi("/authed/a/$app/edit/t/$type/layout");

/** A type's Layout tab: how its record page is laid out. */
export function TypeLayoutPage() {
	const { app: appId, type: urlKey } = route.useParams();
	const { draft, denied } = useBuildPage(appId);
	const { data } = useAppData(appId);
	const navigate = useNavigate();
	const last = useRef(-1);
	if (denied) return <BuildPage title="Type" denied />;
	if (!draft) return null;
	const def = draft.design.definition;
	const found = def.types.findIndex((t) => t.key === urlKey);
	const index = found >= 0 ? found : last.current < def.types.length ? last.current : -1;
	last.current = index;
	const t = def.types[index];
	if (!t)
		return (
			<p className="ts-muted ts-pad">
				This type isn't in the draft. <Link to="/a/$app/edit" params={{ app: appId }}>App settings</Link>
			</p>
		);
	return (
		<TypeBuildPage appId={appId} type={t} wide>
			<LayoutDesigner key={t.key} type={t} typeIndex={index} draft={draft} data={data} onEditField={(key) => void navigate({ to: "/a/$app/edit/t/$type/fields", params: { app: appId, type: t.key }, search: { field: key } })} />
		</TypeBuildPage>
	);
}
