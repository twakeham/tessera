import { expect, test, type Locator } from "@playwright/test";
import { cellOf, editInGrid, freshApp, openRecordPage, rowOf, watchErrors } from "./helpers";

test("a builder edits the app's settings and groups in a draft, then publishes it", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	const bar = page.getByRole("region", { name: "Draft" });

	await page.getByRole("button", { name: "Edit app" }).click();
	await expect(bar).toContainText("Editing draft · no changes");

	// The app's settings: renamed, undone and redone.
	await page.getByRole("link", { name: "App settings" }).click();
	await page.getByRole("textbox", { name: "Name" }).fill("Delivery hub");
	await expect(page.getByRole("button", { name: "Switch app" })).toContainText("Delivery hub");
	await bar.getByRole("button", { name: "Undo" }).click();
	await expect(page.getByRole("button", { name: "Switch app" })).toContainText("Project delivery");
	await bar.getByRole("button", { name: "Redo" }).click();
	await expect(page.getByRole("button", { name: "Switch app" })).toContainText("Delivery hub");

	// A status removed from a group that records use.
	await page.getByRole("link", { name: "Team settings" }).click();
	await expect(page.getByText("Used by People.")).toBeVisible();
	await page.getByRole("button", { name: "Remove away" }).click();

	// A new group: its key follows its name until it's published; a blank name is a problem.
	await page.getByRole("button", { name: "Add group" }).click();
	await expect(page).toHaveURL(/\/edit\/groups\/new_group$/);
	await page.getByRole("textbox", { name: "Name" }).fill("");
	await expect(bar.getByRole("button", { name: "1 problem" })).toBeVisible();
	await page.getByRole("textbox", { name: "Name" }).pressSequentially("Admin");
	await expect(page.getByRole("textbox", { name: "Name" })).toBeFocused();
	await expect(page).toHaveURL(/\/edit\/groups\/admin$/);
	await expect(page.getByText("Key: admin. It follows the name until the group is published.")).toBeVisible();
	await expect(bar.getByRole("button", { name: /problem/ })).toHaveCount(0);
	await expect(bar).toContainText("Editing draft · 3 changes");
	await expect(bar).toContainText("Saved");

	// Others (and Done) see what's published; the draft waits for the next Edit app.
	await bar.getByRole("button", { name: "Done" }).click();
	await expect(bar).toBeHidden();
	await expect(page.getByRole("button", { name: "Switch app" })).toContainText("Project delivery");
	await expect(page.getByRole("button", { name: "Edit app" })).toContainText("Draft");
	await page.reload();
	await page.getByRole("button", { name: "Edit app" }).click();
	await expect(bar).toContainText("Editing draft · 3 changes");

	// Publishing says what it will do first.
	await bar.getByRole("button", { name: "Publish" }).click();
	const dialog = page.getByRole("dialog", { name: "Publish the draft" });
	await expect(dialog.getByRole("listitem")).toContainText(["Renamed the app to “Delivery hub”", "Changed group Team", "Added group Admin"]);
	await expect(dialog).toContainText("Status: 1 person has a status that's no longer one of theirs.");
	await dialog.getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await expect(bar).toContainText("Editing draft · no changes");

	// Published: the record whose status went shows it as a problem, and nothing was rewritten.
	await bar.getByRole("button", { name: "Done" }).click();
	await page.getByRole("link", { name: /^People/ }).click();
	await expect(page.getByRole("button", { name: "Switch app" })).toContainText("Delivery hub");
	const away = page.locator('.ts-table td[data-col="status"]', { hasText: "away" });
	await expect(away).toHaveCount(1);
	await expect(away).toContainText("isn't a status for people");
	expect(errors).toEqual([]);
});

