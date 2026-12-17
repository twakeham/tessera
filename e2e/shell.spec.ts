import { expect, test, type Page } from "@playwright/test";

/** Collects uncaught page errors, so each test can check there were none. */
const watchErrors = (page: Page) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	return errors;
};

const signIn = async (page: Page, email = "dev@tessera.local", password = "tessera-dev") => {
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password").fill(password);
	await page.getByRole("button", { name: "Sign in" }).click();
};

test("the server and its database are up", async ({ request }) => {
	const res = await request.get("/api/health");
	expect(res.ok()).toBe(true);
	expect((await res.json()).database).toMatch(/^PostgreSQL \d+/);
});

test("signing in opens the workspace, and an app shows its types and records", async ({ page }) => {
	const errors = watchErrors(page);
	await page.goto("/");
	await expect(page).toHaveURL(/\/sign-in$/);

	await signIn(page, "dev@tessera.local", "wrong-password");
	await expect(page.getByRole("alert")).toBeVisible();

	await signIn(page);
	await expect(page.getByRole("heading", { name: "Dev's workspace" })).toBeVisible();
	await page.getByRole("link", { name: /Project delivery/ }).click();

	// It opens on the first type, with the sidebar listing every type by group, with counts.
	const sidebar = page.getByRole("navigation", { name: "Project delivery types" });
	await expect(sidebar.getByRole("heading", { name: "Delivery" })).toBeVisible();
	await expect(sidebar.getByRole("link", { name: /^People \d+$/ })).toHaveAttribute("aria-current", "page");
	await expect(page.getByRole("heading", { name: "People", level: 1 })).toBeVisible();

	await sidebar.getByRole("link", { name: /^Projects/ }).click();
	await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
	await expect(page.locator(".ts-record-list li").first()).toBeVisible();
	expect(errors).toEqual([]);
});

test("a page that needs signing in comes back after it", async ({ page }) => {
	const errors = watchErrors(page);
	await page.goto("/");
	await signIn(page);
	await page.getByRole("link", { name: /Project delivery/ }).click();
	await page.getByRole("link", { name: /^Risks/ }).click();
	const url = page.url();

	await page.getByRole("button", { name: "Account" }).click();
	await page.getByRole("menuitem", { name: "Sign out" }).click();
	await expect(page).toHaveURL(/\/sign-in/);

	await page.goto(url);
	await expect(page).toHaveURL(/\/sign-in\?next=/);
	await signIn(page);
	await expect(page).toHaveURL(url);
	await expect(page.getByRole("heading", { name: "Risks", level: 1 })).toBeVisible();
	expect(errors).toEqual([]);
});

test("a new account starts with an empty workspace and makes an app from a template", async ({ page }) => {
	const errors = watchErrors(page);
	await page.goto("/sign-in");
	await page.getByRole("link", { name: "Create an account" }).click();
	await page.getByLabel("Name").fill("Grace Hopper");
	await page.getByLabel("Email").fill(`grace-${Date.now()}@example.com`);
	await page.getByLabel("Password").fill("a-long-password");
	await page.getByRole("button", { name: "Create account" }).click();

	await expect(page.getByRole("heading", { name: "Grace's workspace" })).toBeVisible();
	await expect(page.getByText("No apps yet.")).toBeVisible();

	await page.getByRole("button", { name: /New app/ }).click();
	const dialog = page.getByRole("dialog", { name: "New app" });
	await dialog.getByRole("button", { name: /Basic CRM/ }).click();

	const sidebar = page.getByRole("navigation", { name: "Basic CRM types" });
	await expect(sidebar.getByRole("link", { name: /^Contacts 0$/ })).toBeVisible();
	await expect(page.getByRole("button", { name: "Switch app" })).toContainText("Basic CRM");

	await page.getByRole("button", { name: "Switch app" }).click();
	await page.getByRole("menuitem", { name: "All apps" }).click();
	await expect(page.getByRole("link", { name: /Basic CRM/ })).toContainText("0 records");
	expect(errors).toEqual([]);
});
