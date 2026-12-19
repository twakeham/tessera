import { getRouteApi } from "@tanstack/react-router";
import { RecordDetails } from "../components/record/RecordDetails";
import { useAppData } from "../lib/records";

const route = getRouteApi("/authed/a/$app/r/$id");

/** A record on its own page: its name and status, its type's form, and what it links to and from. */
export function RecordPage() {
	const { app: appId, id } = route.useParams();
	const { data, error } = useAppData(appId);
	if (error) return <p className="ts-error ts-pad">{error.message}</p>;
	if (!data) return null;
	const row = data.byId.get(id);
	if (!row)
		return (
			<div className="ts-pad">
				<h1>Not found</h1>
				<p className="ts-muted">This record doesn't exist. It may have been deleted.</p>
			</div>
		);
	return <RecordDetails key={id} id={id} data={data} />;
}
