import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Icon } from "../components/Icon";
import { CreateDialog } from "../components/record/CreateDialog";
import { RecordTable } from "../components/table/RecordTable";
import { useAppData, useRecordActions } from "../lib/records";

const route = getRouteApi("/authed/a/$app/t/$type");

/** One type's records: a search box, New, and the table. */
export function TypePage() {
	const { app: appId, type: typeKey } = route.useParams();
	return <TypeRecords key={`${appId}/${typeKey}`} appId={appId} typeKey={typeKey} />;
}

function TypeRecords({ appId, typeKey }: { appId: string; typeKey: string }) {
	const { data, error } = useAppData(appId);
	const [search, setSearch] = useState("");
	const [creating, setCreating] = useState(false);
	const actions = useRecordActions(appId);
	const navigate = useNavigate();
	if (error) return <p className="ts-error ts-pad">{error.message}</p>;
	if (!data) return null;
	const type = data.app.definition.types.find((t) => t.key === typeKey);
	if (!type) return <p className="ts-muted ts-pad">This app has no “{typeKey}” type.</p>;
	const count = data.rows.filter((r) => r.type.key === type.key).length;

	return (
		<div className="ts-type">
			<header className="ts-type-head">
				<Icon name={type.icon} size={20} color={type.color} />
				<h1>{type.plural || type.name}</h1>
				<span className="ts-faint">{count}</span>
				<div className="ts-type-tools">
					<label className="ts-search">
						<Icon name="search" size={14} className="ts-faint" />
						<input type="search" placeholder="Search" aria-label={`Search ${(type.plural || type.name).toLowerCase()}`} value={search} onChange={(e) => setSearch(e.target.value)} />
					</label>
					<button type="button" className="ts-btn is-primary" onClick={() => setCreating(true)}>
						<Icon name="plus" size={14} />
						New {type.name.toLowerCase()}
					</button>
				</div>
			</header>
			<RecordTable type={type} data={data} search={search} />
			{creating && (
				<CreateDialog
					type={type}
					data={data}
					onClose={() => setCreating(false)}
					onCreate={async (name, values, open) => {
						const rec = await actions.create(type.key, name, values);
						if (open) void navigate({ to: "/a/$app/r/$id", params: { app: appId, id: rec.id } });
					}}
				/>
			)}
		</div>
	);
}