test("a builder adds, arranges and deletes types, and gives a type its own statuses", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	const bar = page.getByRole("region", { name: "Draft" });
	const sidebar = page.getByRole("navigation", { name: "Project delivery types" });
	await page.getByRole("button", { name: "Edit app" }).click();

	// A new type: its key and plural follow its name.
	await sidebar.getByRole("button", { name: "Add a type to Governance" }).click();
	await expect(page).toHaveURL(/\/edit\/new-types$/);
	await page.getByRole("textbox", { name: "Name", exact: true }).fill("");
	await page.getByRole("textbox", { name: "Name", exact: true }).pressSequentially("Issue");
	await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
	await expect(page).toHaveURL(/\/edit\/issues$/);
	await expect(page.getByRole("textbox", { name: "Plural" })).toHaveValue("Issues");
	await expect(sidebar.getByRole("link", { name: /^Issues 0$/ })).toBeVisible();

	// Its own statuses, starting from its group's.
	await page.getByRole("radio", { name: "Its own" }).check();
	await page.getByRole("button", { name: "Add status" }).click();
	await page.getByRole("textbox", { name: "Status new" }).fill("triaged");
	await page.getByRole("textbox", { name: "Status new" }).press("Enter");
	await expect(page.getByRole("textbox", { name: "Status triaged" })).toBeVisible();

	// Dragged into another group, and a group dragged to the top.
	await sidebar.locator('[data-type="issue"]').dragTo(sidebar.locator('[data-type="project"]'));
	await expect(page.getByRole("combobox", { name: "Group" })).toHaveValue("delivery");
	const delivery = sidebar.locator('[data-group="delivery"] .ts-nav-row .ts-nav-label');
	await expect(delivery).toHaveText(["Issues", "Projects", "Milestones", "Tasks"]);
	await sidebar.getByRole("heading", { name: /^Governance/ }).dragTo(sidebar.getByRole("heading", { name: /^Team/ }));
	await expect(sidebar.locator("section[data-group] h2 > span:first-child")).toHaveText(["Governance", "Team", "Delivery"]);

	// Records of the new type can be added while it's only in the draft.
	await sidebar.getByRole("link", { name: /^Issues 0$/ }).click();
	await page.getByRole("button", { name: "Add issue by name" }).click();
	await page.getByRole("textbox", { name: "New issue's name" }).fill("Login is slow");
	await page.getByRole("textbox", { name: "New issue's name" }).press("Enter");
	await expect(sidebar.getByRole("link", { name: /^Issues 1$/ })).toBeVisible();

	// A type others link to can't be deleted; one nothing links to can, and its records go when it's published.
	await sidebar.getByRole("link", { name: "People settings" }).click();
	await expect(page.getByRole("button", { name: "Delete type" })).toBeDisabled();
	await expect(page.getByText(/Change the relations that link to it first: .*Projects › Owner/)).toBeVisible();
	await sidebar.getByRole("link", { name: "Risks settings" }).click();
	await expect(page.getByText("Its view “Risk register” goes too.")).toBeVisible();
	await page.getByRole("button", { name: "Delete type" }).click();
	await expect(sidebar.getByRole("link", { name: /^Risks/ })).toHaveCount(0);
	await expect(sidebar.getByRole("link", { name: "Risk register" })).toHaveCount(0);

	await bar.getByRole("button", { name: "Publish" }).click();
	const dialog = page.getByRole("dialog", { name: "Publish the draft" });
	await expect(dialog).toContainText("Added type Issue");
	await expect(dialog).toContainText("Deleted type Risk");
	await expect(dialog).toContainText("Reordered the groups");
	await expect(dialog).toContainText("Deleting Risks also deletes its 3 records.");
	await dialog.getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await bar.getByRole("button", { name: "Done" }).click();
	await expect(sidebar.locator("section[data-group] h2")).toHaveText(["Governance", "Team", "Delivery"]);
	await expect(sidebar.getByRole("link", { name: /^Issues 1$/ })).toBeVisible();
	expect(errors).toEqual([]);
});

