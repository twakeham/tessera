import { expect, type Page } from "@playwright/test";

/** Signs up a new account (its own workspace, so a test can change its data freely) and installs `pack`, opening `type`. */
export async function freshApp(page: Page, pack: string, type: string) {
	await page.goto("/sign-up");
	await page.getByLabel("Name").fill("Test User");
	await page.getByLabel("Email").fill(`test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`);
	await page.getByLabel("Password").fill("a-long-password");
	await page.getByRole("button", { name: "Create account" }).click();
	await page.getByRole("button", { name: /New app/ }).click();
	await page.getByRole("dialog", { name: "New app" }).getByRole("button", { name: new RegExp(pack) }).click();
	// A type's link ends with its record count (its views' links don't).
	await page.getByRole("navigation", { name: `${pack} types` }).getByRole("link", { name: new RegExp(`^${type} \\d+$`) }).click();
	await expect(page.getByRole("heading", { name: type, level: 1 })).toBeVisible();
}

/** Collects uncaught page errors, so a test can check there were none. */
export function watchErrors(page: Page): string[] {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	return errors;
}

export const rowOf = (page: Page, name: string) => page.locator(".ts-table tbody tr", { hasText: name });
export const cellOf = (page: Page, name: string, col: string) => rowOf(page, name).locator(`td[data-col="${col}"]`);

/** Turns on "Edit in grid", so the table's cells edit when clicked. */
export async function editInGrid(page: Page) {
	const sw = page.getByRole("switch", { name: "Edit in grid" });
	await sw.click();
	await expect(sw).toHaveAttribute("aria-checked", "true");
}

/** Opens a record on its own page from a table: its name opens the record dialog, then "Open as a page". */
export async function openRecordPage(page: Page, name: string) {
	await cellOf(page, name, "name").getByRole("link", { name, exact: true }).click();
	await page.getByRole("dialog", { name }).getByRole("button", { name: "Open as a page" }).click();
	await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}


/** The app's id, from the page's readable address ("/<workspace>/<app>/…"). */
export async function appIdOf(page: Page): Promise<string> {
	const [ws, app] = new URL(page.url()).pathname.split("/").slice(1);
	return page.evaluate(async ([ws, app]) => ((await (await fetch(`/api/resolve?ws=${ws}&app=${app}`)).json()) as { app: { id: string } }).app.id, [ws, app]);
}