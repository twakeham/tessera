import { Link } from "@tanstack/react-router";
import type { EntityTypeDef } from "@tessera/core/types";
import type { ReactNode } from "react";
import { Icon } from "../../components/Icon";

/** The tabs of a type's settings, each at its own address. */
const TABS = [{ label: "General", to: "/a/$app/edit/t/$type" }] as const;

/** A type's settings page: its name, the tabs, and the tab's contents. */
export function TypeBuildPage({ appId, type, children }: { appId: string; type: EntityTypeDef; children: ReactNode }) {
	return (
		<div className="ts-build">
			<header className="ts-build-head">
				<Icon name={type.icon} size={20} color={type.color} />
				<h1>{type.name || "Type"}</h1>
				<Link to="/a/$app/t/$type" params={{ app: appId, type: type.key }} className="ts-build-head-link">
					Open {type.plural || type.name}
				</Link>
			</header>
			<nav className="ts-tab-bar ts-build-tabs" aria-label="Type settings">
				{TABS.map((t) => (
					<Link key={t.to} to={t.to} params={{ app: appId, type: type.key }} className="ts-tab" activeOptions={{ exact: true }} activeProps={{ className: "is-active", "aria-current": "page" }}>
						{t.label}
					</Link>
				))}
			</nav>
			{children}
		</div>
	);
}