test("a builder adds, changes and removes fields, and the table follows once it's published", async ({ page }) => {
	// A long walk through the builder: more than the usual time when the machine is busy.
	test.slow();
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const bar = page.getByRole("region", { name: "Draft" });
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "Tasks settings" }).click();
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Fields" }).click();
	const detail = page.locator(".ts-field-detail");
	const tab = (name: string) => detail.getByRole("tab", { name }).click();

	// A number with rules: its key follows its label while it's new.
	await page.getByRole("button", { name: "Add field" }).click();
	await page.getByRole("menuitem", { name: /^Number/ }).click();
	await detail.getByRole("textbox", { name: "Label" }).pressSequentially("Effort points");
	await expect(detail.getByRole("textbox", { name: "Label" })).toBeFocused();
	await expect(detail.getByRole("textbox", { name: "Label" })).toHaveValue("Effort points");
	await expect(page).toHaveURL(/field=effort_points/);
	await expect(detail.getByText("Key: effort_points. It follows the label until the field is published.")).toBeVisible();
	await tab("Validation");
	await detail.getByRole("textbox", { name: "Range: at least" }).fill("1");
	await detail.getByRole("textbox", { name: "Range: at most" }).fill("13");
	await detail.getByRole("switch", { name: "Whole numbers only" }).click();

	// A choice with coloured, valued choices.
	await page.getByRole("button", { name: "Add field" }).click();
	await page.getByRole("menuitem", { name: /^Choice/ }).click();
	await detail.getByRole("textbox", { name: "Label" }).fill("Size");
	await tab("Choices");
	await detail.getByRole("textbox", { name: "Add to choices" }).fill("S, M, L");
	await detail.getByRole("textbox", { name: "Add to choices" }).press("Enter");
	await detail.getByRole("button", { name: "Colour of L: standard" }).click();
	await page.getByRole("menuitem", { name: "Red" }).click();
	await detail.getByRole("switch", { name: "Each choice has a value" }).click();
	await detail.getByRole("textbox", { name: "Value of M" }).fill("2");
	// Required only for tasks still to do.
	await tab("Validation");
	await detail.getByRole("button", { name: "Add a condition" }).click();
	await detail.getByRole("combobox", { name: "Condition 1: field" }).selectOption({ label: "Status" });
	await expect(detail.getByText("It needs a value. It's ignored until it has one.")).toBeVisible();
	await detail.getByRole("group", { name: "Condition 1: value" }).getByRole("button", { name: "todo" }).click();
	await expect(detail.getByRole("group", { name: "Condition 1: value" }).getByRole("button", { name: "todo" })).toHaveAttribute("aria-pressed", "true");

	// A formula, written with field labels.
	await page.getByRole("button", { name: "Add field" }).click();
	await page.getByRole("menuitem", { name: /^Formula/ }).click();
	await detail.getByRole("textbox", { name: "Label" }).fill("Double estimate");
	await tab("Formula");
	const formula = detail.getByRole("textbox", { name: "Formula" });
	const status = detail.locator(".ts-fx-status");
	// An unknown field is underlined and explained.
	await formula.fill("[Estimat] * 2");
	await expect(status).toContainText("Estimat");
	await expect(detail.locator(".ts-fx-editor")).toHaveClass(/has-error/);
	// Typing [ suggests the type's fields.
	await formula.fill("");
	await formula.pressSequentially("[Est");
	await page.getByRole("option", { name: /Estimate \(h\)/ }).click();
	await formula.press("End");
	await formula.pressSequentially(" * 2");
	await expect(formula).toHaveText("[Estimate (h)] * 2");
	await expect(status).toHaveText("Gives a number.");
	await expect(detail.locator(".ts-fx-preview tr")).toHaveCount(5);
	// True and false both show in the preview (false isn't blank).
	await formula.fill("[Estimate (h)] > 1000");
	await expect(status).toHaveText("Gives true or false.");
	await expect(detail.locator(".ts-fx-preview tr").first().locator("td").nth(1)).toHaveText("No");
	await formula.fill("[Estimate (h)] * 2");
	await expect(status).toHaveText("Gives a number.");
	// The reference: fields and functions, searchable, inserted at the cursor.
	await detail.getByRole("searchbox", { name: "Search fields and functions" }).fill("round");
	await expect(detail.locator(".ts-fx-ref-item").first()).toContainText("round(number, places?)");
	await detail.getByRole("searchbox", { name: "Search fields and functions" }).fill("");

	// A published choice loses an option, and a published field goes: publishing says what that does.
	await page.locator('.ts-field-row[data-field="priority"]').click();
	await tab("Choices");
	await detail.getByRole("button", { name: "Remove Low" }).click();
	await page.locator('.ts-field-row[data-field="completed"]').click();
	await detail.getByRole("button", { name: "Delete field" }).click();
	await expect(page.locator('.ts-field-row[data-field="completed"]')).toHaveCount(0);

	await bar.getByRole("button", { name: "Publish" }).click();
	const dialog = page.getByRole("dialog", { name: "Publish the draft" });
	await expect(dialog).toContainText("Changed Tasks: added Effort points, Size and Double estimate; removed Completed; changed Priority");
	await expect(dialog).toContainText(/Removing Completed hides its values on \d+ tasks?\./);
	await expect(dialog).toContainText(/Priority: 2 tasks have a value that no longer fits\./);
	await dialog.getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await bar.getByRole("button", { name: "Done" }).click();

	// The table has the new columns, works out the formula, and checks the rules.
	await page.getByRole("link", { name: /^Tasks/ }).click();
	await expect(page.locator(".ts-table thead")).toContainText("Effort points");
	await expect(page.locator(".ts-table thead")).not.toContainText("Completed");
	await expect(cellOf(page, "Write the launch FAQ", "double_estimate")).toHaveText("6");
	await expect(cellOf(page, "Write the launch FAQ", "priority")).toContainText("isn't one of the options");
	await editInGrid(page);
	await cellOf(page, "Write the launch FAQ", "effort_points").click();
	await page.getByRole("textbox", { name: "Effort points" }).fill("20");
	await page.getByRole("textbox", { name: "Effort points" }).press("Enter");
	await expect(page.getByText("Must be between 1 and 13.")).toBeVisible();
	await expect(cellOf(page, "Write the launch FAQ", "effort_points")).toHaveText("");
	await expect(cellOf(page, "Write the launch FAQ", "size")).toContainText("Size is required when Status is any of todo.");
	await cellOf(page, "Write the launch FAQ", "size").click();
	await page.getByRole("combobox", { name: "Size" }).selectOption("M");
	await expect(cellOf(page, "Write the launch FAQ", "size")).toHaveText("M");
	expect(errors).toEqual([]);
});

