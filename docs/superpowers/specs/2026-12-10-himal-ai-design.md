# HIMAL AI — Design Spec

> **For builder-check:** read this with `prd.md` (requirements). This doc records intent, approaches considered, and locked decisions so a builder can plan without re-asking the owner. Open questions live in `prd.md` §17; assumptions below are labelled `ASSUMPTION:`.

**Date:** 2026-12-10 · **Status:** draft awaiting owner approval · **Project size:** full project (4 phases; Phase 1 = first sub-project)

## Intent & why

Himal wants the ChatGPT experience (web on desktop, app on phone) without OpenAI subscription, model lock-in, memory limits, or cloud-stored history. The product is a **personal, local-first AI environment**: chats/files/memory on his device, intelligence from interchangeable providers. Existing ChatGPT history should eventually seed the personal brain.

## Goals / Non-goals / Anti-goals

See `prd.md` §1 (normative). Summary: Phase 1 succeeds when Himal daily-drives it for chat/coding/writing on laptop + installed phone PWA with ≥2 providers. Failure = lock-in, silent data egress, token blow-up, or a pretty sidebar with no reliable chat.

## Constraints

- Dell G15, 8 GB RAM → lean dev stack, no Docker/multi-service P1, no in-browser LLM.
- Hybrid (v0.2): Neon is system of record; IndexedDB is cache/outbox on each device. Vercel serves app+API; laptop is a client. Strict $0 budget (`prd.md` §4.2) — free tiers only, no paid fallback, no background AI calls.
- One responsive codebase; mobile is a distinct app-style layout, not a shrunk sidebar (`prd.md` §2 breakpoints locked).
- Models emit typed blocks only; no arbitrary HTML/JS execution (`prd.md` §9).

## Approaches considered

| # | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | **Next.js + TS + Tailwind + shadcn/ui + Neon/Drizzle + Better Auth + Dexie cache + AI SDK + Serwist PWA on Vercel** (chosen, v0.2) | Neon = source of truth, IndexedDB = fast/offline cache; keys server-side; free tiers cover personal use | ✅ **Picked** — laptop↔phone continuity; $0 budget (§Decisions 5–8). v0.1 localhost-only variant rejected: phone can't see laptop IndexedDB |
| A′ | v0.1 localhost-only (IndexedDB system of record) | Zero hosting; but per-device silos, no phone continuity | ❌ Superseded 2026-12-10 by owner decision |
| B | Vite SPA + Express sidecar | Lighter dev server; but two deployables, CORS/key-proxy plumbing, lost SSR shell for PWA | ❌ Rejected — more moving parts for the same result |
| C | Tauri desktop first (+ SQLite) | Best local storage/filesystem; but no phone PWA story, delays mobile | ❌ Deferred to Phase 4 — web/PWA is the form factor asked for first |
| D | Separate mobile app (React Native/Flutter) | True native feel; double codebase for a solo builder | ❌ Rejected — PWA requested explicitly |

**Owner decision (2026-12-10, from brief):** Approach A. Mobile = ChatGPT-app-style responsive layout inside the PWA, desktop = ChatGPT-Web-style at ≥1024px.

## Locked decisions

1. **Stack:** `prd.md` §5 verbatim (Next.js App Router, React 19, TS strict, Tailwind v4, shadcn/ui+Radix vendored, Dexie, Zustand, Vercel AI SDK, Zod, Vitest+Playwright, Serwist).
2. **Provider abstraction:** one OpenAI-compatible adapter (OpenRouter/DeepSeek/custom base URLs) behind `ProviderAdapter` (`prd.md` §8); capability profiles gate UI features. `ASSUMPTION:` OpenCode ships as a stub adapter until its API surface is confirmed (owner Q1).
3. **Persistence:** IndexedDB/Dexie v1 schema `prd.md` §6; blobs separate table; Settings singleton row.
4. **Rich UI:** `ContentBlock` discriminated union + Zod (`lib/blocks.ts`); P1 renders text/markdown/code/table only.
5. **Storage/sync (v0.2, supersedes v0.1 decisions 5–7):** Neon PostgreSQL via Drizzle = source of truth; Dexie/IndexedDB = per-device cache + outbox; sync = push/pull with `version`+`deletedAt` tombstones, server-wins on version mismatch (`prd.md` §4.1). Laptop is a client, not the server.
6. **Auth/keys:** Better Auth (Postgres sessions); every query owner-scoped from session. Provider keys server-env only, never browser/DB; builder must not log keys.
7. **Hosting/$0 (v0.2):** Vercel Hobby (`*.vercel.app`, personal/non-commercial), Neon Free, Cloudflare R2 free quota, GitHub Free private repo; strict $0 rules in `prd.md` §4.2 (no paid fallback/domain, no background AI calls, usage logging, exportable backups).
8. **Providers:** free-tier/free models only; **no keys yet** — Phase 1 proves adapters on fixtures/mocks; real free endpoints when owner adds free keys. Paid models disabled behind explicit enable + cost warning; `429` ⇒ clear retry UX.
9. **Import/execution:** ChatGPT import in Phase 2; Phase 1 executes subagent-driven (fresh implementer + reviewer per task).
10. **Single-user (owner, 2026-12-10):** strictly owner-only — one account ever; server-side sign-up lock after first user. Purpose beats ChatGPT subscription: everyday chat/brainstorming + knowledge base; UI must feel just like ChatGPT Web/app.
11. **Build-own + components (owner, 2026-12-10):** own Next.js frontend/backend; **no LibreChat/LobeChat fork**. Chat UI via **Vercel AI Elements** (vendored); generative UI via **OpenUI** `@openuidev/react-lang` (approved components only, in-app renderer, core feature, Phase 3). **CopilotKit deferred/rejected for now** (agent-runtime shape vs no-separate-servers rule). Excluded: OpenHands, E2B, LangGraph/multi-agent, computer-use agents, background execution, separate agent servers, Docker infra.
12. **Evaluate-later engines:** Mem0 (memory spike, Phase 3, adopt only if Neon-only/$0/no-server fits), Graphiti (later; Neon-compatible graph only), Docling (evaluate deployment; Python/server shape vs Vercel — default browser parsers), Brave Search MCP (optional hosted endpoint only). Updates: Dependabot/Renovate PRs → tests → preview → owner approval → production; never auto-deploy upstream.
6. **Breakpoints/PWA:** `<640 / 640–1023 / 1024–1279 / ≥1280` + standalone detection (`prd.md` §2).

## Left to the builder (within plan)

Component/file decomposition per Phase 1 plan; Dexie repo APIs; virtualisation only if conversation count demands; exact suggestion-chip copy (owner-tone, no clichés); icon set (Lucide, defaults fine).

## Risks mirrored from PRD

Provider drift, IndexedDB quota, token budget, PWA cache staleness — mitigations in `prd.md` §16. Review-focus failure modes for Phase 1 are enumerated in the Phase 1 plan header.

## Approval

Owner: approve / amend this spec + `prd.md` §17 answers → then Phase 1 plan executes (subagent-driven or native — owner's pick at plan handoff).
