import { expect, test } from "@playwright/test";
import { freshApp, watchErrors } from "./helpers";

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
	await expect(page).toHaveURL(/\/edit\/g\/new_group$/);
	await page.getByRole("textbox", { name: "Name" }).fill("");
	await expect(bar.getByRole("button", { name: "1 problem" })).toBeVisible();
	await page.getByRole("textbox", { name: "Name" }).fill("Admin");
	await expect(page).toHaveURL(/\/edit\/g\/admin$/);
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
	await expect(page.getByText("Published version 2.")).toBeVisible();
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
