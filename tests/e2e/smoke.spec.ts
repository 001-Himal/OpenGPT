import { expect, test } from "@playwright/test";

test("shell title contains HIMAL AI", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/HIMAL AI/);
  await expect(
    page.getByRole("heading", { name: "HIMAL AI" }),
  ).toBeVisible();
});

test("manifest is linked", async ({ page }) => {
  await page.goto("/");
  const manifest = page.locator('link[rel="manifest"]');
  await expect(manifest).toHaveAttribute(
    "href",
    /manifest\.webmanifest$/,
  );
});
