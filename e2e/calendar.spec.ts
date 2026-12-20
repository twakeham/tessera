import { expect, test, type Page } from "@playwright/test";
import { freshApp, watchErrors } from "./helpers";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
/** A local date `offset` days from today. */
const dayFrom = (offset: number) => {
	const d = new Date();
	d.setHours(12, 0, 0, 0);
	d.setDate(d.getDate() + offset);
	return d;
};
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shortOf = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const cell = (page: Page, d: Date) => page.locator(`.ts-cal-day[data-iso="${isoOf(d)}"]`);

/** Drags from one point to another with the mouse. */
async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(to.x, to.y, { steps: 8 });
	await page.mouse.up();
}
const centre = async (l: import("@playwright/test").Locator) => {
	const b = (await l.boundingBox())!;
	return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** Low in a day's cell, below its entries. */
const lowIn = async (l: import("@playwright/test").Locator) => {
	const b = (await l.boundingBox())!;
	return { x: b.x + b.width / 2, y: b.y + b.height - 8 };
};

async function openCalendar(page: Page) {
	await freshApp(page, "Project delivery", "Tasks");
	await page.getByRole("region", { name: "Views" }).getByRole("link", { name: "Delivery calendar" }).click();
	await expect(page.getByRole("radio", { name: "Calendar", exact: true })).toHaveAttribute("aria-checked", "true");
}

test("the calendar: records are added on a day, dragged to another, resized, and seen by week and agenda", async ({ page }) => {
	const errors = watchErrors(page);
	await openCalendar(page);
	const today = dayFrom(0);
	await expect(page.getByRole("heading", { level: 2, name: `${LONG_MONTHS[today.getMonth()]} ${today.getFullYear()}` })).toBeVisible();

	// Clicking a day's empty space adds a record there (this view shows tasks, milestones and meetings).
	await cell(page, today).click({ position: { x: 20, y: (await cell(page, today).boundingBox())!.height - 8 } });
	await page.getByRole("menuitem", { name: `New task on ${shortOf(today)}` }).click();
	const dialog = page.getByRole("dialog", { name: "New task" });
	await dialog.getByRole("textbox", { name: "Name" }).fill("Calendar check");
	await dialog.getByRole("button", { name: "Create", exact: true }).click();
	const entry = page.getByRole("button", { name: /^Calendar check, / });
	await expect(entry).toHaveAccessibleName(`Calendar check, ${shortOf(today)}`);

	// Dragged to another day (one in the grid, before or after today).
	const other = (await cell(page, dayFrom(2)).count()) ? dayFrom(2) : dayFrom(-2);
	await dragTo(page, await centre(entry), await lowIn(cell(page, other)));
	await expect(entry).toHaveAccessibleName(`Calendar check, ${shortOf(other)}`);
	await expect(page.getByRole("dialog")).toHaveCount(0);

	// With an end date field, its end is dragged to make it span days.
	await page.getByRole("button", { name: "View", exact: true }).click();
	await page.getByRole("region", { name: "View", exact: true }).getByRole("combobox", { name: "Tasks: end date" }).selectOption({ label: "Ends: Completed" });
	await page.keyboard.press("Escape");
	const longer = (await cell(page, new Date(other.getTime() + 86_400_000)).count()) ? 1 : -1;
	const edge = entry.locator(longer > 0 ? ".ts-cal-edge.is-end" : ".ts-cal-edge.is-start");
	const target = new Date(other.getTime() + longer * 86_400_000);
	await dragTo(page, await centre(edge), await lowIn(cell(page, target)));
	const [a, b] = longer > 0 ? [other, target] : [target, other];
	await expect(entry).toHaveAccessibleName(`Calendar check, ${shortOf(a)} – ${shortOf(b)}`);

	// Clicking it opens the record.
	await entry.click();
	await expect(page.getByRole("dialog", { name: "Calendar check" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);

	// Weeks can start on another day.
	const head = page.locator(".ts-cal-head > span");
	await expect(head.first()).toHaveText("Mon");
	await page.getByRole("button", { name: "View", exact: true }).click();
	await page.getByRole("region", { name: "View", exact: true }).getByRole("combobox", { name: "Weeks start on" }).selectOption({ label: "Sunday" });
	await page.keyboard.press("Escape");
	await expect(head.first()).toHaveText("Sun");
	await expect(head.last()).toHaveText("Sat");

	// Week and Agenda show it too, with its fields.
	await page.getByRole("radio", { name: "Week" }).click();
	await page.getByRole("button", { name: "Today" }).click();
	if (!(await entry.count())) await page.getByRole("button", { name: other < today ? "Previous week" : "Next week" }).click();
	await expect(entry).toContainText("todo");
	await page.getByRole("radio", { name: "Agenda" }).click();
	await page.getByRole("button", { name: "Today" }).click();
	if (other < today) await page.getByRole("button", { name: "Previous 30 days" }).click();
	await expect(page.getByRole("button", { name: "Calendar check" })).toBeVisible();
	expect(errors).toEqual([]);
});

test("records without a date wait in the No date tray, and are dragged onto a day", async ({ page }) => {
	const errors = watchErrors(page);
	await openCalendar(page);
	await page.getByRole("button", { name: "New record" }).click();
	await page.getByRole("menuitem", { name: "Task" }).click();
	const dialog = page.getByRole("dialog", { name: "New task" });
	await dialog.getByRole("textbox", { name: "Name" }).fill("Someday task");
	await dialog.getByRole("button", { name: "Create", exact: true }).click();

	const tray = page.getByRole("complementary", { name: "No date" });
	await page.getByRole("button", { name: /^No date/ }).click();
	await expect(tray.getByRole("button", { name: "Someday task" })).toBeVisible();
	const today = dayFrom(0);
	await dragTo(page, await centre(tray.getByRole("button", { name: "Someday task" })), await lowIn(cell(page, today)));
	await expect(page.getByRole("button", { name: `Someday task, ${shortOf(today)}` })).toBeVisible();
	await expect(tray.getByRole("button", { name: "Someday task" })).toHaveCount(0);
	expect(errors).toEqual([]);
});
