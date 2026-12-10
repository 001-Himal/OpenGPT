import { defineConfig } from "@playwright/test";

/**
 * Production PWA check: builds (`npm run build`) then serves the
 * production build (`npm start`) — the dev server disables the SW,
 * so registration/control can only be proven against this server.
 * Run with: npx playwright test -c playwright.prod.config.ts
 */
export default defineConfig({
  testDir: "./tests/e2e-prod",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: "npm run build && npm start",
    url: "http://localhost:3000",
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
