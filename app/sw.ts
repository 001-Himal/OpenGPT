import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry } from "serwist";
import { Serwist } from "serwist";

const precacheEntries = (
  self as unknown as { __SW_MANIFEST: Array<PrecacheEntry | string> }
).__SW_MANIFEST;

const serwist = new Serwist({
  precacheEntries: [
    ...precacheEntries,
    { url: "/", revision: "himal-ai-shell" },
    { url: "/manifest.webmanifest", revision: "himal-ai-shell" },
  ],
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
