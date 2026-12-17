import type { AppConfig } from "./apps";
import { tidyDetails } from "./apps";
import { DEFAULT_DATE_FORMAT } from "./fieldFormats";
import { readComponents } from "./layoutClipboard";
import type { AppDetails } from "./packs";
import { cloneGroup, cloneType, DEFAULT_STATUSES, type GroupDef } from "./types";
import { readWorkflows } from "./workflows";

/** A workspace's display preferences: how numbers and dates are shown and counted, for everyone in it. */
export interface WorkspacePrefs {
	/** Currency code the "Currency" number format starts with (ISO 4217, e.g. AUD). */
	defaultCurrency: string;
	/** How dates without a format of their own are shown: a moment.js pattern or "relative". */
	dateFormat: string;
	/** The month (1–12) the financial year starts in: Gantt quarters and years follow it. */
	fyStart: number;
	/** The first day of the week (0 Sunday … 6 Saturday): calendars, the Gantt's weeks and the date picker. */
	weekStart: number;
}

export function defaultPrefs(): WorkspacePrefs {
	return { defaultCurrency: "AUD", dateFormat: DEFAULT_DATE_FORMAT, fyStart: 1, weekStart: 1 };
}

/** Saved preferences, with anything missing or invalid replaced by the default. */
export function readPrefs(saved: unknown): WorkspacePrefs {
	const s = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
	const d = defaultPrefs();
	const int = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : fallback);
	return {
		defaultCurrency: typeof s.defaultCurrency === "string" && /^[A-Za-z]{3}$/.test(s.defaultCurrency) ? s.defaultCurrency.toUpperCase() : d.defaultCurrency,
		dateFormat: typeof s.dateFormat === "string" && s.dateFormat.trim() ? s.dateFormat : d.dateFormat,
		fyStart: int(s.fyStart, 1, 12, d.fyStart),
		weekStart: int(s.weekStart, 0, 6, d.weekStart),
	};
}

/** The group a configuration falls back to when it has none (every type needs one). */
export const FIRST_GROUP = (): GroupDef => ({ key: "entities", name: "Entities", icon: "shapes", statuses: [...DEFAULT_STATUSES] });

/** An app's configuration as read back: its groups, types, workflows, saved components and details. */
export interface ReadConfig extends AppConfig {
	appDetails?: AppDetails;
}

/**
 * Read a saved app configuration (or the Obsidian plugin's settings, when importing): copies of its groups, types,
 * workflows and saved components, cleaned up. There is always at least one group, and every group has statuses.
 */
export function readConfig(saved: Partial<ReadConfig> | null | undefined): ReadConfig {
	const s = saved ?? {};
	const groups = Array.isArray(s.groups) ? s.groups.map(cloneGroup) : [];
	if (groups.length === 0) groups.push(FIRST_GROUP());
	for (const g of groups) if (!Array.isArray(g.statuses) || g.statuses.length === 0) g.statuses = [...DEFAULT_STATUSES];
	const types = Array.isArray(s.types) ? s.types.map(cloneType) : [];
	const out: ReadConfig = { groups, types, workflows: readWorkflows(s.workflows, types), layoutComponents: readComponents(s.layoutComponents) };
	const app = s.appDetails as Record<string, unknown> | undefined;
	const text = (v: unknown) => (typeof v === "string" ? v : undefined);
	if (app && typeof app === "object" && typeof app.name === "string" && app.name.trim()) out.appDetails = tidyDetails({ name: app.name, version: text(app.version), author: text(app.author), description: text(app.description) });
	return out;
}