test("a builder adds a relationship, which shows on both types and links records", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Risks");
	const bar = page.getByRole("region", { name: "Draft" });
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "Risks settings" }).click();
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Relationships" }).click();

	await page.getByRole("button", { name: "Add relationship" }).click();
	const dialog = page.getByRole("dialog", { name: "Add a relationship" });
	await expect(dialog.getByRole("button", { name: "Add relationship" })).toBeDisabled();
	// The tree: a whole group, then one of its types left out.
	const tree = dialog.getByRole("group", { name: "Links to" });
	await tree.getByRole("checkbox", { name: "Any Delivery record" }).check();
	await expect(tree.locator(".ts-tree-summary")).toHaveText("Links to Any Delivery records");
	await tree.getByRole("checkbox", { name: "Projects" }).uncheck();
	await expect(tree.locator(".ts-tree-summary")).toHaveText("Links to Milestones, Tasks");
	await expect(tree.getByRole("checkbox", { name: "Any Delivery record" })).toHaveAttribute("aria-checked", "mixed");
	await tree.getByRole("checkbox", { name: "Milestones" }).uncheck();
	await dialog.getByRole("group", { name: "Links to" }).getByRole("checkbox", { name: "Tasks" }).check();
	await dialog.getByRole("textbox", { name: "Relationship name" }).fill("Affects");
	await dialog.getByRole("textbox", { name: "Name on the other record" }).fill("Risks");
	await expect(dialog).toContainText(`A risk can link to several tasks through "Affects". On the other record it's listed as "Risks".`);
	await dialog.getByRole("button", { name: "Add relationship" }).click();

	// It opens on the new field; the Relationships tabs of both types show it.
	await expect(page).toHaveURL(/\/edit\/risks\/fields\?field=affects/);
	await expect(page.locator(".ts-field-detail h2")).toHaveText("Affects");
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Relationships" }).click();
	await expect(page.getByRole("region", { name: "Links from Risks" })).toContainText("Affects");
	await page.getByRole("link", { name: "Tasks settings" }).click();
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Relationships" }).click();
	await expect(page.getByRole("region", { name: "Links to Tasks" }).getByRole("button", { name: /Risk Affects/ })).toContainText("shown here as “Risks”");

	await bar.getByRole("button", { name: "Publish" }).click();
	await page.getByRole("dialog", { name: "Publish the draft" }).getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await bar.getByRole("button", { name: "Done" }).click();

	// A risk linked to a task: the task lists it under the relationship's other name.
	await page.getByRole("link", { name: /^Risks/ }).click();
	const risk = (await page.locator('.ts-table tbody td[data-col="name"]').first().innerText()).trim();
	await editInGrid(page);
	await cellOf(page, risk, "affects").click();
	await page.getByRole("dialog", { name: "Affects" }).getByRole("option", { name: "Load test the API" }).click();
	await page.keyboard.press("Escape");
	await expect(cellOf(page, risk, "affects")).toHaveText("Load test the API");
	await page.getByRole("link", { name: /^Tasks/ }).click();
	await openRecordPage(page, "Load test the API");
	await expect(page.getByRole("region", { name: "Links to here" })).toContainText("Risks");
	await expect(page.getByRole("region", { name: "Links to here" }).getByRole("link", { name: risk })).toBeVisible();
	expect(errors).toEqual([]);
});

