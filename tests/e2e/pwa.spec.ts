import { expect, test } from "@playwright/test";

/**
 * Task 11 PWA polish (dev projects): the web manifest is linked from the
 * page and carries the required install fields/icons. (Service-worker
 * registration/control is a production-only behavior — see
 * tests/e2e-prod/pwa-prod.spec.ts.)
 */

test("manifest is linked from the page with required fields and icons", async ({
	page,
}) => {
	await page.goto("/");

	const link = page.locator('link[rel="manifest"]');
	await expect(link).toHaveCount(1);
	const href = await link.getAttribute("href");
	expect(href).toContain("manifest.webmanifest");

	const res = await page.request.get("/manifest.webmanifest");
	expect(res.ok()).toBeTruthy();
	const manifest = (await res.json()) as {
		name?: string;
		short_name?: string;
		display?: string;
		theme_color?: string;
		background_color?: string;
		icons?: { src?: string; sizes?: string; purpose?: string }[];
	};

	expect(manifest.name).toBe("HIMAL AI");
	expect(manifest.short_name).toBe("HIMAL");
	expect(manifest.display).toBe("standalone");

	const sizes = (manifest.icons ?? []).map((icon) => icon.sizes);
	expect(sizes).toContain("192x192");
	expect(sizes).toContain("512x512");
	expect(
		(manifest.icons ?? []).some((icon) =>
			(icon.purpose ?? "").includes("maskable"),
		),
	).toBe(true);
	// Colors match the globals.css tokens (light --background #ffffff,
	// dark --background/foreground #0a0a0a).
	expect(manifest.background_color).toBe("#ffffff");
	expect(manifest.theme_color).toBe("#0a0a0a");
});
