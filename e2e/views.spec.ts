import { expect, test } from "@playwright/test";
import { cellOf, editInGrid, freshApp, rowOf, watchErrors } from "./helpers";

const names = (page: import("@playwright/test").Page) => page.locator('.ts-table tbody td[data-col="name"]').allInnerTexts();

test("a type's views are tabs; tweaks are kept with Reset, and Save as my view makes one of your own", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	const tabs = page.getByRole("navigation", { name: "Projects views" });
	await expect(tabs.getByRole("link")).toHaveText(["All projects", "Project portfolio"]);

	// The pack's view: its own columns (roll-ups too), filter and sort, at its own address.
	await tabs.getByRole("link", { name: "Project portfolio" }).click();
	await expect(page).toHaveURL(/\/projects\/project-portfolio$/);
	await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
	await expect(page.getByRole("columnheader", { name: "Open risks" })).toBeVisible();
	const byDue = await names(page);

	// Sorting by a header is a tweak: kept (after a reload too) until Reset.
	const saved = page.waitForResponse((r) => r.url().includes("/my-views/tweaks/project_portfolio") && r.request().method() === "PUT");
	await page.getByRole("button", { name: "Name", exact: true }).click();
	await saved;
	await expect(page.getByText("Modified")).toBeVisible();
	const byName = await names(page);
	expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b)));
	await page.reload();
	await expect(page.getByText("Modified")).toBeVisible();
	await expect.poll(() => names(page)).toEqual(byName);
	await page.getByRole("button", { name: "Reset" }).click();
	await expect(page.getByText("Modified")).toBeHidden();
	await expect.poll(() => names(page)).toEqual(byDue);

	// Save as my view: a tab (and a sidebar entry) of your own; the app's view is back as it was.
	await page.getByRole("button", { name: "Name", exact: true }).click();
	await page.getByRole("button", { name: "Save view" }).click();
	await page.getByRole("menuitem", { name: "Save as my view…" }).click();
	const dialog = page.getByRole("dialog", { name: "Save as my view" });
	await dialog.getByRole("textbox", { name: "View name" }).fill("Portfolio by name");
	await dialog.getByRole("button", { name: "Save" }).click();
	await expect(page).toHaveURL(/\/projects\/my\/[a-z0-9-]+$/);
	await expect(tabs.getByRole("link")).toHaveText(["All projects", "Project portfolio", "Portfolio by name"]);
	await expect(tabs.getByTitle("Your own view")).toHaveCount(1);
	await expect(page.getByRole("navigation", { name: "Project delivery types" }).getByRole("link", { name: "Portfolio by name" })).toBeVisible();
	await expect.poll(() => names(page)).toEqual(byName);
	await expect(page.getByText("Modified")).toBeHidden();
	await tabs.getByRole("link", { name: "Project portfolio" }).click();
	await expect(page.getByText("Modified")).toBeHidden();

	// Your own view: renamed, then deleted and brought back.
	await tabs.getByRole("link", { name: "Portfolio by name" }).click();
	await page.getByRole("button", { name: "Portfolio by name view actions" }).click();
	await page.getByRole("menuitem", { name: "Rename…" }).click();
	await page.getByRole("dialog", { name: "Rename the view" }).getByRole("textbox", { name: "View name" }).fill("My portfolio");
	await page.getByRole("dialog", { name: "Rename the view" }).getByRole("button", { name: "Rename" }).click();
	await expect(tabs.getByRole("link", { name: "My portfolio" })).toBeVisible();
	await page.waitForResponse((r) => r.url().includes("/my-views/pv_") && r.request().method() === "PATCH");
	await page.reload();
	await expect(tabs.getByRole("link", { name: "My portfolio" })).toBeVisible();
	await page.getByRole("button", { name: "My portfolio view actions" }).click();
	await page.getByRole("menuitem", { name: "Delete" }).click();
	await expect(page).toHaveURL(/\/project-delivery\/projects$/);
	await expect(tabs.getByRole("link")).toHaveText(["All projects", "Project portfolio"]);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(tabs.getByRole("link")).toHaveText(["All projects", "Project portfolio", "My portfolio"]);

	// Views of several types show on their own, and kinds not built yet show as tables.
	await page.getByRole("link", { name: "Delivery calendar" }).click();
	await expect(page.getByRole("heading", { name: "Delivery calendar", level: 1 })).toBeVisible();
	await expect(page.getByRole("radiogroup", { name: "Calendar layout" })).toBeVisible();
	await page.getByRole("button", { name: "New record" }).click();
	await expect(page.getByRole("menuitem")).toHaveText(["Milestone", "Task", "Meeting"]);
	expect(errors).toEqual([]);
});

