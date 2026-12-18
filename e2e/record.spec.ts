import { expect, test } from "@playwright/test";
import { cellOf, freshApp, rowOf, watchErrors } from "./helpers";

test("a record opens on its own page, is edited there, and shows its links both ways", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");

	await rowOf(page, "Load test the API").hover();
	await page.getByRole("link", { name: "Open Load test the API" }).click();
	await expect(page).toHaveURL(/\/r\/rec_/);
	await expect(page.getByRole("heading", { name: "Load test the API", level: 1 })).toBeVisible();
	const recordUrl = page.url();

	// Edited on the form, with the table's editors.
	await page.getByRole("button", { name: /^Estimate \(h\):/ }).click();
	await page.getByRole("textbox", { name: "Estimate (h)" }).fill("21");
	await page.getByRole("textbox", { name: "Estimate (h)" }).press("Enter");
	await expect(page.getByRole("button", { name: "Estimate (h): 21" })).toBeVisible();

	// Renamed from its title.
	await page.getByRole("heading", { level: 1 }).getByRole("button").click();
	await page.getByRole("textbox", { name: "Name" }).fill("Load test the public API");
	await page.getByRole("textbox", { name: "Name" }).press("Enter");
	await expect(page.getByRole("heading", { name: "Load test the public API", level: 1 })).toBeVisible();

	// What it links to; the project it's in lists it among the records linking there.
	const out = page.getByRole("region", { name: "Linked from here" });
	await expect(out.getByRole("link", { name: "Customer Portal" })).toBeVisible();
	await out.getByRole("link", { name: "Customer Portal" }).click();
	await expect(page.getByRole("heading", { name: "Customer Portal", level: 1 })).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Project delivery types" }).getByRole("link", { name: /^Projects/ })).toHaveClass(/is-active/);
	await expect(page.getByRole("region", { name: "Links to here" }).getByText("Tasks")).toBeVisible();
	await expect(page.getByRole("region", { name: "Links to here" }).getByRole("link", { name: "Load test the public API" })).toBeVisible();

	// Back in the table, the changes are there.
	await page.goto(recordUrl);
	await page.getByRole("link", { name: "Tasks", exact: true }).first().click();
	await expect(cellOf(page, "Load test the public API", "estimate")).toHaveText("21");
	expect(errors).toEqual([]);
});

test("deleting from the record page goes back to the table, with Undo", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Risks");
	const first = (await page.locator('.ts-table tbody td[data-col="name"]').first().innerText()).trim();
	await rowOf(page, first).hover();
	await page.getByRole("link", { name: `Open ${first}` }).click();
	await expect(page.getByRole("heading", { name: first, level: 1 })).toBeVisible();

	await page.getByRole("button", { name: "Record actions" }).click();
	await page.getByRole("menuitem", { name: "Delete" }).click();
	await expect(page.getByRole("heading", { name: "Risks", level: 1 })).toBeVisible();
	await expect(rowOf(page, first)).toHaveCount(0);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(rowOf(page, first)).toHaveCount(1);
	expect(errors).toEqual([]);
});

test("a form's tabs, frames and conditions come from the type's layout", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "TTRPG campaign", "Sessions");
	await page.getByRole("button", { name: "Add session by name" }).click();
	await page.getByRole("textbox", { name: "New session's name" }).fill("The sunken keep");
	await page.getByRole("textbox", { name: "New session's name" }).press("Enter");
	await rowOf(page, "The sunken keep").hover();
	await page.getByRole("link", { name: "Open The sunken keep" }).click();

	// The Recap tab shows only once the session has been played.
	const tabs = page.getByRole("tablist");
	await expect(tabs.getByRole("tab")).toHaveText(["Session", "Who and where"]);
	await page.getByRole("button", { name: /^Status:/ }).click();
	await page.getByRole("combobox", { name: "Status" }).selectOption("played");
	await expect(tabs.getByRole("tab")).toHaveText(["Session", "Who and where", "Recap"]);

	await tabs.getByRole("tab", { name: "Who and where" }).click();
	await expect(page.getByRole("tabpanel").getByText("Party present", { exact: true })).toBeVisible();
	expect(errors).toEqual([]);
});
