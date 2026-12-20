import { readFile } from "node:fs/promises";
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

test("Ctrl+Z undoes changes to records and Ctrl+Shift+Z redoes them, leaving values changed since alone", async ({ page, context }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const task = "Write the launch FAQ";
	const status = cellOf(page, task, "status");
	const estimate = cellOf(page, task, "estimate");
	const toast = (text: string) => page.locator(".ts-toast", { hasText: text });
	await editInGrid(page);
	await status.click();
	await page.getByRole("combobox", { name: "Status" }).selectOption("done");
	await expect(status).toHaveText("done");
	await estimate.click();
	await page.getByRole("textbox", { name: "Estimate (h)" }).fill("7.5");
	await page.getByRole("textbox", { name: "Estimate (h)" }).press("Enter");
	await expect(estimate).toHaveText("7.5");

	// Back a step at a time, saying what it did; then forward again.
	await page.keyboard.press("Control+z");
	await expect(estimate).toHaveText("3");
	await expect(toast(`Undid: Estimate (h) of “${task}”.`)).toBeVisible();
	await page.keyboard.press("Control+z");
	await expect(status).toHaveText("todo");
	await page.keyboard.press("Control+Shift+z");
	await expect(status).toHaveText("done");
	// A toast's button does the opposite.
	await toast(`Redid: Status of “${task}”.`).getByRole("button", { name: "Undo" }).click();
	await expect(status).toHaveText("todo");
	await page.keyboard.press("Control+y");
	await expect(status).toHaveText("done");

	// Deleting is a step: undone, the record's back; redone, gone again.
	await rowOf(page, task).getByRole("button", { name: `Actions for ${task}` }).click();
	await page.getByRole("menuitem", { name: "Delete" }).click();
	await expect(rowOf(page, task)).toHaveCount(0);
	await page.keyboard.press("Control+z");
	await expect(status).toHaveText("done");
	await expect(toast(`Undid: deleting “${task}”.`)).toBeVisible();

	// Someone else changes the status; undoing ours leaves theirs.
	const other = await context.newPage();
	await other.goto(page.url());
	await editInGrid(other);
	await cellOf(other, task, "status").click();
	await other.getByRole("combobox", { name: "Status" }).selectOption("in-progress");
	await expect(cellOf(other, task, "status")).toHaveText("in-progress");
	await other.close();
	await page.keyboard.press("Control+z");
	await expect(toast(`Couldn't undo: Status of “${task}” was changed since.`)).toBeVisible();
	await expect(status).toHaveText("in-progress");
	// The step's used up; the delete cleared what could be redone, so that's all.
	await page.keyboard.press("Control+z");
	await expect(toast("Nothing to undo.")).toBeVisible();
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


test("a big table draws only the rows in sight; scrolled to the end, its last row is there to edit", async ({ page }) => {
	test.slow();
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const app = new URL(page.url()).pathname.split("/")[2];
	await page.evaluate(async (app) => {
		const make = (i: number) =>
			fetch(`/api/apps/${app}/records`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "task", name: `Zz bulk task ${String(i).padStart(4, "0")}`, fields: {} }) });
		for (let i = 0; i < 1000; i += 50) await Promise.all(Array.from({ length: 50 }, (_, j) => make(i + j)));
	}, app);
	await page.reload();
	await expect(page.getByRole("link", { name: /^Tasks 1011$/ })).toBeVisible();
	await expect(rowOf(page, "Accessibility review")).toBeVisible();
	expect(await page.locator(".ts-table tbody tr[data-id]").count()).toBeLessThan(80);

	// Scrolled to the end: the last rows are drawn (and the first aren't), and edit as any other.
	await page.locator(".ts-table-wrap").evaluate((w) => (w.scrollTop = w.scrollHeight));
	await expect(rowOf(page, "Zz bulk task 0999")).toBeVisible();
	await expect(rowOf(page, "Accessibility review")).toHaveCount(0);
	expect(await page.locator(".ts-table tbody tr[data-id]").count()).toBeLessThan(80);
	await editInGrid(page);
	await cellOf(page, "Zz bulk task 0999", "estimate").click();
	await page.getByRole("textbox", { name: "Estimate (h)" }).fill("5");
	await page.getByRole("textbox", { name: "Estimate (h)" }).press("Enter");
	await expect(cellOf(page, "Zz bulk task 0999", "estimate")).toHaveText("5");

	// Ticking everything ticks every row, drawn or not.
	await page.getByRole("checkbox", { name: "Select all rows" }).check();
	await expect(page.locator(".ts-selection-bar")).toContainText("1011 selected");
	expect(errors).toEqual([]);
});
test("a view exports as CSV; ticked rows copy for a spreadsheet, or export on their own", async ({ page, context }) => {
	const errors = watchErrors(page);
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await freshApp(page, "Project delivery", "Tasks");
	const linesOf = async (d: import("@playwright/test").Download) => {
		const csv = await readFile(await d.path(), "utf8");
		expect(csv.charCodeAt(0)).toBe(0xfeff);
		return csv.slice(1).trimEnd().split("\r\n");
	};

	// The whole view, from its tab's menu: its columns, and its rows as shown.
	await page.getByRole("button", { name: "All tasks view actions" }).click();
	const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Export as CSV" }).click()]);
	expect(file.suggestedFilename()).toMatch(/^Tasks - All tasks \d{4}-\d\d-\d\d\.csv$/);
	const lines = await linesOf(file);
	expect(lines[0]).toMatch(/^Name,Status,Project,/);
	expect(lines).toHaveLength(12);
	expect(lines[1]).toMatch(/^Accessibility review,/);
	expect(lines.find((l) => l.startsWith("Write the launch FAQ,"))).toContain("Write the launch FAQ,todo,Customer Portal,");

	// Ticked rows copy as tab-separated text with a header, in table order.
	await rowOf(page, "Write the launch FAQ").getByRole("checkbox").check();
	await rowOf(page, "Accessibility review").getByRole("checkbox").check();
	await page.getByRole("button", { name: "Copy", exact: true }).click();
	await expect(page.locator(".ts-toast", { hasText: "Copied 2 rows." })).toBeVisible();
	const copied = (await page.evaluate(() => navigator.clipboard.readText())).split("\n");
	expect(copied[0].split("\t").slice(0, 2)).toEqual(["Name", "Status"]);
	expect(copied.slice(1).map((r) => r.split("\t")[0])).toEqual(["Accessibility review", "Write the launch FAQ"]);
	// So does Ctrl+C.
	await page.evaluate(() => navigator.clipboard.writeText(""));
	await page.keyboard.press("Control+c");
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Write the launch FAQ");
	// And they export on their own.
	const [part] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export", exact: true }).click()]);
	expect(await linesOf(part)).toHaveLength(3);
	expect(errors).toEqual([]);
});