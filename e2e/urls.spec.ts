import { expect, test } from "@playwright/test";
import { cellOf, freshApp, openRecordPage, watchErrors } from "./helpers";

test("addresses read as names: typed in, followed after a rename, and old ones still work", async ({ page }) => {
	const errors = watchErrors(page);
	await freshApp(page, "Project delivery", "Tasks");
	// /<workspace>/<app>/<type>
	await expect(page).toHaveURL(/^http:\/\/[^/]+\/tests-workspace(-\d+)?\/project-delivery\/tasks$/);
	const base = new URL(page.url()).pathname.replace(/\/tasks$/, "");

	// Typed in: a view, a record (by the code at its end, whatever the name before it), the builder.
	await page.goto(`${base}/tasks/task-board`);
	await expect(page.getByRole("navigation", { name: "Tasks views" }).getByRole("link", { name: "Task board" })).toHaveAttribute("aria-current", "page");
	await page.goto(`${base}/projects`);
	await openRecordPage(page, "Customer Portal");
	const record = new URL(page.url()).pathname;
	expect(record).toMatch(/\/projects\/customer-portal-[0-9a-z]{4,}$/);
	const code = record.split("-").pop()!;
	await page.goto(`${base}/projects/some-old-name-${code}`);
	await expect(page.getByRole("heading", { name: "Customer Portal", level: 1 })).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`/projects/customer-portal-${code}$`));
	await page.goto(`${base}/nowhere-at-all`);
	await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();

	// Renamed: the address follows.
	await page.goto(record);
	await page.getByRole("heading", { name: "Customer Portal", level: 1 }).getByRole("button").click();
	await page.getByRole("textbox", { name: "Name" }).fill("Self-service portal");
	await page.getByRole("textbox", { name: "Name" }).press("Enter");
	await expect(page).toHaveURL(new RegExp(`/projects/self-service-portal-${code}$`));

	// A new web address for the app: the old one still leads there.
	await page.getByRole("button", { name: "Edit app" }).click();
	await page.getByRole("link", { name: "App settings" }).click();
	await page.getByRole("textbox", { name: "Web address" }).fill("delivery");
	await page.getByRole("button", { name: "Save" }).click();
	await expect(page.getByText(/The web address is now/)).toBeVisible();
	await expect(page).toHaveURL(/\/delivery\/edit$/);
	await page.getByRole("region", { name: "Draft" }).getByRole("button", { name: "Done" }).click();
	await page.goto(`${base}/tasks`);
	await expect(page).toHaveURL(/\/delivery\/tasks$/);
	await expect(cellOf(page, "Write the launch FAQ", "name")).toBeVisible();
	expect(errors).toEqual([]);
});
