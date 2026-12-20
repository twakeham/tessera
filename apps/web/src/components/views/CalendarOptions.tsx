/** The View panel for a calendar: each type's dates, what colours entries, and what cards show. */
import { calendarFieldIds, calendarOf, cardModeOf, dateFields, datesFor, layoutOf, weekStartOf, withCardMode } from "@tessera/core/calendarView";
import type { FilterColumn } from "@tessera/core/viewFilters";
import { sourceTypes, WEEK_START_DEFAULT, type CalendarDef, type CardMode, type ViewDef } from "@tessera/core/views";
import type { AppData } from "../../lib/records";
import { Icon } from "../Icon";
import { OptionGroup } from "./ViewOptions";

const LAYOUT_NAMES = { month: "Month", week: "Week", agenda: "Agenda" } as const;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MODES: { value: CardMode; label: string }[] = [
	{ value: "minimal", label: "Name only" },
	{ value: "extended", label: "With fields" },
];

export function CalendarOptions({ def, shown, columns, data, onDef }: { def: ViewDef; /** the view with the calendar's defaults */ shown: ViewDef; columns: FilterColumn[]; data: AppData; onDef: (d: ViewDef) => void }) {
	const cal = calendarOf(def);
	const layout = layoutOf(shown);
	const set = (fn: (c: CalendarDef) => CalendarDef) => onDef({ ...def, calendar: fn(cal) });
	const setFlag = (key: "cardSubtitle" | "cardLabels", on: boolean) =>
		set((c) => {
			const next = { ...c };
			if (on) next[key] = true;
			else delete next[key];
			return next;
		});
	const sources = sourceTypes(shown, data.ctx.types);
	const fields = calendarFieldIds(shown);
	const mode = cardModeOf(shown, layout);
	// Choice fields (status is the default; built-in columns such as Type have no colours).
	const choices = columns.filter((c) => c.col.kind === "choice" && c.col.field);

	return (
		<div className="ts-view-options">
			<OptionGroup title="Dates">
				{sources.map((t) => {
					const name = t.plural || t.name;
					const options = dateFields(t);
					const d = datesFor(cal, t);
					if (!options.length)
						return (
							<p key={t.key} className="ts-view-option-note is-flush ts-faint">
								{name} have no date field.
							</p>
						);
					return (
						<div key={t.key} className="ts-cal-dates ts-view-option-wide">
							<span className="ts-cal-dates-type">{name}</span>
							<select
								className="ts-input"
								aria-label={`${name}: date`}
								value={d?.start ?? ""}
								onChange={(e) => {
									const start = e.target.value;
									set((c) => ({ ...c, dates: { ...c.dates, [t.key]: start ? { start, ...(d?.end && d.end !== start ? { end: d.end } : {}) } : null } }));
								}}
							>
								<option value="">Not on the calendar</option>
								{options.map((f) => (
									<option key={f.key} value={f.key}>
										{f.label}
									</option>
								))}
							</select>
							{d && (
								<select
									className="ts-input"
									aria-label={`${name}: end date`}
									value={d.end ?? ""}
									onChange={(e) => {
										const end = e.target.value;
										set((c) => ({ ...c, dates: { ...c.dates, [t.key]: { start: d.start, ...(end ? { end } : {}) } } }));
									}}
								>
									<option value="">No end date</option>
									{options
										.filter((f) => f.key !== d.start)
										.map((f) => (
											<option key={f.key} value={f.key}>
												Ends: {f.label}
											</option>
										))}
								</select>
							)}
						</div>
					);
				})}
			</OptionGroup>
			<OptionGroup title="Entries">
				<label className="ts-inline">
					Colour by
					<select
						className="ts-input"
						aria-label="Colour by"
						value={cal.colorBy ?? ""}
						onChange={(e) =>
							set((c) => {
								const { colorBy: _, ...rest } = c;
								return e.target.value ? { ...rest, colorBy: e.target.value } : rest;
							})
						}
					>
						<option value="">Status</option>
						{choices.map((c) => (
							<option key={c.col.id} value={c.col.id}>
								{c.col.label}
							</option>
						))}
						<option value="none">Nothing</option>
					</select>
				</label>
				<div className="ts-view-option-row">
					<span>Entries in {LAYOUT_NAMES[layout]}</span>
					<div className="ts-segmented" role="radiogroup" aria-label={`Entries in ${LAYOUT_NAMES[layout]}`}>
						{MODES.map((m) => (
							<button key={m.value} type="button" role="radio" aria-checked={mode === m.value} className={mode === m.value ? "is-on" : undefined} onClick={() => set((c) => withCardMode(c, layout, m.value))}>
								{m.label}
							</button>
						))}
					</div>
				</div>
				<p className="ts-view-option-note is-flush ts-faint">Month, Week and Agenda each keep their own.</p>
				<div className="ts-board-fields ts-view-option-wide" role="group" aria-label="Fields on entries">
					{columns
						.filter((c) => c.col.id !== "name")
						.map((c) => (
							<label key={c.col.id} className="ts-check-row">
								<input type="checkbox" checked={fields.includes(c.col.id)} onChange={(e) => set((x) => ({ ...x, cardFields: e.target.checked ? [...fields, c.col.id] : fields.filter((id) => id !== c.col.id) }))} />
								{c.col.label}
							</label>
						))}
				</div>
				{cal.cardFields && (
					<button
						type="button"
						className="ts-btn is-small"
						onClick={() =>
							set((c) => {
								const { cardFields: _, ...rest } = c;
								return rest;
							})
						}
					>
						<Icon name="rotate-ccw" size={14} /> The table's first columns
					</button>
				)}
				<label className="ts-check-row">
					<input type="checkbox" checked={!!cal.cardLabels} onChange={(e) => setFlag("cardLabels", e.target.checked)} />
					Field names
				</label>
				<label className="ts-check-row">
					<input type="checkbox" checked={!!cal.cardSubtitle} onChange={(e) => setFlag("cardSubtitle", e.target.checked)} />
					Subtitles
				</label>
			</OptionGroup>
			<OptionGroup title="Weeks">
				<label className="ts-inline">
					Start on
					<select
						className="ts-input is-narrow"
						aria-label="Weeks start on"
						value={weekStartOf(def)}
						onChange={(e) =>
							set((c) => {
								const day = Number(e.target.value);
								const { weekStart: _, ...rest } = c;
								return day === WEEK_START_DEFAULT ? rest : { ...rest, weekStart: day };
							})
						}
					>
						{DAYS.map((d, i) => (
							<option key={d} value={i}>
								{d}
							</option>
						))}
					</select>
				</label>
				<p className="ts-view-option-note is-flush ts-faint">Group the view to split Week into swimlanes.</p>
			</OptionGroup>
		</div>
	);
}