test("the Display tab sets a type's subtitle, what its records sit inside, and hides empty fields", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const bar = page.getByRole("region", { name: "Draft" });
	const openTask = async () => {
		await page.getByRole("link", { name: /^Tasks/ }).click();
		await openRecordPage(page, "Load test the API");
		await expect(page.getByRole("heading", { name: "Load test the API", level: 1 })).toBeVisible();
	};

	// As the template has it: under its milestone, inside its project; its due date as the subtitle.
	await openTask();
	const path = page.locator(".ts-record-path");
	await expect(path.getByRole("link")).toHaveText(["Tasks", "Customer Portal", "Beta release"]);
	await expect(page.locator(".ts-record-subtitle")).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);

	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "Tasks settings" }).click();
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Display" }).click();
	await page.getByRole("button", { name: "Remove Milestone" }).click();
	await page.getByRole("combobox", { name: "Add to subtitle fields" }).selectOption("Priority");
	await page.getByRole("button", { name: "Move Priority up" }).click();
	await page.getByRole("switch", { name: "Hide empty fields" }).click();
	await bar.getByRole("button", { name: "Publish" }).click();
	await page.getByRole("dialog", { name: "Publish the draft" }).getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await bar.getByRole("button", { name: "Done" }).click();

	await openTask();
	await expect(path.getByRole("link")).toHaveText(["Tasks", "Customer Portal"]);
	await expect(page.locator(".ts-record-subtitle")).toHaveText(/^Medium · \d{2}\/\d{2}\/\d{4}$/);
	await expect(page.locator('.ts-slot[data-key="completed"]')).toHaveCount(0);
	await page.getByRole("button", { name: /^Show \d+ empty fields?$/ }).click();
	await expect(page.locator('.ts-slot[data-key="completed"]')).toBeVisible();
	expect(errors).toEqual([]);
});

test("the Layout tab arranges a type's record page: frames, columns, tabs and conditions", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	const bar = page.getByRole("region", { name: "Draft" });
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "Projects settings" }).click();
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Layout" }).click();
	const palette = page.getByRole("complementary", { name: "Add to the layout" });
	const canvas = page.getByRole("region", { name: "Layout", exact: true });
	const settings = page.getByRole("complementary", { name: "Selected part" });

	// One frame of every field, renamed, with a solid header.
	await page.locator(".ts-ld-toolbar").getByRole("button", { name: "Start from fields" }).click();
	await expect(palette.getByRole("heading", { name: /^Fields/ })).toContainText("all placed");
	await canvas.getByRole("group", { name: "Frame Project" }).click({ position: { x: 40, y: 12 } });
	await settings.getByRole("textbox", { name: "Caption" }).press("End");
	await settings.getByRole("textbox", { name: "Caption" }).pressSequentially(" overview");
	await settings.getByRole("radiogroup", { name: "Frame header" }).getByRole("radio", { name: "Solid" }).click();
	await expect(canvas.getByRole("group", { name: "Frame Project overview" })).toBeVisible();

	// Columns after it (nothing selected: at the end), and the description moved into the first (from its menu).
	await canvas.click({ position: { x: 4, y: 4 } });
	await expect(settings.getByRole("heading", { name: "Layout" })).toBeVisible();
	await palette.getByRole("button", { name: "Add 2 columns" }).click();
	await canvas.getByRole("button", { name: "Description: options" }).click();
	await page.getByRole("menuitem", { name: "Move to Column 1" }).click();
	await expect(canvas.getByRole("group", { name: "2 columns" }).getByRole("group", { name: "Description" })).toBeVisible();

	// Moved with the keyboard: Owner goes below Team.
	await canvas.getByRole("group", { name: "Owner" }).focus();
	await page.keyboard.press("Alt+ArrowDown");
	await expect(canvas.locator('[data-kind="frame"] .ts-ld-rows > [data-kind="field"] .ts-ld-label-text').first()).toHaveText("Team");

	// Tabs: the second renamed, shown only for high-priority projects, with the start date moved into it.
	await palette.getByRole("button", { name: "Add tabs" }).click();
	await canvas.getByRole("tab", { name: "Tab 2" }).click();
	await settings.getByRole("textbox", { name: "Tab caption" }).fill("Planning");
	await settings.getByRole("button", { name: "Show only when…" }).click();
	await settings.getByRole("combobox", { name: "Condition 1: field" }).selectOption({ label: "Priority" });
	await settings.getByRole("group", { name: "Condition 1: value" }).getByRole("button", { name: "High" }).click();
	await canvas.getByRole("button", { name: "Start: options" }).click();
	await page.getByRole("menuitem", { name: "Move to Tab “Planning”" }).click();
	await expect(canvas.getByRole("tab", { name: "Planning" })).toHaveAttribute("aria-selected", "true");
	await expect(canvas.getByRole("group", { name: "Start" })).toBeVisible();

	// The preview: as it will look, for a sample record.
	await page.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: "Record page" }).click();
	const preview = page.getByRole("region", { name: "Preview", exact: true });
	await page.getByRole("combobox", { name: "Sample record" }).selectOption({ label: "Data warehouse" });
	await expect(preview.getByRole("tab")).toHaveText(["Tab 1"]);
	await page.getByRole("combobox", { name: "Sample record" }).selectOption({ label: "Customer Portal" });
	await expect(preview.getByRole("tab")).toHaveText(["Tab 1", "Planning"]);

	await bar.getByRole("button", { name: "Publish" }).click();
	await page.getByRole("dialog", { name: "Publish the draft" }).getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await bar.getByRole("button", { name: "Done" }).click();

	// The record page follows it.
	await page.getByRole("link", { name: /^Projects/ }).click();
	await openRecordPage(page, "Customer Portal");
	await expect(page.getByRole("heading", { name: "Project overview" })).toBeVisible();
	await page.getByRole("tab", { name: "Planning" }).click();
	await expect(page.locator('.ts-slot[data-key="start"]')).toBeVisible();
	await expect(page.locator(".ts-form-cols .ts-slot[data-key='description']")).toBeVisible();
	expect(errors).toEqual([]);
});