test("builders add the app's views in the draft, save tweaks into them, choose a type's default and publish", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const bar = page.getByRole("region", { name: "Draft" });
	const tabs = page.getByRole("navigation", { name: "Tasks views" });
	await page.getByRole("button", { name: "Edit app" }).click();
	await expect(bar).toContainText("Editing draft · no changes");

	await page.getByRole("button", { name: "New view" }).click();
	await page.getByRole("menuitem", { name: "New view for everyone" }).click();
	await page.getByRole("dialog", { name: "New view for everyone" }).getByRole("textbox", { name: "View name" }).fill("By due date");
	await page.getByRole("dialog", { name: "New view for everyone" }).getByRole("button", { name: "Create" }).click();
	await expect(page).toHaveURL(/\/tasks\/by-due-date$/);
	await expect(tabs.getByRole("link")).toHaveText(["All tasks", "Task board", "By due date"]);
	await expect(bar).toContainText("Editing draft · 1 change");

	// A tweak saved into the view: no longer "Modified", and a change in the draft.
	await page.getByRole("button", { name: "Due", exact: true }).click();
	await expect(page.getByText("Modified")).toBeVisible();
	await page.getByRole("button", { name: "Save view" }).click();
	await page.getByRole("menuitem", { name: "Save to the app", exact: true }).click();
	await expect(page.getByText("Modified")).toBeHidden();
	await expect(page.getByRole("columnheader", { name: "Due" })).toHaveAttribute("aria-sort", "ascending");

	// Tasks' default: the type's address shows it first, in place of All tasks.
	await page.getByRole("button", { name: "By due date view actions" }).click();
	await page.getByRole("menuitem", { name: "Make it tasks' default" }).click();
	await expect(page).toHaveURL(/\/project-delivery\/tasks$/);
	await expect(tabs.getByRole("link")).toHaveText(["By due date", "Task board"]);

	await bar.getByRole("button", { name: "Publish" }).click();
	const dialog = page.getByRole("dialog", { name: "Publish the draft" });
	await expect(dialog.getByRole("listitem")).toContainText(["Changed Tasks: changed its settings", "Added view By due date"]);
	await dialog.getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await bar.getByRole("button", { name: "Done" }).click();
	await expect(tabs.getByRole("link")).toHaveText(["By due date", "Task board"]);
	await expect(page.getByRole("columnheader", { name: "Due" })).toHaveAttribute("aria-sort", "ascending");

	// Deleting one is a change to the draft, with Undo.
	await page.getByRole("button", { name: "Edit app" }).click();
	await expect(bar).toContainText("Editing draft");
	await tabs.getByRole("link", { name: "Task board" }).click();
	await page.getByRole("button", { name: "Task board view actions" }).click();
	await page.getByRole("menuitem", { name: "Delete" }).click();
	await expect(tabs.getByRole("link")).toHaveText(["By due date"]);
	await expect(bar).toContainText("Editing draft · 1 change");
	await page.getByRole("button", { name: "Undo" }).first().click();
	await expect(tabs.getByRole("link")).toHaveText(["By due date", "Task board"]);
	expect(errors).toEqual([]);
});

test("the filter narrows a view; conditions come from columns and cells, and new records get what it pins", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const panel = page.getByRole("region", { name: "Filter" });
	const count = page.locator('.ts-view-bar button[aria-controls="ts-filter-panel"] .ts-btn-count');
	await page.getByRole("button", { name: /^Filter/ }).click();
	await expect(panel).toContainText("No conditions: every record shows.");

	// A condition built in the panel applies as it's made.
	await panel.getByRole("button", { name: "Add condition" }).click();
	await panel.getByRole("combobox", { name: "Condition 1: field" }).selectOption({ label: "Priority" });
	await expect(panel.getByText("It needs a value. It's ignored until it has one.")).toBeVisible();
	await panel.getByRole("group", { name: "Condition 1: value" }).getByRole("button", { name: "High" }).click();
	await expect(count).toHaveText("1");
	await expect(page.locator(".ts-view-count")).toHaveText(/^\d+ of 11$/);
	const priorities = await page.locator('.ts-table tbody td[data-col="priority"]').allInnerTexts();
	expect(new Set(priorities)).toEqual(new Set(["High"]));
	await expect(page.locator(".ts-view-modified")).toBeVisible();

	// A new record gets the value the filter pins, and stays (marked) once it no longer matches.
	await page.getByRole("button", { name: "Add task by name" }).click();
	await page.getByRole("textbox", { name: "New task's name" }).fill("Urgent fix");
	await page.getByRole("textbox", { name: "New task's name" }).press("Enter");
	await expect(cellOf(page, "Urgent fix", "priority")).toContainText("High");
	await page.getByRole("textbox", { name: "New task's name" }).press("Escape");
	await editInGrid(page);
	await cellOf(page, "Urgent fix", "priority").click();
	await page.getByRole("combobox", { name: "Priority" }).selectOption("Low");
	await expect(page.getByText("Outside this view's filter")).toBeVisible();
	await expect(rowOf(page, "Urgent fix")).toHaveClass(/is-outside/);

	// From a cell: hide its value.
	const firstStatus = page.locator('.ts-table tbody tr:not(.is-outside) td[data-col="status"]').first();
	const hidden = (await firstStatus.innerText()).trim();
	await firstStatus.click({ button: "right" });
	await page.getByRole("menuitem", { name: "Hide this value" }).click();
	await expect(count).toHaveText("2");
	await expect.poll(() => page.locator('.ts-table tbody tr:not(.is-outside) td[data-col="status"]').allInnerTexts()).not.toContain(hidden);

	// From a column's menu: a condition on it, waiting for its value.
	const saved = page.waitForResponse((r) => r.url().includes("/my-views/tweaks/") && r.request().method() === "PUT");
	await page.getByRole("button", { name: "Assignee column menu" }).click();
	await page.getByRole("menuitem", { name: "Filter by this…" }).click();
	await expect(panel.getByRole("combobox", { name: "Condition 3: field" })).toHaveValue("assignee");
	await expect(panel.getByRole("textbox", { name: "Condition 3: value" })).toBeFocused();
	await saved;

	// Leaving the page: the filter is kept, the record outside it isn't shown.
	await page.reload();
	await expect(count).toHaveText("3");
	await expect(rowOf(page, "Urgent fix")).toHaveCount(0);
	await page.getByRole("button", { name: /^Filter/ }).click();
	await panel.getByRole("button", { name: "Clear all" }).click();
	await expect(count).toHaveCount(0);
	await expect(page.locator(".ts-view-modified")).toBeHidden();
	await expect(rowOf(page, "Urgent fix")).toBeVisible();
	expect(errors).toEqual([]);
});

