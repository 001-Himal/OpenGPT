# HIMAL AI / OpenGPT

**Your AI. Your memory. Your conversations.**

A personal ChatGPT alternative: ChatGPT-Web-style on desktop, ChatGPT-app-style on mobile (installable PWA), interchangeable free-tier model providers, and conversations/projects/memory synced across laptop + phone (Neon cloud source of truth + on-device IndexedDB cache) — all on a strict $0 free-tier budget.

## Docs

| Doc | What |
|---|---|
| [`prd.md`](prd.md) | Product requirements: 12 systems, data models, provider abstraction, rich-UI block protocol, privacy, phase gates, open questions |
| [`docs/superpowers/specs/2026-12-10-himal-ai-design.md`](docs/superpowers/specs/2026-12-10-himal-ai-design.md) | Design spec: approaches considered, locked decisions |
| [`docs/superpowers/plans/2026-12-10-himal-ai-phase-1-foundation.md`](docs/superpowers/plans/2026-12-10-himal-ai-phase-1-foundation.md) | Phase 1 implementation plan (9 tasks, TDD steps) |
| [`docs/superpowers/plans/2026-12-10-himal-ai-roadmap.md`](docs/superpowers/plans/2026-12-10-himal-ai-roadmap.md) | Phase 2–4 roadmap outline (projects/files/import → brain/web/tools → voice/local/Tauri) |

## Stack (Phase 1)

Next.js + React + TypeScript · Tailwind CSS · shadcn/ui + Radix · Neon Postgres + Drizzle · Better Auth · Dexie/IndexedDB cache · Vercel AI SDK · Cloudflare R2 · Zod · Serwist PWA · Vitest + Playwright — hosted on Vercel Hobby ($0)

## Status

📐 **Docs/planning only** — no app code yet. Next: owner reviews PRD §17 open questions, approves design spec, picks execution mode (subagent-driven vs native), then Phase 1 Task 1 starts.
