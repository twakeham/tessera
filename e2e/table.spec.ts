import { expect, test, type Page } from "@playwright/test";

/** A fresh account with Project delivery installed (its own data, so tests can change it freely), open on `type`. */
async function freshApp(page: Page, type: string) {
	await page.goto("/sign-up");
	await page.getByLabel("Name").fill("Table Tester");
	await page.getByLabel("Email").fill(`table-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`);
	await page.getByLabel("Password").fill("a-long-password");
	await page.getByRole("button", { name: "Create account" }).click();
	await page.getByRole("button", { name: /New app/ }).click();
	await page.getByRole("dialog", { name: "New app" }).getByRole("button", { name: /Project delivery/ }).click();
	await page.getByRole("navigation", { name: "Project delivery types" }).getByRole("link", { name: new RegExp(`^${type}`) }).click();
	await expect(page.getByRole("heading", { name: type, level: 1 })).toBeVisible();
}

const rowOf = (page: Page, name: string) => page.locator(".ts-table tbody tr", { hasText: name });
const cellOf = (page: Page, name: string, col: string) => rowOf(page, name).locator(`td[data-col="${col}"]`);

test("cells are edited in place, checked, and saved", async ({ page }) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await freshApp(page, "Tasks");

	// A number: what can't be read is shown and not saved; what can is.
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
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await freshApp(page, "Milestones");
	const names = () => page.locator('.ts-table tbody td[data-col="name"]').allInnerTexts();

	// Sorted by name to start with; a header click sorts by that column, a second reverses it.
	const byName = await names();
	expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b)));
	await page.getByRole("button", { name: "Name" }).click();
	await expect.poll(names).toEqual([...byName].reverse());

	await page.getByRole("searchbox", { name: "Search milestones" }).fill("release");
	await expect.poll(names).toEqual(byName.filter((n) => /release/i.test(n)).reverse());
	await page.getByRole("searchbox", { name: "Search milestones" }).fill("");

	// A new milestone needs a project: the table says so under the cell until it has one.
	await page.getByRole("button", { name: "New milestone" }).click();
	await page.getByRole("textbox", { name: "New milestone's name" }).fill("Go-live review");
	await page.getByRole("textbox", { name: "New milestone's name" }).press("Enter");
	await expect(cellOf(page, "Go-live review", "project")).toContainText("Project is required.");
	await expect(page.getByRole("link", { name: /^Milestones 5$/ })).toBeVisible();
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