test("a roll-up's Only include is built like a filter", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "Projects settings" }).click();
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Fields" }).click();
	const detail = page.locator(".ts-field-detail");
	await page.getByRole("button", { name: "Add field" }).click();
	await page.getByRole("menuitem", { name: /^Roll-up/ }).click();
	await detail.getByRole("textbox", { name: "Label" }).fill("Done tasks");
	await detail.getByRole("tab", { name: "Roll-up" }).click();
	await detail.getByRole("combobox", { name: "Roll up from" }).selectOption("in:task.project");
	await expect(detail.getByText("Every linked record.", { exact: true })).toBeVisible();
	await detail.getByRole("button", { name: "Add condition" }).click();
	await detail.getByRole("combobox", { name: "Condition 1: field" }).selectOption({ label: "Status" });
	await detail.getByRole("group", { name: "Condition 1: value" }).getByRole("button", { name: "done" }).click();

	await page.getByRole("link", { name: /^Projects \d+$/ }).click();
	const done = (name: string) => page.locator(".ts-table tbody tr", { has: page.locator('td[data-col="name"]', { hasText: name }) }).locator('td[data-col="done_tasks"]');
	await expect(done("Customer Portal")).toHaveText("3");
	await expect(done("Portal mobile app")).toHaveText("0");
	expect(errors).toEqual([]);
});

