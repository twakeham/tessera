import { useEffect, useState } from "react";

type Health = { state: "checking" } | { state: "up"; database: string } | { state: "down"; error: string };

/** A placeholder home page: says whether the server and its database are reachable. */
export function App() {
	const [health, setHealth] = useState<Health>({ state: "checking" });
	useEffect(() => {
		fetch("/api/health")
			.then(async (r) => {
				if (!r.ok) throw new Error(`HTTP ${r.status}`);
				const body = (await r.json()) as { database: string };
				setHealth({ state: "up", database: body.database });
			})
			.catch((e: Error) => setHealth({ state: "down", error: e.message }));
	}, []);

	return (
		<main className="ts-home">
			<h1>Tessera</h1>
			<p>Build your own apps from records, views, forms, dashboards and workflows.</p>
			<p className={`ts-health is-${health.state}`}>
				{health.state === "checking" && "Checking the server…"}
				{health.state === "up" && `Server is up. ${health.database.split(" on ")[0]}.`}
				{health.state === "down" && `Can't reach the server (${health.error}). Is it running?`}
			</p>
		</main>
	);
}
