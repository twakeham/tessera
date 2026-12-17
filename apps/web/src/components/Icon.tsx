import type { LucideIcon } from "lucide-react";
import { createElement, useSyncExternalStore } from "react";

/*
 * Every Lucide icon, loaded once as one chunk the first time an icon is shown: types can use any icon, and a chunk
 * per icon would mean thousands of files.
 */
let icons: Record<string, LucideIcon> | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	loading ??= import("lucide-react").then((m) => {
		icons = m.icons as Record<string, LucideIcon>;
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

/** A Lucide icon by id (as packs and types store them), falling back to a box for ids Lucide doesn't have. */
export function Icon({ name, size = 16, color, className }: { name: string; size?: number; color?: string; className?: string }) {
	const all = useSyncExternalStore(subscribe, () => icons);
	const svg = all ? (all[pascal(name.replace(/^lucide-/, ""))] ?? all.Box) : null;
	return (
		<span className={`ts-icon${className ? ` ${className}` : ""}`} style={{ width: size, height: size, color }} aria-hidden>
			{svg && createElement(svg, { size })}
		</span>
	);
}
