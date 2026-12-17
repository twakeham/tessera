import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { Icon } from "../components/Icon";
import { appQuery, recordsQuery } from "../lib/api";

const route = getRouteApi("/authed/a/$app/t/$type");

/** One type's records. */
export function TypePage() {
	const { app: appId, type: typeKey } = route.useParams();
	const app = useQuery(appQuery(appId)).data;
	const records = useQuery(recordsQuery(appId));
	const type = app?.definition.types.find((t) => t.key === typeKey);
	if (!app) return null;
	if (!type) return <p className="ts-muted ts-pad">This app has no “{typeKey}” type.</p>;
	const rows = (records.data ?? []).filter((r) => r.type === type.key).sort((x, y) => x.name.localeCompare(y.name));

	return (
		<div className="ts-type">
			<header className="ts-type-head">
				<Icon name={type.icon} size={20} color={type.color} />
				<h1>{type.plural || type.name}</h1>
				{records.data && <span className="ts-faint">{rows.length}</span>}
			</header>
			{records.isError && <p className="ts-error">{records.error.message}</p>}
			<ul className="ts-record-list">
				{rows.map((r) => (
					<li key={r.id}>
						<span>{r.name}</span>
						{r.status && <span className="ts-faint">{r.status}</span>}
					</li>
				))}
			</ul>
		</div>
	);
}
