import { expect, test } from "@playwright/test";

test("production service worker registers, activates, controls and precaches the shell", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/HIMAL AI/);

  // A registration for /sw.js reaches the activated state.
  // (expect.poll re-invokes the async evaluate; an async
  // waitForFunction predicate would resolve on its pending promise.)
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          const registrations =
            await navigator.serviceWorker.getRegistrations();
          const registration = registrations.find(
            (entry) =>
              entry.active !== null &&
              new URL(entry.active.scriptURL).pathname === "/sw.js",
          );
          return registration?.active?.state ?? null;
        }),
      { timeout: 30_000 },
    )
    .toBe("activated");

  // After activation (clientsClaim) + reload the page is SW-controlled.
  await page.reload();
  await page.waitForFunction(
    () => navigator.serviceWorker.controller !== null,
    undefined,
    { timeout: 20_000 },
  );

  // The shell document and the manifest are in the precache.
  const precached = await page.evaluate(async () => {
    const pathnames: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        pathnames.push(new URL(request.url).pathname);
      }
    }
    return ["/", "/manifest.webmanifest"].map((path) =>
      pathnames.includes(path),
    );
  });
  expect(precached).toEqual([true, true]);
});
