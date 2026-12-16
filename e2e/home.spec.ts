import { expect, test } from "@playwright/test";

test("the home page reaches the server and its database", async ({ page }) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.goto("/");
	await expect(page.getByRole("heading", { name: "Tessera" })).toBeVisible();
	await expect(page.locator(".ts-health")).toHaveText(/^Server is up\. PostgreSQL \d+/);
	expect(errors).toEqual([]);
});
