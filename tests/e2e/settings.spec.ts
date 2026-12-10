import { expect, test, type Page } from "@playwright/test";

/**
 * Task 10 light e2e: scripted session/settings/models/sync mocks (shell
 * harness pattern). Asserts the Privacy disclosure is visible on arrival
 * and the Data tab exposes Export JSON + the danger-zone delete — with
 * no key/password inputs anywhere on the page.
 */
async function setupMocks(page: Page): Promise<void> {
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
	await page.route("**/api/models*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				providers: [
					{
						id: "openrouter",
						name: "OpenRouter",
						kind: "openai-compatible",
						configured: true,
						envKey: "OPENROUTER_API_KEY",
					},
					{
						id: "deepseek",
						name: "DeepSeek",
						kind: "openai-compatible",
						configured: false,
						envKey: "DEEPSEEK_API_KEY",
					},
				],
				models: [],
			}),
		});
	});
	await page.route("**/api/settings*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				id: "u1",
				theme: "system",
				customInstructions: null,
				enterToSend: true,
				defaultProviderId: null,
				defaultModelId: null,
				paidModelsEnabled: false,
				version: 0,
				createdAt: 0,
				updatedAt: 0,
				deletedAt: null,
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

test("settings: privacy disclosure visible on arrival; Data tab has Export JSON + Delete all", async ({
	page,
}) => {
	await setupMocks(page);
	await page.goto("/settings");

	// Privacy tab content is the landing view.
	await expect(
		page.getByText(/sent to the AI provider/),
	).toBeVisible({ timeout: 20_000 });
	await expect(page.getByText(/\$0|free-tier|Hobby/).first()).toBeVisible();

	// No key inputs anywhere in settings.
	await expect(page.locator('input[type="password"]')).toHaveCount(0);

	await page.getByRole("tab", { name: /Data/ }).click();
	await expect(
		page.getByRole("button", { name: /Export JSON/ }),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: /Export Markdown/ }),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: /Delete all my data/ }),
	).toBeVisible();
	await expect(page.locator('input[type="password"]')).toHaveCount(0);
});
