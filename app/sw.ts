import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry } from "serwist";
import { Serwist } from "serwist";

const precacheEntries = (
  self as unknown as { __SW_MANIFEST: Array<PrecacheEntry | string> }
).__SW_MANIFEST;

const serwist = new Serwist({
  // Single source of truth: the plugin-injected manifest already
  // contains `/` and `/manifest.webmanifest` (declared once in
  // `next.config.ts` with a content-hash revision). Add nothing here.
  precacheEntries,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache,
  fallbacks: {
    entries: [
      {
        url: "/",
        matcher: ({ request }) => request.destination === "document",
      },
    ],
  },
});

serwist.addEventListeners();