test("the Layout tab's parts are dragged into place, and back onto the palette to remove them", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "Projects settings" }).click();
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Layout" }).click();
	const palette = page.getByRole("complementary", { name: "Add to the layout" });
	const canvas = page.getByRole("region", { name: "Layout", exact: true });
	const fields = canvas.locator('[data-kind="frame"] .ts-ld-rows > [data-kind="field"] .ts-ld-label-text');
	/** Press on one thing, move a little (to start dragging), then onto another and let go. */
	const drag = async (from: Locator, to: Locator, where: "top" | "bottom" | "left" = "top") => {
		await from.scrollIntoViewIfNeeded();
		const a = (await from.boundingBox())!;
		await page.mouse.move(a.x + 12, a.y + a.height / 2);
		await page.mouse.down();
		await page.mouse.move(a.x + 30, a.y + a.height / 2 + 12, { steps: 4 });
		await to.scrollIntoViewIfNeeded();
		const b = (await to.boundingBox())!;
		await page.mouse.move(where === "left" ? b.x + 4 : b.x + 40, where === "top" ? b.y + 6 : where === "left" ? b.y + b.height / 2 : b.y + b.height - 6, { steps: 8 });
		await page.mouse.up();
	};

	await page.locator(".ts-ld-toolbar").getByRole("button", { name: "Start from fields" }).click();
	// A property from the palette, dropped above Owner.
	await drag(palette.getByRole("button", { name: "Add Status" }), canvas.getByRole("group", { name: "Owner", exact: true }));
	await expect(fields).toHaveText(["Description", "Status", "Owner", "Team", "Priority", "Start", "Due", "Parent project"]);
	// A field moved to the top.
	await drag(canvas.getByRole("group", { name: "Due", exact: true }), canvas.getByRole("group", { name: "Description", exact: true }));
	await expect(fields.first()).toHaveText("Due");
	// Dragged back onto the palette: out of the layout.
	await drag(canvas.getByRole("group", { name: "Team", exact: true }), palette.getByRole("heading", { name: "Record", exact: true }));
	await expect(fields).not.toContainText(["Team"]);
	await expect(palette.getByRole("button", { name: "Add Team" })).toBeVisible();
	// A new frame from the palette, after the first, and the field dropped into it.
	await drag(palette.getByRole("button", { name: "Add frame" }), canvas.getByRole("group", { name: "Parent project", exact: true }), "bottom");
	await expect(canvas.locator('[data-kind="frame"]')).toHaveCount(2);
	await drag(palette.getByRole("button", { name: "Add Team" }), canvas.getByRole("group", { name: "Frame New frame" }).locator(".ts-ld-empty"));
	await expect(canvas.getByRole("group", { name: "Frame New frame" }).getByRole("group", { name: "Team" })).toBeVisible();
	// Tabs reordered by dragging one before the other.
	await canvas.click({ position: { x: 4, y: 4 } });
	await palette.getByRole("button", { name: "Add tabs" }).click();
	await drag(canvas.getByRole("tab", { name: "Tab 2" }), canvas.getByRole("tab", { name: "Tab 1" }), "left");
	await expect(canvas.getByRole("tab")).toHaveText(["Tab 2", "Tab 1"]);
	expect(errors).toEqual([]);
});

