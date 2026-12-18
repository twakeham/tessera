import type { LucideIcon } from "lucide-react";
import { createElement, memo, useSyncExternalStore } from "react";

/*
 * Every Lucide icon, loaded once as one chunk the first time an icon is shown: types can use any icon, and a chunk
 * per icon would mean thousands of files.
 */
let icons: Record<string, unknown> | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	// The module's exports, not its `icons` map: they include older names (aliases) that packs use, like "trash-2".
	loading ??= import("lucide-react").then((m) => {
		icons = m as unknown as Record<string, unknown>;
		for (const l of listeners) l();
	});
	return () => listeners.delete(listener);
};

/** "folder-kanban" → "FolderKanban", as lucide-react names its icons. */
const pascal = (id: string) =>
	id
		.split("-")
		.map((p) => (p ? p[0].toUpperCase() + p.slice(1) : ""))
		.join("");

/** The icon component for an id: an export that's a component (not one of the library's helpers such as Icon). */
function iconFor(all: Record<string, unknown>, id: string): LucideIcon {
	const name = pascal(id.replace(/^lucide-/, ""));
	const c = name !== "Icon" ? all[name] : undefined;
	return (c && typeof c === "object" && "$$typeof" in c ? c : all.Box) as LucideIcon;
}

/**
 * A Lucide icon by id (as packs and types store them), falling back to a box for ids Lucide doesn't have. Memoised:
 * pages show dozens, and an icon only needs redrawing when its name, size or colour changes.
 */
export const Icon = memo(function Icon({ name, size = 16, color, className }: { name: string; size?: number; color?: string; className?: string }) {
	const all = useSyncExternalStore(subscribe, () => icons);
	const svg = all ? iconFor(all, name) : null;
	return (
		<span className={`ts-icon${className ? ` ${className}` : ""}`} style={{ width: size, height: size, color }} aria-hidden>
			{svg && createElement(svg, { size })}
		</span>
	);
});

/** "FolderKanban" → "folder-kanban", "Building2" → "building-2": ids that `pascal` turns back into the name. */
const kebab = (name: string) =>
	name
		.replace(/([a-z])([A-Z0-9])/g, "$1-$2")
		.replace(/([0-9])([A-Z])/g, "$1-$2")
		.replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
		.toLowerCase();

let names: string[] | null = null;

/** Every icon's id, for choosing one (empty until the icons have loaded). */
export function useIconNames(): string[] {
	const all = useSyncExternalStore(subscribe, () => icons);
	if (all && !names)
		names = Object.keys((all as { icons: Record<string, unknown> }).icons)
			.filter((n) => pascal(kebab(n)) === n)
			.map(kebab);
	return names ?? [];
}