test("columns are shown, hidden, moved, resized, frozen, wrapped and formatted, and kept as tweaks", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const heads = () => page.locator(".ts-table thead th[data-col]").evaluateAll((ths) => ths.map((th) => th.getAttribute("data-col")));
	const before = await heads();
	const th = (id: string) => page.locator(`.ts-table thead th[data-col="${id}"]`);
	const menu = async (label: string, item: string) => {
		await page.getByRole("button", { name: `${label} column menu` }).click();
		await page.getByRole("menuitem", { name: item }).click();
	};

	// The Columns panel: untick to hide, tick to add, Alt+arrows to move.
	await page.getByRole("button", { name: "Columns" }).click();
	const panel = page.getByRole("region", { name: "Columns" });
	await panel.getByRole("checkbox", { name: "Estimate (h)" }).click();
	await panel.getByRole("checkbox", { name: "Created" }).click();
	await expect(panel.getByRole("list", { name: "Shown columns" }).getByRole("checkbox", { name: "Created" })).toBeChecked();
	await panel.getByRole("button", { name: "Move Due (Alt+arrow keys)" }).press("Alt+ArrowUp");
	const due = before.indexOf("due");
	const expected = before.filter((id) => id !== "estimate");
	const at = expected.indexOf("due");
	expected.splice(at, 1);
	expected.splice(at - 1, 0, "due");
	await expect.poll(heads).toEqual([...expected, "created"]);
	expect(due).toBeGreaterThan(1);
	await page.keyboard.press("Escape");
	await expect(panel).toBeHidden();

	// A header dragged onto another's left half goes before it.
	await page.getByRole("button", { name: "Milestone", exact: true }).dragTo(th("status"), { targetPosition: { x: 4, y: 10 } });
	await expect.poll(async () => (await heads()).slice(0, 3)).toEqual(["name", "milestone", "status"]);

	// Resizing: dragging an edge changes only that column; double-click fits it to its content.
	const widthsOf = () => page.locator(".ts-table thead th[data-col]").evaluateAll((ths) => Object.fromEntries(ths.map((t) => [t.getAttribute("data-col"), Math.round(t.getBoundingClientRect().width)])));
	const start = await widthsOf();
	expect(start.assignee).toBe(200);
	const edge = page.getByRole("separator", { name: "Resize Assignee" });
	await edge.scrollIntoViewIfNeeded();
	const box = (await edge.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 4 });
	await page.mouse.up();
	await expect.poll(async () => (await widthsOf()).assignee).toBeGreaterThan(260);
	const resized = await widthsOf();
	expect({ ...resized, assignee: 0 }).toEqual({ ...start, assignee: 0 });
	await edge.dblclick();
	await expect.poll(async () => (await widthsOf()).assignee).toBeLessThan(200);
	expect({ ...(await widthsOf()), assignee: 0 }).toEqual({ ...start, assignee: 0 });

	// The column menu: freeze (Name is frozen unless unfrozen from its own menu), wrap, format.
	await expect(th("name")).toHaveClass(/is-frozen-last/);
	await menu("Name", "Unfreeze");
	await expect(th("name")).not.toHaveClass(/is-frozen/);
	await menu("Name", "Freeze");
	await expect(th("name")).toHaveClass(/is-frozen-last/);
	// The View panel's Unfreeze, which is disabled once nothing is frozen.
	await page.getByRole("button", { name: "View", exact: true }).click();
	const viewPanel = page.getByRole("region", { name: "View", exact: true });
	await viewPanel.getByRole("button", { name: "Unfreeze" }).click();
	await expect(th("name")).not.toHaveClass(/is-frozen/);
	await expect(viewPanel.getByRole("button", { name: "Unfreeze" })).toBeDisabled();
	await expect(viewPanel).toContainText("Nothing is frozen.");
	await page.keyboard.press("Escape");
	await menu("Name", "Freeze");
	await expect(th("name")).toHaveClass(/is-frozen-last/);
	await menu("Status", "Freeze up to here");
	await expect(th("status")).toHaveClass(/is-frozen-last/);
	await menu("Name", "Wrap text");
	await expect(page.locator('.ts-table td[data-col="name"] .ts-cell-body.is-wrap').first()).toBeVisible();
	await menu("Due", "Format…");
	const dialog = page.getByRole("dialog", { name: "Format Due" });
	await dialog.getByRole("combobox", { name: "Show as" }).selectOption({ index: 1 });
	await dialog.getByRole("button", { name: "Save" }).click();
	await expect(page.locator('.ts-table td[data-col="due"]').first()).toHaveText(/^\d{4}-\d{2}-\d{2}$/);

	// The View panel: row height.
	await page.getByRole("button", { name: "View", exact: true }).click();
	const options = page.getByRole("region", { name: "View", exact: true });
	await options.getByRole("radio", { name: "Compact" }).click();
	await expect(page.locator(".ts-table")).toHaveClass(/is-compact/);
	await page.keyboard.press("Escape");

	// All of it is kept (for this person) until Reset.
	await page.waitForTimeout(700);
	await page.reload();
	await expect.poll(async () => (await heads()).slice(0, 3)).toEqual(["name", "milestone", "status"]);
	await expect(page.locator(".ts-table")).toHaveClass(/is-compact/);
	await expect(th("status")).toHaveClass(/is-frozen-last/);
	await page.getByRole("button", { name: "Reset" }).click();
	await expect.poll(heads).toEqual(before);
	await expect(page.locator(".ts-table")).not.toHaveClass(/is-compact/);
	await expect.poll(async () => (await widthsOf()).assignee).toBe(200);
	expect(errors).toEqual([]);
});

