/**
 * A person's saved layout components (the Layout tab's "Saved" palette section): theirs alone, for any type of any
 * app. Changes show at once and are put back if the server turns them down.
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LayoutClip, SavedComponent } from "@tessera/core/layoutClipboard";
import { useToast } from "../components/Toasts";
import { api } from "./api";

export const componentsQuery = queryOptions({ queryKey: ["components"], queryFn: () => api<SavedComponent[]>("/api/me/components") });

export function useComponents() {
	const qc = useQueryClient();
	const toast = useToast();
	const list = useQuery(componentsQuery).data ?? [];
	const key = componentsQuery.queryKey;
	const fail = (e: Error, _v: unknown, ctx: { before?: SavedComponent[] } | undefined) => {
		if (ctx?.before) qc.setQueryData(key, ctx.before);
		toast.show({ message: e.message, tone: "error" });
	};
	const swap = async (fn: (l: SavedComponent[]) => SavedComponent[]) => {
		await qc.cancelQueries({ queryKey: key });
		const before = qc.getQueryData(key);
		qc.setQueryData(key, (l) => fn(l ?? []));
		return { before };
	};

	const save = useMutation({
		mutationFn: (c: { name: string; icon: string; clip: LayoutClip }) => api<SavedComponent>("/api/me/components", { method: "POST", json: c }),
		onSuccess: (c) => qc.setQueryData(key, (l) => [...(l ?? []), c]),
		onError: (e) => toast.show({ message: e.message, tone: "error" }),
	});
	const change = useMutation({
		mutationFn: ({ id, ...patch }: { id: string; name?: string; icon?: string; clip?: LayoutClip }) => api<SavedComponent>(`/api/me/components/${id}`, { method: "PATCH", json: patch }),
		onMutate: ({ id, ...patch }) => swap((l) => l.map((c) => (c.id === id ? { ...c, ...patch } : c))),
		onError: fail,
	});
	const remove = useMutation({
		mutationFn: (c: SavedComponent) => api<void>(`/api/me/components/${c.id}`, { method: "DELETE" }),
		onMutate: (c) => swap((l) => l.filter((x) => x.id !== c.id)),
		// Undo saves it again (as a new one).
		onSuccess: (_v, c) => toast.show({ message: `Deleted “${c.name}”.`, action: { label: "Undo", run: () => save.mutate({ name: c.name, icon: c.icon, clip: c.clip }) } }),
		onError: fail,
	});

	return {
		list,
		save: (c: { name: string; icon: string; clip: LayoutClip }) => save.mutateAsync(c),
		change: (id: string, patch: { name?: string; icon?: string; clip?: LayoutClip }) => change.mutate({ id, ...patch }),
		remove: (c: SavedComponent) => remove.mutate(c),
	};
}
