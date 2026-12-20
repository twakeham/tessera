import { expect, test } from "@playwright/test";
import { cellOf, editInGrid, freshApp, rowOf, watchErrors } from "./helpers";

test("cells are edited in place, checked, and saved", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");

	// Cells are read-only until "Edit in grid" is on; a name opens its record in a dialog.
	await cellOf(page, "Write the launch FAQ", "estimate").click();
	await expect(page.getByRole("textbox", { name: "Estimate (h)" })).toHaveCount(0);
	await rowOf(page, "Write the launch FAQ").getByRole("link", { name: "Write the launch FAQ", exact: true }).click();
	await expect(page.getByRole("dialog", { name: "Write the launch FAQ" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);
	// So does a linked record in a cell.
	const project = cellOf(page, "Write the launch FAQ", "project").getByRole("link", { name: "Customer Portal" });
	await project.click();
	await expect(page.getByRole("dialog", { name: "Customer Portal" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);
	// With it on, a number: what can't be read is shown and not saved; what can is.
	await editInGrid(page);
	await cellOf(page, "Write the launch FAQ", "estimate").click();
	const estimate = page.getByRole("textbox", { name: "Estimate (h)" });
	await estimate.fill("lots");
	await estimate.press("Enter");
	await expect(page.getByRole("alert")).toHaveText(/isn't a number/);
	await estimate.fill("7.5");
	await estimate.press("Enter");
	await expect(cellOf(page, "Write the launch FAQ", "estimate")).toHaveText("7.5");

	// A status, from the type's statuses.
	await cellOf(page, "Write the launch FAQ", "status").click();
	await page.getByRole("combobox", { name: "Status" }).selectOption("done");
	await expect(cellOf(page, "Write the launch FAQ", "status")).toHaveText("done");

	// A relation: pick from the records it can link to.
	await cellOf(page, "Write the launch FAQ", "assignee").click();
	const picker = page.getByRole("dialog", { name: "Assignee" });
	await picker.getByRole("textbox").fill("tom");
	await picker.getByRole("option", { name: "Tom Becker" }).click();
	await expect(picker).toBeHidden();
	await expect(cellOf(page, "Write the launch FAQ", "assignee")).toHaveText("Tom Becker");

	// While cells edit, a linked record opens with Ctrl (a plain click edits the links).
	await project.click({ modifiers: ["Control"] });
	await expect(page.getByRole("dialog", { name: "Customer Portal" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await project.click();
	await expect(page.getByRole("dialog", { name: "Project" })).toBeVisible();
	await page.keyboard.press("Escape");

	// The name.
	await cellOf(page, "Write the launch FAQ", "name").click();
	const name = page.getByRole("textbox", { name: "Name" });
	await name.fill("Write the launch notes");
	await name.press("Enter");
	await expect(rowOf(page, "Write the launch notes")).toBeVisible();

	// All of it was saved.
	await page.reload();
	await expect(cellOf(page, "Write the launch notes", "estimate")).toHaveText("7.5");
	await expect(cellOf(page, "Write the launch notes", "status")).toHaveText("done");
	await expect(cellOf(page, "Write the launch notes", "assignee")).toHaveText("Tom Becker");
	expect(errors).toEqual([]);
});

test("columns sort, search narrows, and records are added and deleted with undo", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Milestones");
	const names = () => page.locator('.ts-table tbody td[data-col="name"]').allInnerTexts();

	// Sorted by name to start with; a header click sorts by that column, a second reverses it.
	const byName = await names();
	expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b)));
	await page.getByRole("button", { name: "Name", exact: true }).click();
	await expect.poll(names).toEqual([...byName].reverse());

	await page.getByRole("searchbox", { name: "Search milestones" }).fill("release");
	await expect.poll(names).toEqual(byName.filter((n) => /release/i.test(n)).reverse());
	await page.getByRole("searchbox", { name: "Search milestones" }).fill("");

	// A new milestone needs a project: the table says so under the cell until it has one.
	await page.getByRole("button", { name: "Add milestone by name" }).click();
	await page.getByRole("textbox", { name: "New milestone's name" }).fill("Go-live review");
	await page.getByRole("textbox", { name: "New milestone's name" }).press("Enter");
	await expect(cellOf(page, "Go-live review", "project")).toContainText("Project is required.");
	await expect(page.getByRole("link", { name: /^Milestones 5$/ })).toBeVisible();
	await editInGrid(page);
	await cellOf(page, "Go-live review", "project").click();
	await page.getByRole("dialog", { name: "Project" }).getByRole("option", { name: "Customer Portal" }).click();
	await expect(cellOf(page, "Go-live review", "project")).toHaveText("Customer Portal");

	await rowOf(page, "Go-live review").getByRole("button", { name: "Actions for Go-live review" }).click();
	await page.getByRole("menuitem", { name: "Delete" }).click();
	await expect(rowOf(page, "Go-live review")).toHaveCount(0);
	await expect(page.getByRole("link", { name: /^Milestones 4$/ })).toBeVisible();
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(cellOf(page, "Go-live review", "project")).toHaveText("Customer Portal");
	expect(errors).toEqual([]);
});

test("rows are ticked one at a time, as a range with Shift, by group or all at once", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const box = (name: string) => rowOf(page, name).getByRole("checkbox", { name: `Select ${name}` });
	const bar = page.locator(".ts-selection-bar");
	const count = bar.locator("strong");
	const names = await page.locator('.ts-table tbody td[data-col="name"]').allInnerTexts();

	await box(names[0]).click();
	await expect(count).toHaveText("1");
	// The checkboxes, the table's edge and its Add row stay put when it scrolls sideways (in its own box).
	const boxAt = async () => Math.round((await page.getByRole("checkbox", { name: "Select all rows" }).boundingBox())!.x);
	const x = await boxAt();
	await page.locator(".ts-table-wrap").evaluate((el) => (el.scrollLeft = 200));
	await expect.poll(() => page.locator(".ts-table-wrap").evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
	expect(await boxAt()).toBe(x);
	await expect(page.getByRole("button", { name: "Add task by name" })).toBeInViewport();
	await page.locator(".ts-table-wrap").evaluate((el) => (el.scrollLeft = 0));
	await box(names[3]).click({ modifiers: ["Shift"] });
	await expect(count).toHaveText("4");
	await expect(rowOf(page, names[2])).toHaveClass(/is-selected/);
	// The bar takes the place of Save and New.
	await expect(page.getByRole("button", { name: /^New task/ })).toHaveCount(0);

	// Rows the view stops showing are unticked.
	await page.getByRole("searchbox", { name: "Search tasks" }).fill(names[0]);
	await expect(count).toHaveText("1");
	await page.getByRole("searchbox", { name: "Search tasks" }).fill("");

	// Everything shown, then nothing.
	const all = page.getByRole("checkbox", { name: "Select all rows" });
	await all.click();
	await expect(count).toHaveText(String(names.length));
	await all.click();
	await expect(bar).toHaveCount(0);

	// A group's rows, from its heading; Escape clears.
	await page.getByRole("button", { name: /^Group/ }).click();
	await page.getByRole("region", { name: "Group" }).getByRole("button", { name: "Add a group level" }).click();
	await page.getByRole("region", { name: "Group" }).getByRole("combobox", { name: "Group level 1: column" }).selectOption({ label: "Status" });
	await page.keyboard.press("Escape");
	// A group heading's title (no summaries: it spans the row) stays put when the table scrolls sideways.
	const titleAt = async () => Math.round((await page.locator(".ts-group-row .ts-group-toggle").first().boundingBox())!.x);
	const tx = await titleAt();
	await page.locator(".ts-table-wrap").evaluate((el) => (el.scrollLeft = 200));
	await expect.poll(() => page.locator(".ts-table-wrap").evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
	expect(await titleAt()).toBe(tx);
	await page.locator(".ts-table-wrap").evaluate((el) => (el.scrollLeft = 0));
	const done = (await page.locator(".ts-group-row", { has: page.getByRole("checkbox", { name: "Select done" }) }).locator(".ts-group-count").innerText()).trim();
	await page.getByRole("checkbox", { name: "Select done" }).click();
	await expect(count).toHaveText(done);
	await page.keyboard.press("Escape");
	await expect(bar).toHaveCount(0);
	expect(errors).toEqual([]);
});