test("sorting has levels, grouping has collapsible headings, and columns have summaries", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const rows = page.locator(".ts-table tbody tr[data-id]");
	await expect(rows).toHaveCount(11);

	// Sort levels: added, given a direction, reordered with the keyboard.
	await page.getByRole("button", { name: /^Sort/ }).click();
	const sort = page.getByRole("region", { name: "Sort" });
	await sort.getByRole("combobox", { name: "Sort level 1: column" }).selectOption({ label: "Priority" });
	await sort.getByRole("combobox", { name: "Sort level 1: direction" }).selectOption("desc");
	await sort.getByRole("button", { name: "Add a sort level" }).click();
	await sort.getByRole("combobox", { name: "Sort level 2: column" }).selectOption({ label: "Due" });
	await expect(page.getByRole("columnheader", { name: "Priority" })).toHaveAttribute("aria-sort", "descending");
	await expect(page.getByRole("columnheader", { name: "Due" })).toHaveAttribute("aria-sort", "ascending");
	await sort.getByRole("button", { name: "Move sort level 2 (Alt+arrow keys)" }).press("Alt+ArrowUp");
	await expect(sort.getByRole("combobox", { name: "Sort level 1: column" })).toHaveValue("due");
	await page.keyboard.press("Escape");
	await expect(sort).toBeHidden();

	// Grouping: headings with counts (the column moves into them), which collapse.
	await page.getByRole("button", { name: /^Group/ }).click();
	const group = page.getByRole("region", { name: "Group" });
	await group.getByRole("button", { name: "Add a group level" }).click();
	await group.getByRole("combobox", { name: "Group level 1: column" }).selectOption({ label: "Status" });
	const done = page.getByRole("button", { name: /^Status: done 3$/ });
	await expect(done).toHaveAttribute("aria-expanded", "true");
	await expect(page.locator('.ts-table thead th[data-col="status"]')).toHaveCount(0);
	await done.click();
	await expect(done).toHaveAttribute("aria-expanded", "false");
	await expect(rows).toHaveCount(8);
	await done.click();
	await page.getByRole("button", { name: "View", exact: true }).click();
	await page.getByRole("region", { name: "View", exact: true }).getByRole("checkbox", { name: /Say the column/ }).uncheck();
	await expect(page.getByRole("button", { name: /^done 3$/ })).toBeVisible();
	await page.keyboard.press("Escape");

	// Summaries: in the footer, and each group's heading.
	await page.getByRole("button", { name: "Estimate (h) summary" }).click();
	await page.getByRole("menuitem", { name: "Sum" }).click();
	await expect(page.getByRole("button", { name: /^Estimate \(h\) summary: Sum 82/ })).toBeVisible();
	await expect(page.locator(".ts-group-row", { hasText: "done" })).toContainText("Sum 30");

	// From a column's menu: another grouping level.
	await page.getByRole("button", { name: "Priority column menu" }).click();
	await page.getByRole("menuitem", { name: "Group by this" }).click();
	await expect(page.getByRole("button", { name: /^Group/ }).locator(".ts-btn-count")).toHaveText("2");
	await expect(page.getByRole("button", { name: /^High \d+$/ }).first()).toBeVisible();
	expect(errors).toEqual([]);
});

test("a view's own roll-up and formula columns are added, edited and removed", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	const cell = (name: string, col: string) => page.locator(".ts-table tbody tr", { has: page.locator('td[data-col="name"]', { hasText: name }) }).locator(`td[data-col="${col}"]`);

	// A roll-up: tasks linking here that aren't done.
	await page.getByRole("button", { name: "Columns" }).click();
	await page.getByRole("button", { name: "Roll-up column" }).click();
	const rollup = page.getByRole("dialog", { name: "New roll-up column" });
	await rollup.getByRole("textbox", { name: "Label" }).fill("Open tasks");
	await rollup.getByRole("combobox", { name: "Roll up from" }).selectOption("in:task.project");
	await rollup.getByRole("button", { name: "Add condition" }).click();
	await rollup.getByRole("combobox", { name: "Condition 1: field" }).selectOption({ label: "Status" });
	await rollup.getByRole("combobox", { name: "Condition 1: test" }).selectOption({ label: "is none of" });
	await rollup.getByRole("group", { name: "Condition 1: value" }).getByRole("button", { name: "done" }).click();
	await expect(rollup.getByRole("table", { name: "Preview" })).toContainText("Customer Portal");
	await rollup.getByRole("button", { name: "Add column" }).click();
	await expect(cell("Customer Portal", "open_tasks")).toHaveText("5");

	// A formula using it.
	await page.getByRole("button", { name: "Columns" }).click();
	await page.getByRole("button", { name: "Formula column" }).click();
	const formula = page.getByRole("dialog", { name: "New formula column" });
	await formula.getByRole("textbox", { name: "Label" }).fill("Open score");
	await formula.getByRole("textbox", { name: "Formula" }).fill("[Open tasks] * 10");
	await expect(formula.getByText("Gives a number.")).toBeVisible();
	await formula.getByRole("button", { name: "Add column" }).click();
	await expect(cell("Customer Portal", "open_score")).toHaveText("50");

	// Edited from its column's menu, and kept after a reload.
	await page.getByRole("button", { name: "Open score column menu" }).click();
	await page.getByRole("menuitem", { name: "Edit column…" }).click();
	const edit = page.getByRole("dialog", { name: "Edit formula column" });
	await edit.getByRole("textbox", { name: "Formula" }).fill("[Open tasks] * 100");
	await edit.getByRole("button", { name: "Save" }).click();
	await expect(cell("Customer Portal", "open_score")).toHaveText("500");
	await page.waitForTimeout(700);
	await page.reload();
	await expect(cell("Customer Portal", "open_score")).toHaveText("500");

	// Removed from its menu.
	await page.getByRole("button", { name: "Open score column menu" }).click();
	await page.getByRole("menuitem", { name: "Remove column" }).click();
	await expect(page.locator('.ts-table thead th[data-col="open_score"]')).toHaveCount(0);
	expect(errors).toEqual([]);
});

