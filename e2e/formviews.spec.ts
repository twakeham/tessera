import { expect, test } from "@playwright/test";
import { cellOf, freshApp, openRecordPage, rowOf, watchErrors } from "./helpers";

test("a View part on a form shows the records linked to the one it's on; people keep their own version", async ({ page }) => {
	test.slow();
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Projects");
	const bar = page.getByRole("region", { name: "Draft" });
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "Projects settings" }).click();
	await page.getByRole("navigation", { name: "Type settings" }).getByRole("link", { name: "Layout" }).click();
	const palette = page.getByRole("complementary", { name: "Add to the layout" });
	const canvas = page.getByRole("region", { name: "Layout", exact: true });
	const settings = page.getByRole("complementary", { name: "Selected part" });

	// Added from the palette: the tasks whose project is this one.
	await page.locator(".ts-ld-toolbar").getByRole("button", { name: "Start from fields" }).click();
	await canvas.click({ position: { x: 4, y: 4 } });
	await palette.getByRole("button", { name: "Add view" }).click();
	const add = page.getByRole("dialog", { name: "Add a view" });
	await add.getByRole("radio", { name: "Tasks whose Project is this record" }).check();
	await add.getByRole("button", { name: "Add view" }).click();
	const part = canvas.getByRole("group", { name: "View Tasks" });
	await expect(part).toContainText("Tasks · Project links to any of this record");
	await expect(settings.getByRole("heading", { name: "Tasks" })).toBeVisible();

	// Set up: shown on the sample record. Its filter uses this record, and can use this record's values.
	await settings.getByRole("button", { name: "Set up the view…" }).click();
	const setup = page.getByRole("dialog", { name: "Set up “Tasks”" });
	await expect(setup.locator(".ts-table tbody tr[data-id]").first()).toBeVisible();
	await setup.getByRole("button", { name: /^Filter/ }).click();
	const filter = setup.getByRole("region", { name: "Filter" });
	await expect(filter.getByRole("group", { name: "Condition 1" })).toContainText("This record");
	await filter.getByRole("button", { name: "Add condition" }).click();
	await filter.getByRole("combobox", { name: "Condition 2: field" }).selectOption({ label: "Due" });
	await filter.getByRole("combobox", { name: "Condition 2: test" }).selectOption({ label: "is on or before" });
	await filter.getByRole("combobox", { name: "Condition 2: value: this record's" }).selectOption({ label: "Due" });
	await expect(filter.getByRole("group", { name: "Condition 2" })).toContainText("This record's Due");
	await expect(filter.locator(".ts-when-issue")).toHaveCount(0);
	await filter.getByRole("button", { name: "Remove condition 2" }).click();
	await setup.getByRole("button", { name: /^Sort/ }).click();
	await setup.getByRole("button", { name: "Done" }).click();
	await settings.getByRole("radiogroup", { name: "Height" }).getByRole("radio", { name: "Short" }).click();

	await bar.getByRole("button", { name: "Publish" }).click();
	await page.getByRole("dialog", { name: "Publish the draft" }).getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Published version 2.")).toBeVisible({ timeout: 15_000 });
	await bar.getByRole("button", { name: "Done" }).click();

	// On a project's page: its tasks only.
	await page.getByRole("navigation", { name: "Project delivery types" }).getByRole("link", { name: /^Projects \d+$/ }).click();
	await openRecordPage(page, "Customer Portal");
	const view = page.getByRole("region", { name: "Tasks" });
	// It's drawn once it's scrolled into sight.
	await view.scrollIntoViewIfNeeded();
	await expect(view.locator(".ts-table tbody tr[data-id]").first()).toBeVisible();
	const names = () => view.locator('.ts-table tbody td[data-col="name"]').allInnerTexts();
	const portal = await names();
	expect(portal).toContain("Write the launch FAQ");
	expect(portal).not.toContain("Choose the app framework");

	// Added by name: linked to this project.
	await view.getByRole("button", { name: "Add task by name" }).click();
	await view.getByRole("textbox", { name: "New task's name" }).fill("Plan the portal demo");
	await view.getByRole("textbox", { name: "New task's name" }).press("Enter");
	await expect(view.locator(".ts-table tbody tr", { hasText: "Plan the portal demo" })).toBeVisible();

	// A change is kept for me, then saved as my version: it stays after a reload.
	await view.getByRole("radiogroup", { name: "Layout" }).getByRole("radio", { name: "Board" }).click();
	await expect(view.getByText("Modified")).toBeVisible();
	await view.getByRole("button", { name: "tasks view actions" }).click();
	await page.getByRole("menuitem", { name: "Save as my version" }).click();
	await expect(view.getByText("Your version")).toBeVisible();
	await expect(view.locator(".ts-bucket").first()).toBeVisible();
	await page.reload();
	await page.getByRole("region", { name: "Tasks" }).scrollIntoViewIfNeeded();
	await expect(page.getByRole("region", { name: "Tasks" }).locator(".ts-bucket").first()).toBeVisible();

	// Back to the form's.
	await page.getByRole("region", { name: "Tasks" }).getByRole("button", { name: "tasks view actions" }).click();
	await page.getByRole("menuitem", { name: "Go back to the form's version" }).click();
	await expect(page.getByRole("region", { name: "Tasks" }).locator(".ts-table")).toBeVisible();

	// Another project shows its own tasks; the new one is on Customer Portal.
	await page.getByRole("navigation", { name: "Project delivery types" }).getByRole("link", { name: /^Projects \d+$/ }).click();
	await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
	// In the record dialog too (narrower than its table), the view stays in the form's column, beside the links.
	await page.setViewportSize({ width: 900, height: 720 });
	await rowOf(page, "Data warehouse").getByRole("link", { name: "Data warehouse", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "Data warehouse" });
	await dialog.getByRole("region", { name: "Tasks" }).scrollIntoViewIfNeeded();
	await expect(dialog.getByRole("region", { name: "Tasks" }).locator(".ts-table")).toBeVisible();
	const embed = (await dialog.locator(".ts-embed .ts-table-wrap").boundingBox())!;
	const links = (await dialog.getByRole("complementary", { name: "Links" }).boundingBox())!;
	expect(embed.x + embed.width).toBeLessThanOrEqual(links.x);
	await dialog.getByRole("button", { name: "Open as a page" }).click();
	await page.setViewportSize({ width: 1280, height: 720 });
	await expect(page.getByRole("heading", { name: "Data warehouse", level: 1 })).toBeVisible();
	await page.getByRole("region", { name: "Tasks" }).scrollIntoViewIfNeeded();
	await expect(page.getByRole("region", { name: "Tasks" }).locator(".ts-table")).toBeVisible();
	const other = await page.getByRole("region", { name: "Tasks" }).locator('.ts-table tbody td[data-col="name"]').allInnerTexts();
	expect(other).not.toContain("Plan the portal demo");
	expect(other).not.toContain("Write the launch FAQ");
	await page.getByRole("link", { name: /^Tasks \d+$/ }).click();
	await expect(cellOf(page, "Plan the portal demo", "project")).toHaveText("Customer Portal");
	await expect(rowOf(page, "Plan the portal demo")).toBeVisible();
	expect(errors).toEqual([]);
});
