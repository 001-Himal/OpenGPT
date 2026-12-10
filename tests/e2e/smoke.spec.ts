import { expect, test, type Page } from "@playwright/test";

/**
 * `/` is auth-gated since Task 7, so smoke tests mock a signed-in session
 * (same route mocks as shell.spec.ts) instead of hitting real auth/sync.
 */
async function mockSignedIn(page: Page): Promise<void> {
	await page.route("**/api/auth/get-session*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				user: {
					id: "u1",
					email: "himal@example.com",
					name: "Himal",
					emailVerified: true,
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				session: {
					id: "s1",
					userId: "u1",
					token: "test-token",
					expiresAt: new Date(Date.now() + 60_000).toISOString(),
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
					ipAddress: "127.0.0.1",
					userAgent: "playwright",
				},
			}),
		});
	});
	await page.route("**/api/sync/push*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ applied: [], conflicts: [] }),
		});
	});
	await page.route("**/api/sync/pull*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				conversations: [],
				messages: [],
				projects: [],
				settings: null,
				serverTime: Date.now(),
			}),
		});
	});
}

test("shell title contains HIMAL AI", async ({ page }) => {
	await mockSignedIn(page);
	await page.goto("/");
	await expect(page).toHaveTitle(/HIMAL AI/);
	await expect(
		page.getByRole("heading", { name: "HIMAL AI" }),
	).toBeVisible();
});

test("manifest is linked", async ({ page }) => {
	await mockSignedIn(page);
	await page.goto("/");
	const manifest = page.locator('link[rel="manifest"]');
	await expect(manifest).toHaveAttribute(
		"href",
		/manifest\.webmanifest$/,
	);
});