test("columns keep their widths unless the view fills the window; the actions column stays narrow", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	await page.getByRole("button", { name: "Columns" }).click();
	const panel = page.getByRole("region", { name: "Columns" });
	for (const name of ["Description", "Team", "Start", "Due", "Parent project"]) await panel.getByRole("checkbox", { name, exact: true }).click();
	await page.keyboard.press("Escape");

	const table = page.locator(".ts-table");
	const tableWidth = async () => Math.round((await table.boundingBox())!.width);
	// Fixed: just the columns' widths (Name 240, Status 140, Owner 200, Priority 140), the checkboxes' 32 and the actions column's 36.
	await expect.poll(tableWidth).toBe(32 + 240 + 140 + 200 + 140 + 36);
	expect(Math.round((await page.locator(".ts-th-actions").boundingBox())!.width)).toBe(36);

	// Filling the window: the columns stretch to the page's width, and back.
	const room = await page.locator(".ts-type").evaluate((el) => el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight) - 2);
	await page.getByRole("button", { name: "View", exact: true }).click();
	const options = page.getByRole("region", { name: "View", exact: true });
	await options.getByRole("radio", { name: /Fill the window/ }).click();
	await expect(options.getByRole("radio", { name: /Fill the window/ })).toBeChecked();
	await expect.poll(tableWidth).toBe(Math.floor(room));
	expect(Math.round((await page.locator(".ts-th-actions").boundingBox())!.width)).toBe(36);
	await options.getByRole("radio", { name: /Fixed/ }).click();
	await expect(options.getByRole("radio", { name: /Fixed/ })).toBeChecked();
	await expect.poll(tableWidth).toBe(32 + 240 + 140 + 200 + 140 + 36);
	await page.keyboard.press("Escape");

	// One column filling the spare width: only it stretches.
	await page.getByRole("button", { name: "Owner column menu" }).click();
	await page.getByRole("menuitem", { name: "Fill spare width" }).click();
	await expect.poll(tableWidth).toBe(Math.floor(room));
	const widths = await page.locator(".ts-table thead th[data-col]").evaluateAll((ths) => Object.fromEntries(ths.map((t) => [t.getAttribute("data-col"), Math.round(t.getBoundingClientRect().width)])));
	expect(widths).toEqual({ name: 240, status: 140, owner: Math.floor(room) - 32 - 240 - 140 - 140 - 36, priority: 140 });
	await page.getByRole("button", { name: "View", exact: true }).click();
	await expect(options).toContainText("Filling spare width: Owner");
	await page.keyboard.press("Escape");
	await page.getByRole("button", { name: "Owner column menu" }).click();
	await page.getByRole("menuitem", { name: "Stop filling spare width" }).click();
	await expect.poll(tableWidth).toBe(32 + 240 + 140 + 200 + 140 + 36);
	expect(errors).toEqual([]);
});

const openBoard = async (page: import("@playwright/test").Page) => {
	await freshApp(page, "Project delivery", "Tasks");
	await page.getByRole("navigation", { name: "Tasks views" }).getByRole("link", { name: "Task board" }).click();
	await expect(page.getByRole("radio", { name: "Board" })).toHaveAttribute("aria-checked", "true");
	const bucket = (name: string) => page.locator(`.ts-bucket[data-bucket="${name}"]`).first();
	const cards = (name: string) => bucket(name).locator(".ts-card .ts-card-title").allInnerTexts();
	return { bucket, cards };
};