test("New opens a create dialog laid out by the type's layout, which asks for required fields", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const bar = page.getByRole("region", { name: "Draft" });
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "Tasks settings" }).click();
	const tabs = page.getByRole("navigation", { name: "Type settings" });

	// The estimate is required.
	await tabs.getByRole("link", { name: "Fields" }).click();
	await page.locator('.ts-field-row[data-field="estimate"]').click();
	await page.locator(".ts-field-detail").getByRole("tab", { name: "Validation" }).click();
	await page.locator(".ts-field-detail").getByRole("switch", { name: "Required" }).click();

	// A "Later" frame, left out of the create dialog, holding the estimate and the completed date.
	await tabs.getByRole("link", { name: "Layout" }).click();
	const palette = page.getByRole("complementary", { name: "Add to the layout" });
	const canvas = page.getByRole("region", { name: "Layout", exact: true });
	const settings = page.getByRole("complementary", { name: "Selected part" });
	await page.locator(".ts-ld-toolbar").getByRole("button", { name: "Start from fields" }).click();
	await canvas.click({ position: { x: 4, y: 4 } });
	await palette.getByRole("button", { name: "Add frame" }).click();
	await settings.getByRole("textbox", { name: "Caption" }).fill("Later");
	await settings.getByRole("switch", { name: "Show in the create dialog" }).click();
	await expect(canvas.getByRole("group", { name: "Frame Later" })).toContainText("Not when creating");
	for (const field of ["Estimate (h)", "Completed"]) {
		await canvas.getByRole("button", { name: `${field}: options` }).click();
		await page.getByRole("menuitem", { name: "Move to “Later”" }).click();
	}
	// The designer shows the dialog: the estimate asked for in a Required frame, the completed date left out.
	await page.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: "Create dialog" }).click();
	const preview = page.getByRole("region", { name: "Preview", exact: true });
	await expect(preview.getByRole("heading", { name: "Required" })).toBeVisible();
	await expect(preview.locator('.ts-slot[data-key="estimate"]')).toBeVisible();
	await expect(preview.locator('.ts-slot[data-key="completed"]')).toHaveCount(0);
	await expect(preview.getByRole("button", { name: "Create", exact: true })).toBeDisabled();

	await bar.getByRole("button", { name: "Publish" }).click();
	await page.getByRole("dialog", { name: "Publish the draft" }).getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await bar.getByRole("button", { name: "Done" }).click();

	// New task: Create waits for the estimate.
	await page.getByRole("link", { name: /^Tasks/ }).click();
	await page.getByRole("button", { name: "New task" }).click();
	const dialog = page.getByRole("dialog", { name: "New task" });
	await dialog.getByRole("textbox", { name: "Name" }).fill("Write release notes");
	await dialog.getByRole("button", { name: "Create", exact: true }).click();
	await expect(dialog.getByRole("alert")).toHaveText("Still needed: Estimate (h).");
	await dialog.getByRole("button", { name: /^Estimate \(h\): / }).click();
	await dialog.getByRole("textbox", { name: "Estimate (h)" }).fill("3");
	await dialog.getByRole("textbox", { name: "Estimate (h)" }).press("Enter");
	// What the dialog leaves out is a click away.
	await dialog.getByRole("button", { name: "Show 1 more field" }).click();
	await expect(dialog.locator('.ts-slot[data-key="completed"]')).toBeVisible();
	await dialog.getByRole("button", { name: "Create and open" }).click();
	await expect(page.getByRole("heading", { name: "Write release notes", level: 1 })).toBeVisible();
	await expect(page.locator('.ts-slot[data-key="estimate"]')).toContainText("3");

	// The table's quick add still makes one by name.
	await page.getByRole("link", { name: /^Tasks \d+$/ }).click();
	await page.getByRole("button", { name: "Add task by name" }).click();
	await page.getByRole("textbox", { name: "New task's name" }).fill("Plan the retro");
	await page.getByRole("textbox", { name: "New task's name" }).press("Enter");
	await expect(rowOf(page, "Plan the retro")).toBeVisible();
	expect(errors).toEqual([]);
});

