import { Link, useParams } from "@tanstack/react-router";
import { urlHref } from "@tessera/core/card";
import { choiceText, choiceTitle } from "@tessera/core/choiceValues";
import { choiceColor, statusPaint } from "@tessera/core/colors";
import { isCalculated, type FieldDef } from "@tessera/core/types";
import type { Cell, LinkValue, ResolvedColumn, ViewContext, ViewRow } from "@tessera/core/views";
import { Icon } from "../Icon";

/** The value a cell edits on its row (null when it can't be edited there): name, status, tags or a stored field. */
export function editTarget(col: ResolvedColumn, row: ViewRow): { key: string; field?: FieldDef } | null {
	if (col.invalid) return null;
	const d = col.def;
	if (d.kind === "builtin") return d.key === "name" || d.key === "status" || d.key === "tags" ? { key: d.key } : null;
	if (d.kind !== "field" || !col.editable) return null;
	const field = row.type.fields.find((f) => f.key === d.key);
	return field && !isCalculated(field) ? { key: d.key, field } : null;
}

/** A pill in one of the palette's colours (or plain). */
export function Pill({ text, color, title }: { text: string; color?: string | null; title?: string }) {
	return (
		<span className={`ts-pill${color ? ` ts-c-${color}` : ""}`} title={title}>
			{text}
		</span>
	);
}

/**
 * A link to another record: its type's icon and its name (and the link's label). With `open`, it's a link to the
 * record's page; in values that edit when clicked (table cells, form slots) it's not.
 */
export function RecordChip({ link, ctx, open }: { link: LinkValue; ctx: ViewContext; open?: boolean }) {
	const target = link.path ? ctx.row(link.path) : undefined;
	const { app } = useParams({ strict: false });
	const body = (
		<>
			{target && <Icon name={target.type.icon} size={13} color={target.type.color} />}
			<span className="ts-chip-name">{link.name}</span>
			{link.label && <span className="ts-chip-label">{link.label}</span>}
		</>
	);
	if (!target) return <span className="ts-chip is-missing" title="This record no longer exists.">{body}</span>;
	if (!open || !app) return <span className="ts-chip">{body}</span>;
	return (
		<Link to="/a/$app/r/$id" params={{ app, id: target.path }} className="ts-chip is-link">
			{body}
		</Link>
	);
}

/** A cell's value as the table shows it. A checkbox can be ticked in place (`onToggle`). */
export function CellView({ col, cell, row, ctx, onToggle }: { col: ResolvedColumn; cell: Cell | undefined; row: ViewRow; ctx: ViewContext; onToggle?: (on: boolean) => void }) {
	if (col.invalid) return <span className="ts-faint" title={col.invalid}>—</span>;
	if (!cell) return null;
	if (cell.error)
		return (
			<span className="ts-faint" title={cell.error}>
				–
			</span>
		);
	const v = cell.value;
	const d = col.def;
	const field = d.kind === "field" ? row.type.fields.find((f) => f.key === d.key) : undefined;

	if (col.kind === "links") {
		const links = (Array.isArray(v) ? v : []) as LinkValue[];
		return (
			<span className="ts-chips">
				{links.map((l, i) => (
					<RecordChip key={`${l.path ?? l.linktext}:${i}`} link={l} ctx={ctx} />
				))}
			</span>
		);
	}
	if (col.kind === "bool") {
		if (field?.format === "yesno" || field?.format === "check") return <span>{cell.text}</span>;
		return <input type="checkbox" className="ts-check" checked={v === true} disabled={!onToggle} aria-label={col.label} onChange={(e) => onToggle?.(e.target.checked)} onClick={(e) => e.stopPropagation()} />;
	}
	if (d.kind === "builtin" && d.key === "status") return cell.text ? <Pill text={cell.text} color={statusPaint(cell.text, [row.type], ctx.groups)} /> : null;
	if (col.kind === "multi") {
		const tags = d.kind === "builtin" && d.key === "tags";
		const choices = field?.kind === "multiselect";
		return (
			<span className="ts-pills">
				{((v as string[]) ?? []).map((s, i) => (
					<Pill key={`${s}:${i}`} text={tags ? `#${s}` : choices ? choiceText(field, s) : s} color={choices ? choiceColor(field, s) : null} title={choices ? choiceTitle(field, s) : undefined} />
				))}
			</span>
		);
	}
	if (col.kind === "choice" && field?.kind === "select" && cell.text) return <Pill text={choiceText(field, cell.text)} color={choiceColor(field, cell.text)} title={choiceTitle(field, cell.text)} />;
	if (d.kind === "rollup" && d.rollup.agg === "percent-done" && typeof v === "number")
		return (
			<span className="ts-progress" aria-label={`${v}% done`}>
				<span className="ts-progress-bar">
					<span style={{ width: `${v}%` }} />
				</span>
				{v}%
			</span>
		);
	if (field?.kind === "url" && cell.text) {
		const address = typeof v === "string" ? v : cell.text;
		const href = urlHref(address);
		if (href)
			return (
				<a href={href} target="_blank" rel="noopener noreferrer" title={address !== cell.text ? address : undefined} onClick={(e) => e.stopPropagation()}>
					{cell.text}
				</a>
			);
	}
	if (col.kind === "number") return <span className="ts-num">{cell.text}</span>;
	if (col.kind === "date" && typeof v === "number") return <span title={ctx.dates.format(v, "long")}>{cell.text}</span>;
	return <span>{cell.text}</span>;
}
