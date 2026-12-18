import { Link } from "@tanstack/react-router";
import type { EntityTypeDef } from "@tessera/core/types";
import type { ReactNode } from "react";
import { Icon } from "../../components/Icon";

/** The tabs of a type's settings, each at its own address. */
const TABS = [
	{ label: "General", to: "/a/$app/edit/t/$type" },
	{ label: "Fields", to: "/a/$app/edit/t/$type/fields" },
	{ label: "Relationships", to: "/a/$app/edit/t/$type/relationships" },
	{ label: "Display", to: "/a/$app/edit/t/$type/display" },
	{ label: "Layout", to: "/a/$app/edit/t/$type/layout" },
] as const;

/** A type's settings page: its name, the tabs, and the tab's contents (`wide`: tabs that need the room; `full`: all of the window's width). */
export function TypeBuildPage({ appId, type, wide, full, children }: { appId: string; type: EntityTypeDef; wide?: boolean; full?: boolean; children: ReactNode }) {
	return (
		<div className={`ts-build${full ? " is-full" : wide ? " is-wide" : ""}`}>
			<header className="ts-build-head">
				<Icon name={type.icon} size={20} color={type.color} />
				<h1>{type.name || "Type"}</h1>
				<Link to="/a/$app/t/$type" params={{ app: appId, type: type.key }} className="ts-build-head-link">
					Open {type.plural || type.name}
				</Link>
			</header>
			<nav className="ts-tab-bar ts-build-tabs" aria-label="Type settings">
				{TABS.map((t) => (
					<Link key={t.to} to={t.to} params={{ app: appId, type: type.key }} search={{}} className="ts-tab" activeOptions={{ exact: true, includeSearch: false }} activeProps={{ className: "is-active", "aria-current": "page" }}>
						{t.label}
					</Link>
				))}
			</nav>
			{children}
		</div>
	);
}
