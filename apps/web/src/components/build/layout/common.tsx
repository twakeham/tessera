/**
 * What the Layout tab's designer shares: the record properties a layout can place (beyond fields), the layout pieces
 * in the palette, and small helpers.
 */
import { NOTE_ITEMS, type LayoutComponent, type LayoutPath } from "@tessera/core/formLayout";
import { COMMON_KEYS } from "@tessera/core/types";
import { useEffect, useState } from "react";

/** Properties of every record a layout can place, in palette order (fields come first, separately). */
export const PROPERTIES: Record<string, { label: string; icon: string; kind: string; desc?: string }> = {
	[NOTE_ITEMS.name]: { label: "Name", icon: "text-cursor-input", kind: "The record's name" },
	[COMMON_KEYS.status]: { label: "Status", icon: "circle-dot", kind: "Status", desc: "Placed, it leaves the record's title line." },
	[COMMON_KEYS.tags]: { label: "Tags", icon: "tags", kind: "Tags" },
};

/** About the record, shown but not edited. */
export const ABOUT: Record<string, { label: string; icon: string; kind: string; desc?: string }> = {
	[NOTE_ITEMS.type]: { label: "Type", icon: "shapes", kind: "Type" },
	[NOTE_ITEMS.subtitle]: { label: "Subtitle", icon: "text", kind: "Subtitle", desc: "Placed, it leaves the line under the name." },
	[NOTE_ITEMS.typeSubtitle]: { label: "Type + subtitle", icon: "heading", kind: "Type · subtitle" },
	[NOTE_ITEMS.created]: { label: "Created", icon: "calendar-plus", kind: "Date and time" },
	[NOTE_ITEMS.modified]: { label: "Modified", icon: "calendar-clock", kind: "Date and time" },
};

export const BUILTIN_INFO = { ...PROPERTIES, ...ABOUT };

export const TABS_ICON = "panels-top-left";

export const COMPONENTS: { kind: LayoutComponent; label: string; icon: string; desc: string }[] = [
	{ kind: "frame", label: "Frame", icon: "square", desc: "A captioned box of rows" },
	{ kind: "columns2", label: "2 columns", icon: "columns-2", desc: "Fields or frames side by side" },
	{ kind: "columns3", label: "3 columns", icon: "columns-3", desc: "Fields or frames side by side" },
	{ kind: "columns4", label: "4 columns", icon: "columns-4", desc: "Fields or frames side by side" },
	{ kind: "tabs", label: "Tabs", icon: TABS_ICON, desc: "Tabs, one open at a time (top level only)" },
	{ kind: "heading", label: "Heading", icon: "heading", desc: "A caption between rows" },
	{ kind: "text", label: "Text", icon: "text", desc: "Help text between rows" },
];

export type TabRef = { group: LayoutPath; tab: number };

export const pk = (p: LayoutPath) => p.join(".");
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const isWithin = (path: LayoutPath, ancestor: LayoutPath) => path.length >= ancestor.length && ancestor.every((v, i) => path[i] === v);

/**
 * A text box that keeps what's typed (spaces included) while the layout saves it tidied (trimmed), and follows changes
 * from elsewhere (undo).
 */
export function LocalText({ value, onChange, label, placeholder, multiline }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; multiline?: boolean }) {
	const [text, setText] = useState(value);
	useEffect(() => {
		if (text.trim() !== value.trim()) setText(value);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [value]);
	const props = {
		className: "ts-input",
		"aria-label": label,
		value: text,
		placeholder,
		onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
			setText(e.target.value);
			onChange(e.target.value);
		},
	};
	return multiline ? <textarea {...props} rows={3} /> : <input {...props} />;
}