test("the board: cards are dragged between buckets and within one, or moved from their menu", async ({ page }) => {
	const errors = watchErrors(page);
	const { bucket, cards } = await openBoard(page);
	await expect.poll(() => cards("todo")).toEqual(["Choose the app framework", "Draft the reporting KPIs", "Raise a support request", "Write the launch FAQ"]);
	const drag = async (card: string, to: import("@playwright/test").Locator, y?: number) => {
		const el = page.locator(".ts-card", { hasText: card });
		await el.scrollIntoViewIfNeeded();
		const from = (await el.boundingBox())!;
		const target = (await to.boundingBox())!;
		await page.mouse.move(from.x + 20, from.y + 14);
		await page.mouse.down();
		await page.mouse.move(target.x + target.width / 2, y ?? target.y + Math.min(target.height - 10, 300), { steps: 8 });
		await page.mouse.up();
	};

	// Between buckets: the status changes.
	await drag("Write the launch FAQ", bucket("in-progress"));
	await expect.poll(() => cards("in-progress")).toContain("Write the launch FAQ");
	await expect.poll(() => cards("todo")).not.toContain("Write the launch FAQ");
	// Within a bucket (the view isn't sorted): a manual order.
	const first = (await bucket("todo").locator(".ts-card").first().boundingBox())!;
	await drag("Raise a support request", bucket("todo"), first.y + 6);
	await expect.poll(() => cards("todo")).toEqual(["Raise a support request", "Choose the app framework", "Draft the reporting KPIs"]);
	// From a card's menu.
	await page.getByRole("button", { name: "Actions for Draft the reporting KPIs" }).click();
	await page.getByRole("menuitem", { name: "Move to review" }).click();
	await expect.poll(() => cards("review")).toContain("Draft the reporting KPIs");
	// Dragging doesn't open the card's record.
	await expect(page.getByRole("dialog")).toHaveCount(0);

	// Buckets are dragged by their headers.
	const order = () => page.locator(".ts-board-buckets").first().locator(":scope > .ts-bucket").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.bucket));
	await expect.poll(order).toEqual(["todo", "in-progress", "blocked", "review", "done"]);
	await bucket("review").locator(".ts-bucket-head").scrollIntoViewIfNeeded();
	const head = (await bucket("review").locator(".ts-bucket-head").boundingBox())!;
	const todo = (await bucket("todo").boundingBox())!;
	await page.mouse.move(head.x + 30, head.y + head.height / 2);
	await page.mouse.down();
	await page.mouse.move(Math.max(todo.x + 20, 5), todo.y + 40, { steps: 8 });
	await expect(bucket("todo")).toHaveClass(/is-drop-before/);
	await page.mouse.up();
	await expect.poll(order).toEqual(["review", "todo", "in-progress", "blocked", "done"]);

	expect(errors).toEqual([]);
});

