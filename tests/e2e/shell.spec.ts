import { expect, test, type Page } from "@playwright/test";

const SAMPLE_CONVERSATION = {
	id: "conv-1",
	userId: "u1",
	title: "Sample conversation",
	projectId: null,
	providerId: "opencode",
	modelId: "big-pickle",
	systemInstruction: null,
	archivedAt: null,
	pinned: false,
	messageCount: 0,
	lastMessageAt: null,
	version: 1,
	createdAt: 1,
	updatedAt: 2,
	deletedAt: null,
};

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
				conversations: [SAMPLE_CONVERSATION],
				messages: [],
				projects: [],
				settings: null,
				serverTime: Date.now(),
			}),
		});
	});
}

async function mockSignedOut(page: Page): Promise<void> {
	await page.route("**/api/auth/get-session*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: "null",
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

test("desktop: sidebar with New chat and conversation, no redirect", async ({
	page,
}, testInfo) => {
	test.skip(testInfo.project.name !== "desktop-1280", "desktop only");
	await mockSignedIn(page);
	await page.goto("/");
	await expect(page.getByTestId("desktop-sidebar")).toBeVisible();
	await expect(
		page.getByRole("button", { name: /New chat/i }).first(),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: /Sample conversation/i }).first(),
	).toBeVisible();
	await expect(page).toHaveURL(/localhost:3000\/$/);
});

test("mobile: topbar menu opens drawer, no static sidebar, no h-scroll", async ({
	page,
}, testInfo) => {
	test.skip(testInfo.project.name !== "mobile-390", "mobile only");
	await mockSignedIn(page);
	await page.goto("/");
	await expect(
		page.getByRole("button", { name: "Open menu" }),
	).toBeVisible();
	await expect(page.getByTestId("desktop-sidebar")).toBeHidden();
	await page.getByRole("button", { name: "Open menu" }).tap();
	await expect(
		page.getByRole("button", { name: /Sample conversation/i }).first(),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: /New chat/i }).first(),
	).toBeVisible();
	const noHorizontalScroll = await page.evaluate(
		() =>
			document.documentElement.scrollWidth <= window.innerWidth &&
			document.body.scrollWidth <= window.innerWidth,
	);
	expect(noHorizontalScroll).toBe(true);
});

test("signed out: / redirects to /sign-in", async ({ page }) => {
	await mockSignedOut(page);
	await page.goto("/");
	await expect(page).toHaveURL(/\/sign-in$/);
	await expect(
		page.getByRole("heading", { name: /Sign in to HIMAL AI/i }),
	).toBeVisible();
});
