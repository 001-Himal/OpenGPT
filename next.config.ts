import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

/**
 * Single precache source of truth: the Serwist plugin's injected
 * `__SW_MANIFEST` (see `app/sw.ts`, which spreads it and adds nothing).
 * The `/` document and the web manifest are not emitted by the plugin
 * itself, so they are declared once here as `additionalPrecacheEntries`.
 * Their revision is a content hash of the shell sources (`app/`,
 * `public/` minus generated SW output, `components/`, `lib/` when
 * present), so any shell change produces a new revision and the
 * precached shell refreshes on the next deploy instead of going stale.
 */
function contentRevision(dirs: string[]): string {
  const hash = createHash("md5");
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir).sort()) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (entry !== "sw.js" && entry !== "sw.js.map") {
        hash.update(full);
        hash.update(readFileSync(full));
      }
    }
  };
  for (const dir of dirs) {
    if (existsSync(dir)) walk(dir);
  }
  return hash.digest("hex");
}

const shellRevision = contentRevision(["app", "public", "components", "lib"]);

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  additionalPrecacheEntries: [
    { url: "/", revision: shellRevision },
    { url: "/manifest.webmanifest", revision: shellRevision },
  ],
});

const nextConfig: NextConfig = {};

export default withSerwist(nextConfig);
