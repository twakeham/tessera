import { queryOptions } from "@tanstack/react-query";
import type { AppDefinition, AppDesign } from "@tessera/core/appDesign";
import type { EntityTypeDef, GroupDef } from "@tessera/core/types";

export type { AppDefinition, AppDesign } from "@tessera/core/appDesign";

/** A request the server turned down, with its message. */
export class ApiError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}

/** Calls the API: JSON in (`json`) and out, and the server's message as an ApiError when it fails. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
	const { json, headers, ...rest } = init;
	const res = await fetch(path, {
		...rest,
		headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...headers },
		body: json !== undefined ? JSON.stringify(json) : rest.body,
	});
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { error?: string } | null;
		throw new ApiError(res.status, body?.error ?? `The server said ${res.status}.`);
	}
	return (res.status === 204 ? undefined : await res.json()) as T;
}

export interface Me {
	user: { id: string; name: string; email: string };
	workspaces: { id: string; name: string; slug: string; role: string }[];
}

export interface AppSummary {
	id: string;
	name: string;
	/** its web address in the workspace */
	slug: string;
	icon: string;
	color: string | null;
	pack: string | null;
	records: number;
}

export interface Pack {
	id: string;
	name: string;
	description: string;
	icon: string;
	types: string[];
	examples: boolean;
}

export interface AppDetail {
	id: string;
	workspaceId: string;
	/** the workspace's web address, and the app's in it */
	workspaceSlug: string;
	slug: string;
	/** its types' and views' slugs from before they were renamed: slug → type key or view id */
	aliases: { types: Record<string, string>; views: Record<string, string> };
	name: string;
	icon: string;
	color: string | null;
	definition: AppDefinition;
	/** the published version's number */
	version: number;
	/** whether this person can change the app's design (Edit app) */
	canBuild: boolean;
	/** builders only: the shared draft, if there is one, and the draft's revision (for saving) */
	draft?: { design: AppDesign; revision: number; updatedAt: string | null; updatedBy: string | null } | null;
	draftRevision?: number;
}

export interface RecordOut {
	id: string;
	/** fixed when it's made: the end of its web address */
	code: string;
	type: string;
	name: string;
	status: string | null;
	tags: string[];
	order: number | null;
	fields: Record<string, unknown>;
	createdAt: string;
	updatedAt: string;
}

export const meQuery = queryOptions({ queryKey: ["me"], queryFn: () => api<Me>("/api/me") });
export const packsQuery = queryOptions({ queryKey: ["packs"], queryFn: () => api<Pack[]>("/api/packs"), staleTime: Infinity });
export const appsQuery = (ws: string) => queryOptions({ queryKey: ["apps", ws], queryFn: () => api<AppSummary[]>(`/api/workspaces/${ws}/apps`) });
export const appQuery = (app: string) => queryOptions({ queryKey: ["app", app], queryFn: () => api<AppDetail>(`/api/apps/${app}`) });
export const recordsQuery = (app: string) => queryOptions({ queryKey: ["records", app], queryFn: () => api<RecordOut[]>(`/api/apps/${app}/records`) });

/** An app's types in sidebar order: by group (in the app's group order), then any whose group is missing. Empty groups are left out unless `empty`. */
export function typesByGroup(def: AppDefinition, empty = false): { group: GroupDef | null; types: EntityTypeDef[] }[] {
	const out = def.groups.map((group) => ({ group: group as GroupDef | null, types: def.types.filter((t) => t.group === group.key) }));
	const orphans = def.types.filter((t) => !def.groups.some((g) => g.key === t.group));
	if (orphans.length) out.push({ group: null, types: orphans });
	return empty ? out : out.filter((g) => g.types.length > 0);
}
