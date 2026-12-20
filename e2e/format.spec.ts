import { expect, test, type Page } from "@playwright/test";
import { freshApp, rowOf, watchErrors } from "./helpers";

/** A cell's own background (conditional formatting sets it inline). */
const fillOf = (page: Page, name: string, col: string) => rowOf(page, name).locator(`td[data-col="${col}"]`).evaluate((td) => (td as HTMLElement).style.background);

test("rules made in the Format panel highlight rows, add data bars, show as they're made, and edge board cards", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	const panel = page.getByRole("region", { name: "Format" });
	const openPanel = () => page.getByRole("button", { name: /^Format/ }).click();

	// A row highlight: rows where Priority is High get a red fill and bold text, shown while the rule is made.
	await openPanel();
	await expect(panel).toContainText("No formatting yet.");
	await panel.getByRole("button", { name: "Highlight" }).click();
	const dialog = page.getByRole("dialog", { name: "New format rule" });
	await dialog.getByRole("button", { name: "Add condition" }).click();
	await dialog.getByRole("combobox", { name: "Condition 1: field" }).selectOption({ label: "Priority" });
	await dialog.getByRole("group", { name: "Condition 1: value" }).getByRole("button", { name: "High" }).click();
	await dialog.getByRole("radiogroup", { name: "Fill" }).getByRole("radio", { name: "red" }).click();
	await dialog.getByRole("button", { name: "Bold" }).click();
	await expect(dialog).toContainText("Matches 4 rows shown now.");
	await expect.poll(() => fillOf(page, "Accessibility review", "name")).toContain("var(--color-red)");
	expect(await fillOf(page, "Write the launch FAQ", "name")).toBe("");
	await dialog.getByRole("button", { name: "Add rule" }).click();
	await expect(page.getByRole("button", { name: /^Format/ }).locator(".ts-btn-count")).toHaveText("1");

	// "Format cells when…" starts a rule on that column (cancelled: nothing changes).
	await page.getByRole("button", { name: "Due column menu" }).click();
	await page.getByRole("menuitem", { name: "Format cells when…" }).click();
	const cellRule = page.getByRole("dialog", { name: "New format rule" });
	await expect(cellRule.getByRole("combobox", { name: "Applies to" })).toHaveValue("due");
	await expect(cellRule.getByRole("combobox", { name: "Condition 1: field" })).toHaveValue("due");
	await cellRule.getByRole("button", { name: "Cancel" }).click();
	await expect(page.getByRole("button", { name: /^Format/ }).locator(".ts-btn-count")).toHaveText("1");

	// A data bar on Estimate.
	await openPanel();
	await panel.getByRole("button", { name: "Data bar" }).click();
	const barRule = page.getByRole("dialog", { name: "New format rule" });
	await expect(barRule.getByRole("combobox", { name: "Applies to" })).toHaveValue("estimate");
	await barRule.getByRole("button", { name: "Add rule" }).click();
	await expect(page.locator('.ts-table td[data-col="estimate"] .ts-cell-bar')).toHaveCount(11);

	// The panel lists them with what they match; switching one off, and deleting one.
	await openPanel();
	await expect(panel.getByRole("button", { name: "Edit rule 1: Row: red fill, bold" })).toContainText("When Priority");
	await expect(panel.locator(".ts-rule-count").first()).toHaveText("4 rows");
	await panel.getByRole("switch", { name: "Row: red fill, bold: on" }).click();
	await expect.poll(() => fillOf(page, "Accessibility review", "name")).toBe("");
	await panel.getByRole("switch", { name: "Row: red fill, bold: on" }).click();
	await expect.poll(() => fillOf(page, "Accessibility review", "name")).toContain("var(--color-red)");
	await panel.getByRole("button", { name: "Delete rule 2" }).click();
	await expect(page.locator(".ts-cell-bar")).toHaveCount(0);
	await page.keyboard.press("Escape");

	// Kept with the view; on the board, highlighted cards get an edge.
	await page.waitForTimeout(700);
	await page.reload();
	await expect.poll(() => fillOf(page, "Accessibility review", "name")).toContain("var(--color-red)");
	await page.getByRole("radio", { name: "Board" }).click();
	await expect(page.locator(".ts-card", { hasText: "Accessibility review" })).toHaveClass(/has-hl/);
	await expect(page.locator(".ts-card", { hasText: "Write the launch FAQ" })).not.toHaveClass(/has-hl/);
	expect(errors).toEqual([]);
});