test("parts of a layout are copied to other types, and saved as components to reuse", async ({ page, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	await page.getByRole("button", { name: "Edit app" }).click();
	const openLayout = async (plural: string) => {
		await page.getByRole("link", { name: `${plural} settings` }).click();
		await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Layout" }).click();
	};
	const palette = page.getByRole("complementary", { name: "Add to the layout" });
	const canvas = page.getByRole("region", { name: "Layout", exact: true });
	const settings = page.getByRole("complementary", { name: "Selected part" });
	const datesFields = canvas.getByRole("group", { name: "Frame Dates" }).locator('[data-kind="field"] .ts-ld-label-text');

	// On Projects: a "Dates" frame with the start and due dates.
	await openLayout("Projects");
	await page.locator(".ts-ld-toolbar").getByRole("button", { name: "Start from fields" }).click();
	await canvas.click({ position: { x: 4, y: 4 } });
	await palette.getByRole("button", { name: "Add frame" }).click();
	await settings.getByRole("textbox", { name: "Caption" }).fill("Dates");
	for (const field of ["Start", "Due"]) {
		await canvas.getByRole("button", { name: `${field}: options`, exact: true }).click();
		await page.getByRole("menuitem", { name: "Move to “Dates”" }).click();
	}
	await expect(datesFields).toHaveText(["Start", "Due"]);

	// Saved as a component of my own, and copied.
	await canvas.getByRole("button", { name: "Dates: options" }).click();
	await page.getByRole("menuitem", { name: "Save as component…" }).click();
	const save = page.getByRole("dialog", { name: "Save as component" });
	await expect(save.getByRole("textbox", { name: "Component name" })).toHaveValue("Dates");
	await save.getByRole("textbox", { name: "Component name" }).fill("Key dates");
	await save.getByRole("button", { name: "Save" }).click();
	await expect(palette.getByRole("button", { name: "Add Key dates" })).toBeVisible();
	await canvas.getByRole("button", { name: "Dates: options" }).click();
	await page.getByRole("menuitem", { name: "Copy", exact: true }).click();
	await expect(page.getByText("Copied: Frame “Dates” · 2 fields: Start, Due")).toBeVisible();

	// Pasted into Milestones, which has a due date but no start: the start is added with it.
	await openLayout("Milestones");
	await page.locator(".ts-ld-toolbar").getByRole("button", { name: "Paste" }).click();
	const ask = page.getByRole("dialog", { name: "Paste" });
	await expect(ask).toContainText("1 field isn't in Milestones: Start.");
	await ask.getByRole("button", { name: "Paste" }).click();
	await expect(datesFields).toHaveText(["Start", "Due"]);
	await expect(palette.getByRole("button", { name: "Start (placed)" })).toBeVisible();

	// The saved component on Tasks: its due date (already placed) moves into it; the start is left out.
	await openLayout("Tasks");
	await page.locator(".ts-ld-toolbar").getByRole("button", { name: "Start from fields" }).click();
	await canvas.click({ position: { x: 4, y: 4 } });
	await palette.getByRole("button", { name: "Add Key dates" }).click();
	const ask2 = page.getByRole("dialog", { name: "Paste" });
	await expect(ask2).toContainText("Due is already on this layout.");
	await ask2.getByRole("checkbox", { name: "Add it to Tasks" }).uncheck();
	await ask2.getByRole("button", { name: "Paste" }).click();
	await expect(datesFields).toHaveText(["Due"]);
	await expect(canvas.locator('[data-kind="field"][aria-label="Due"]')).toHaveCount(1);
	await expect(palette.getByRole("button", { name: /^(Add )?Start/ })).toHaveCount(0);
	expect(errors).toEqual([]);
});

test("discarding the draft goes back to what's published", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Basic CRM", "Contacts");
	const bar = page.getByRole("region", { name: "Draft" });
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "App settings" }).click();
	await page.getByRole("textbox", { name: "Name" }).fill("Sales");
	await expect(bar).toContainText("Saved");

	await bar.getByRole("button", { name: "Discard" }).click();
	await page.getByRole("dialog", { name: "Discard the draft?" }).getByRole("button", { name: "Discard" }).click();
	await expect(bar).toContainText("Editing draft · no changes");
	await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Basic CRM");
	await bar.getByRole("button", { name: "Done" }).click();
	await expect(page.getByRole("button", { name: "Edit app" })).not.toContainText("Draft");
	expect(errors).toEqual([]);
});
