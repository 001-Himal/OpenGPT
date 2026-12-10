import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Mirror tsconfig `@/*` paths so route handlers (which import via
      // `@/lib/...`) can be invoked directly in handler tests. process.cwd()
      // is the repo root for every npm/vitest invocation in this project.
      "@": process.cwd(),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "tests/e2e/**"],
  },
});