test("clicking a board card opens its record in a dialog, edited there or opened as a page", async ({ page }) => {
	const errors = watchErrors(page);
	const { bucket, cards } = await openBoard(page);
	const card = bucket("todo").getByRole("article", { name: "Write the launch FAQ" });
	// The card's fields are shown, not edited.
	await expect(card.getByRole("button", { name: /:/ })).toHaveCount(0);
	await card.locator(".ts-card-field").last().click();
	const dialog = page.getByRole("dialog", { name: "Write the launch FAQ" });
	await expect(dialog).toBeVisible();
	await dialog.getByRole("button", { name: /^Estimate \(h\):/ }).click();
	await dialog.getByRole("textbox", { name: "Estimate (h)" }).fill("6");
	await dialog.getByRole("textbox", { name: "Estimate (h)" }).press("Enter");
	await expect(dialog.getByRole("button", { name: "Estimate (h): 6" })).toBeVisible();
	await dialog.getByRole("heading", { level: 2, name: "Write the launch FAQ" }).getByRole("button").click();
	await dialog.getByRole("textbox", { name: "Name" }).fill("Write the launch notes");
	// Escape leaves the name as it was, and the dialog open; the next closes it.
	await page.keyboard.press("Escape");
	await expect(dialog).toBeVisible();
	await dialog.getByRole("heading", { level: 2, name: "Write the launch FAQ" }).getByRole("button").click();
	await dialog.getByRole("textbox", { name: "Name" }).fill("Write the launch notes");
	await dialog.getByRole("textbox", { name: "Name" }).press("Enter");
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect.poll(() => cards("todo")).toContain("Write the launch notes");

	// Open as a page.
	await bucket("todo").getByRole("article", { name: "Write the launch notes" }).click();
	await page.getByRole("dialog", { name: "Write the launch notes" }).getByRole("button", { name: "Open as a page" }).click();
	await expect(page).toHaveURL(/\/tasks\/write-the-launch-notes-[0-9a-z]{4,}$/);
	await expect(page.getByRole("heading", { level: 1, name: "Write the launch notes" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Estimate (h): 6" })).toBeVisible();
	expect(errors).toEqual([]);
});

test("the board's buckets have limits, collapse and hide, add cards with their value, and lanes split it", async ({ page }) => {
	const errors = watchErrors(page);
	const { bucket, cards } = await openBoard(page);

	// A bucket's limit, collapsing and hiding.
	await page.getByRole("button", { name: "todo bucket menu" }).click();
	await page.getByRole("menuitem", { name: "Set a limit…" }).click();
	await page.getByRole("dialog", { name: "Limit for todo" }).getByRole("spinbutton", { name: "Most cards" }).fill("1");
	await page.getByRole("dialog", { name: "Limit for todo" }).getByRole("button", { name: "Save" }).click();
	await expect(bucket("todo").locator(".ts-bucket-count")).toHaveText("4 / 1");
	await expect(bucket("todo").locator(".ts-bucket-count")).toHaveClass(/is-over/);
	await page.getByRole("button", { name: "done bucket menu" }).click();
	await page.getByRole("menuitem", { name: "Collapse" }).click();
	await expect(bucket("done")).toHaveClass(/is-collapsed/);
	await page.getByRole("button", { name: "blocked bucket menu" }).click();
	await page.getByRole("menuitem", { name: "Hide" }).click();
	await expect(page.locator('.ts-bucket[data-bucket="blocked"]')).toHaveCount(0);
	await page.getByRole("button", { name: "View", exact: true }).click();
	await page.getByRole("list", { name: "Hidden buckets" }).getByRole("button", { name: "Show" }).click();
	await expect(bucket("blocked")).toBeVisible();
	await page.keyboard.press("Escape");

	// A card added in a bucket starts with its value.
	await page.getByRole("button", { name: "blocked bucket menu" }).click();
	await page.getByRole("menuitem", { name: "Add a card here" }).click();
	const dialog = page.getByRole("dialog", { name: "New task" });
	await dialog.getByRole("textbox", { name: "Name" }).fill("Waiting on legal");
	await dialog.getByRole("button", { name: "Create", exact: true }).click();
	await expect.poll(() => cards("blocked")).toContain("Waiting on legal");

	// Swimlanes from the first grouping level.
	await page.getByRole("button", { name: /^Group/ }).click();
	await page.getByRole("region", { name: "Group" }).getByRole("button", { name: "Add a group level" }).click();
	await page.getByRole("region", { name: "Group" }).getByRole("combobox", { name: "Group level 1: column" }).selectOption({ label: "Project" });
	await page.keyboard.press("Escape");
	await expect(page.getByRole("group", { name: "Project: Customer Portal" })).toBeVisible();
	await expect(page.getByRole("group", { name: "Project: Data warehouse" }).locator(".ts-card")).toHaveCount(2);

	// Switching layout keeps the board's settings.
	await page.getByRole("radio", { name: "Table" }).click();
	await expect(page.locator(".ts-table")).toBeVisible();
	await page.getByRole("radio", { name: "Board" }).click();
	await expect(bucket("todo").locator(".ts-bucket-count")).toContainText("/ 1");
	expect(errors).toEqual([]);
});

test("the toolbar squeezes onto one line as the window narrows: words go, then search, then a ⋯ menu", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const bar = page.locator(".ts-view-bar");
	/** One line, nothing past its end. */
	const fits = async () => {
		await expect.poll(() => bar.evaluate((b) => b.getBoundingClientRect().height)).toBeLessThan(50);
		expect(await bar.evaluate((b) => [...b.children].every((c) => c.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1))).toBe(true);
	};
	const sort = page.getByRole("button", { name: /^Sort/ });
	const search = page.getByRole("searchbox", { name: "Search tasks" });

	await page.setViewportSize({ width: 1800, height: 720 });
	await expect(bar.locator(".ts-sr-only")).toHaveCount(0);
	await fits();
	// Narrower: the panel buttons keep their icons, named in a tooltip.
	await page.setViewportSize({ width: 1280, height: 720 });
	await expect(sort).toHaveAttribute("title", "Sort");
	await expect(search).toBeVisible();
	await fits();
	// Then search is an icon too, opening the box when clicked (or with Ctrl+F).
	await page.setViewportSize({ width: 1000, height: 720 });
	await expect(search).toHaveCount(0);
	await fits();
	await page.getByRole("button", { name: "Search tasks" }).click();
	await expect(search).toBeFocused();
	await search.fill("faq");
	await expect.poll(() => names(page)).toEqual(["Write the launch FAQ"]);
	await search.fill("");
	await page.getByRole("heading", { name: "Tasks", level: 1 }).click();
	await expect(search).toHaveCount(0);
	await page.keyboard.press("Control+f");
	await expect(search).toBeFocused();
	await page.keyboard.press("Escape");
	await page.getByRole("heading", { name: "Tasks", level: 1 }).click();

	// A phone: the panel buttons and Save are in a ⋯ menu, the layout switch in one of its own.
	await page.setViewportSize({ width: 380, height: 720 });
	await expect(sort).toHaveCount(0);
	await fits();
	await page.getByRole("button", { name: "View tools" }).click();
	await page.getByRole("menuitem", { name: "Sort (1)" }).click();
	await expect(page.getByRole("region", { name: "Sort" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("region", { name: "Sort" })).toHaveCount(0);
	await page.getByRole("button", { name: "Layout" }).click();
	await page.getByRole("menuitemradio", { name: "Board" }).click();
	await expect(page.locator(".ts-bucket").first()).toBeVisible();
	await fits();
	// With the search box open there's still room for the rest.
	await page.keyboard.press("Control+f");
	await page.keyboard.type("faq");
	await fits();
	expect(errors).toEqual([]);
});