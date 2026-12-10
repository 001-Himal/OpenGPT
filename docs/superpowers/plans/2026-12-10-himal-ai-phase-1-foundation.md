# HIMAL AI Phase 1 — Foundation Implementation Plan (v0.2: hybrid cloud+local, $0)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the ChatGPT-like foundation with cross-device continuity — responsive desktop/mobile+PWA shell, Better Auth accounts, Neon/Drizzle source of truth with Dexie cache+sync, streaming markdown/code chat, free-model selection, settings with export/import — on a strict $0 free-tier budget, deploy-ready on Vercel Hobby.

**Architecture:** Next.js App Router UI (Zustand) → Dexie cache/outbox ⇄ sync push/pull ⇄ Next route handlers (Better Auth session → owner-scoped Drizzle queries → Neon) → context assembler → `/api/chat` → provider adapters (free models first). Responses validated into `ContentBlock[]`. Serwist PWA.

**Tech Stack:** Next.js + React 19 + TypeScript strict + Tailwind CSS v4 + shadcn/ui/Radix + Lucide + Framer Motion + Zustand + Dexie + Neon Postgres + Drizzle ORM + Better Auth + Vercel AI SDK + Zod + react-markdown/remark-gfm + Shiki + KaTeX + Serwist + Vitest (PGlite for DB tests) + Playwright

**Spec:** `prd.md` (v0.2, esp. §§4.1–4.2, 6, 12) + `docs/superpowers/specs/2026-12-10-himal-ai-design.md`

## Global Constraints

- **$0 only:** Vercel Hobby (`*.vercel.app`, personal/non-commercial), Neon Free, Cloudflare R2 free quota, GitHub Free. No paid domain/service/fallback. No background AI calls; no automatic paid-model fallback; paid models disabled behind explicit enable + cost warning. Log provider usage per message.
- **Source of truth = Neon; Dexie = cache+outbox** (`prd.md` §4.1). Records: client-generated UUID `id`, `version` (server-incremented), `updatedAt`, `deletedAt` tombstones. Push carries `baseVersion`; mismatch ⇒ server wins, client re-pulls.
- **Auth:** Better Auth email/password, Postgres sessions. Every server query scoped by session `userId` — never trust client-supplied `userId`. Provider keys in server env only (`.env.local` local / Vercel env hosted); never in browser JS/DB/logs; `.env.example` committed, real env never.
- **No API keys yet (owner decision):** CI/tests prove adapters against fixtures/mocks + PGlite; real free-endpoint round-trip happens when owner adds free keys later (Task 11 gate records this honestly, does not fake it).
- Breakpoints locked: `<640` mobile-app, `640–1023` tablet, `1024–1279` compact desktop, `≥1280` full desktop; standalone-PWA detection for safe-area/chrome.
- No model output as raw HTML; blocks Zod-validated (`lib/blocks.ts`); invalid ⇒ text fallback. UI never imports a provider SDK; only `lib/providers/*` does.
- Dev machine 8 GB RAM: single `next dev`, no Docker; PGlite in tests instead of a local Postgres.
- **Strictly single-user (owner-only):** server-side sign-up lock — after the first account exists, further sign-ups are rejected (auth hook checks existing user count). Owner-scoping queries stay (defense in depth), but there is exactly one user.
- **Scope exclusions:** no LibreChat/LobeChat fork; no OpenHands/E2B/LangGraph/agents/background execution/separate agent servers/Docker. One Next.js app, one Neon DB.
- **Chat-feel + generative-UI contract:** shell/renderer must feel like ChatGPT Web/app; Task 8 vendors **Vercel AI Elements** chat components themed accordingly. `openuI` blocks are schema-reserved in Task 2 and rendered by **OpenUI (`@openuidev/react-lang`, approved components only)** in Phase 3 — Phase 1 must not render model HTML/JS.
- **Update policy:** `.github/dependabot.yml` (Task 11) opens grouped PRs only; upstream → tests → preview deploy → owner approval → production. No auto-merge/auto-deploy.

## Review Focus

1. **Cross-user leak:** any endpoint returning another user's rows (missing `userId` scope) — test with two users, not one.
2. **Stale-device overwrite:** device B offline-edits, comes online after device A changed same record ⇒ B must not silently clobber A (version check + server-wins re-pull).
3. **Stop mid-stream / provider drops:** partial assistant text persists server-side as readable message; composer re-enables; no hung "thinking".
4. **Reload/offline send:** user message written to Dexie outbox before/without network; survives reload; flushes (or shows queued state) on reconnect.
5. **429 from free models:** clear "free quota — retry shortly / switch model" message with model-switch affordance; never an opaque 500, never silent paid fallback.
6. **Corrupt cache/DB:** Dexie open failure or quota-full ⇒ recoverable banner with export/reset, not blank screen.

---

### Task 1: Scaffold + tooling + PWA shell + env template

**Files:**
- Create: `package.json`, `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `app/globals.css`, `app/layout.tsx`, `app/page.tsx`, `public/manifest.webmanifest`, `public/icons/*`, `.env.example`, `.gitignore`, `playwright.config.ts`, `vitest.config.ts`
- Test: `tests/e2e/smoke.spec.ts` (Playwright desktop+mobile projects)

**Interfaces:**
- Consumes: nothing.
- Produces: `npm run dev` serves shell; title contains `HIMAL AI`; manifest linked. `.env.example` keys (placeholders only): `DATABASE_URL` (pooled), `DIRECT_URL` (migrations), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`.

- [ ] **Step 1: Write failing smoke test** — goto `/`, expect title `HIMAL AI` (fails: no app).
- [ ] **Step 2: Run to verify fail** — `npx playwright test` → FAIL.
- [ ] **Step 3: Scaffold** — Next 15 App Router + TS strict + Tailwind v4; deps: `dexie zustand zod lucide-react framer-motion react-markdown remark-gfm rehype-katex katex shiki ai @ai-sdk/openai-compatible clsx tailwind-merge class-variance-authority @radix-ui/react-dialog @radix-ui/react-popover @radix-ui/react-dropdown-menu @radix-ui/react-switch @radix-ui/react-tabs drizzle-orm pg better-auth` + dev `vitest playwright @serwist/next serwist drizzle-kit @electric-sql/pglite fake-indexeddb @types/pg`. Serwist per `@serwist/next` docs (`app/sw.ts`). Theme CSS vars in `globals.css`.
- [ ] **Step 4: Run tests + build** — Playwright PASS; `npm run build` PASS.
- [ ] **Step 5: Commit** — `feat: scaffold Next.js PWA shell with $0 env template`

### Task 2: Drizzle/Neon schema + Dexie cache schema + block types

**Files:**
- Create: `lib/server/db/schema.ts`, `lib/server/db/index.ts`, `lib/server/db/migrate.ts`, `drizzle.config.ts`, `types/index.ts`, `lib/blocks.ts`, `lib/database/db.ts`, `lib/database/index.ts`
- Test: `tests/schema.test.ts` (PGlite: migrate + insert/select per table; Dexie via fake-indexeddb)

**Interfaces:**
- Consumes: Task 1.
- Produces (exact):
  - Drizzle tables: `user`, `session`, `account`, `verification` (Better Auth core; generated shape via Better Auth Drizzle adapter conventions) + `conversations`, `messages`, `projects`, `memories`, `memory_sources`, `attachments`, `user_settings`, `provider_configs` — app tables each: `id text PK`, `user_id text FK→user.id`, domain columns per `prd.md` §6, `version integer default 1`, `created_at`, `updated_at`, `deleted_at` nullable. `messages.blocks jsonb`, `messages.usage jsonb`.
  - `lib/blocks.ts`: `ContentBlock` Zod schema (P1 subset text/markdown/code/table + reserved citation/tool_call/tool_result/chat/inline shapes) + `parseBlocks(input: unknown): ContentBlock[]` (invalid ⇒ text fallback).
  - Dexie (cache mirror of app tables + `outbox: ++seq, entity, entityId, op, payload, createdAt` + `meta: key` incl. `lastPulledAt`): repos `cacheConversation/listCachedConversations/getCachedConversation/deleteCachedConversation`, `cacheMessage/listCachedMessages`, `enqueueOutbox(op)`, `pendingOutbox()`, `clearOutbox(seq[])`, `getMeta/setMeta`.
  - `db` factory: `createDb(url)` from `pg` Pool (Neon pooled URL); tests use PGlite driver instance injected likewise. Never hard-code URLs.

- [ ] **Step 1: Write failing tests** — PGlite migrate creates all tables; insert conversation for user A, query scoped to B returns none (Review Focus #1 seed); `parseBlocks({type:'script'})` ⇒ text fallback; Dexie outbox enqueue/list/clear.
- [ ] **Step 2: Run to verify fail** — `npx vitest run tests/schema.test.ts` → FAIL.
- [ ] **Step 3: Implement** schema + migrations (`drizzle-kit generate`), Dexie v1, `lib/blocks.ts`.
- [ ] **Step 4: Run to verify pass.**
- [ ] **Step 5: Commit** — `feat: add Drizzle schema, Dexie cache and content-block types`

### Task 3: Better Auth + ownership scoping + minimal auth pages

**Files:**
- Create: `lib/auth.ts`, `app/api/auth/[...all]/route.ts`, `app/(auth)/sign-in/page.tsx`, `app/(auth)/sign-up/page.tsx`, `lib/server/session.ts` (`getSessionUser(): Promise<{id,email}|null>`)
- Modify: `app/layout.tsx` (auth-aware shell slot), root `/` (redirect unauthenticated → `/sign-in` when server-side session check applies; keep shell client-rendered per Task 7)
- Test: `tests/auth.test.ts` (PGlite-backed: sign-up → session cookie → `getSessionUser`; cross-user conversation query returns empty)

**Interfaces:**
- Consumes: Task 2 (`user/session/account/verification` tables, `db` factory).
- Produces (exact): `auth` Better Auth instance (email/password, Drizzle adapter on `users/session/account/verification`, secret/url from env); route handler `GET/POST` via `auth.handler`; `requireUser()` helper throwing/returning 401-shaped error for API use; sign-in/up pages (email+password, error display, link between them) — styling minimal via existing tokens (full polish Task 7).

- [ ] **Step 1: Write failing tests** — sign-up creates user+session; **second sign-up is rejected once a user exists (single-owner lock)**; scoped query isolation (reuse Task 2 seed).
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement** auth config + handler + pages + `requireUser()` + **single-owner lock** (Better Auth `databaseHooks.user.create.before` — or the installed version's equivalent hook — throws/returns error when any user already exists; verify against installed better-auth major in `package.json`, Task 1 installed current majors). Baseline: if `DATABASE_URL` unset in dev, pages render setup notice ("set DATABASE_URL — see .env.example") instead of crashing.
- [ ] **Step 4: Run to verify pass** + build.
- [ ] **Step 5: Commit** — `feat: add Better Auth with owner-scoped sessions`

### Task 4: Provider adapters + free-model registry + `/api/chat` + `/api/models`

**Files:**
- Create: `lib/providers/types.ts`, `lib/providers/free-models.ts`, `lib/providers/openai-compatible.ts`, `lib/providers/opencode-stub.ts`, `lib/providers/index.ts`, `app/api/chat/route.ts`, `app/api/models/route.ts`, `lib/server/usage.ts` (insert usage row into message)
- Test: `tests/providers.test.ts` (mock SSE endpoint; 429 mapping; capability gating)

**Interfaces:**
- Consumes: Tasks 2–3 (`messages` table, `requireUser`).
- Produces (exact): `ProviderAdapter`/`ModelProfile`/`ChatRequest`/`StreamEvent` per `prd.md` §8; `createOpenAICompatibleAdapter({id, baseUrl, apiKey})` (OpenRouter/DeepSeek/custom = config); `free-models.ts` registry defaulting to free models (e.g. OpenRouter `:free` ids, `isFree:true`, capabilities, contextWindow) — paid entries `enabled:false` until explicit opt-in; `getAdapter/listAllModels`. `POST /api/chat` (auth required, Zod body, persists user message **before** streaming, streams deltas, persists assistant message + usage on completion/abort-with-partial, maps provider `429` → `{error:'rate_limited', retryable:true}`, other errors `{error:code}` — never leak keys/stacks). `GET /api/models` → profiles with `configured: boolean` per provider (key present in env?). OpenCode stub: `configured:false`, chat returns `not_configured`.

- [ ] **Step 1: Write failing tests** — mock SSE → ordered deltas + `done` w/ usage; 429 → `rate_limited`; text-only profile `vision:false`; unauthenticated POST → 401.
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement** adapter via `@ai-sdk/openai-compatible`; fallback chain = next **free** configured model only, only when request sets `allowFallback:true` (default false — no silent switches, §4.2).
- [ ] **Step 4: Run to verify pass** + build.
- [ ] **Step 5: Commit** — `feat: add free-model provider adapters and persisted chat API`

### Task 5: Sync engine (push/pull/outbox/conflict)

**Files:**
- Create: `app/api/sync/push/route.ts`, `app/api/sync/pull/route.ts`, `lib/sync/client.ts` (`pushNow()`, `pullNow()`, `flushOutbox()`)
- Test: `tests/sync.test.ts` (PGlite + two fake devices: A creates, B pulls sees it; B stale-push with old `baseVersion` rejected, re-pull yields A's row — Review Focus #2)

**Interfaces:**
- Consumes: Tasks 2–4 (tables, Dexie outbox/meta, `requireUser`).
- Produces (exact):
  - `POST /api/sync/push` body `{upserts:{conversations?:[],messages?:[],projects?:[],settings?:[]}, deletes:{table,id,baseVersion}[]}` (Zod; each item carries `baseVersion`); applies only if `row.version === baseVersion` (or insert-if-absent with version 1) → `version++`, server `updatedAt`; returns `{applied:[{table,id,version}], conflicts:[{table,id,serverRow}]}`. Auth+owner-scoped.
  - `GET /api/sync/pull?since=<epochMs>` → `{conversations,messages,projects,settings, serverTime}` rows (incl. tombstones) with `updated_at > since` for this user.
  - Client `pushNow/pullNow/flushOutbox`: outbox → push → on conflict drop local copy + pull server row into cache; pull → upsert cache + set `lastPulledAt`. Auto-flush on `online` event + after every mutation (debounced) — wiring in Task 6 store.

- [ ] **Step 1: Write failing tests** (two-device scenario + conflict + tombstone pull).
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement** routes + client. Settings sync = single-row upsert per user (table `user_settings`, `id = userId`).
- [ ] **Step 4: Run to verify pass.**
- [ ] **Step 5: Commit** — `feat: add cross-device sync engine with version conflicts`

### Task 6: Context assembler + chat store (cache-first, optimistic, outbox-aware)

**Files:**
- Create: `lib/context/assemble.ts`, `stores/chat-store.ts`, `stores/settings-store.ts`, `stores/auth-store.ts` (session user client-side mirror)
- Test: `tests/context.test.ts`, `tests/chat-store.test.ts` (mock fetch incl. abort + offline enqueue)

**Interfaces:**
- Consumes: Tasks 2–5.
- Produces (exact): `assembleContext({conversation,messages,settings,budgetTokens})` hierarchy `prd.md` §8.1 + oldest-first truncation to model `contextWindow`; `useChatStore`: `loadConversations()` (cache paint → `pullNow` → refresh), `sendMessage(conversationId,text)` (cache user msg + outbox → POST `/api/chat` stream → cache assistant partials live, final push/pull), `stopStreaming()` (abort; partial already persisted server-side by Task 4 + cached), `regenerate/editUserMessage` (new rows w/ lineage, never mutate originals), `setConversationModel(id,providerId,modelId)`.

- [ ] **Step 1: Write failing tests** — truncation keeps newest+system; abort-after-2-deltas keeps partial; offline send queues outbox entry + survives store re-init from Dexie (Review Focus #3/#4).
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement** assembler + stores (Zustand).
- [ ] **Step 4: Run to verify pass.**
- [ ] **Step 5: Commit** — `feat: add context assembler and cache-first chat store`

### Task 7: Responsive shell + auth-gated routing

**Files:**
- Create: `components/sidebar/conversation-list.tsx`, `components/mobile/mobile-drawer.tsx`, `components/sidebar/desktop-sidebar.tsx`, `hooks/use-viewport-mode.ts`, `hooks/use-pwa-standalone.ts`, `components/auth-guard.tsx`
- Modify: `app/layout.tsx`, `app/page.tsx`, create `app/chat/[id]/page.tsx`; restyle `(auth)` pages minimally (same tokens)

**Interfaces:**
- Consumes: Tasks 3/6 (session, store).
- Produces: `AppShell` (sidebar ≥1024 collapsible; overlay drawer <1024; mobile top-bar menu+model slot+account menu w/ sign-out), routes `/` (new-chat home) `/chat/[id]`, unauthenticated ⇒ redirect `/sign-in`. Safe-area insets on mobile bars/composer.

- [ ] **Step 1: Write failing e2e** — Playwright `desktop-1280` + `mobile-390` (signed-in fixture user): sidebar visible ≥1280, drawer at 390, no h-scroll; signed-out `/` redirects to sign-in.
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement** with vendored shadcn primitives in `components/ui/`.
- [ ] **Step 4: Run to verify pass** (both projects).
- [ ] **Step 5: Commit** — `feat: add responsive shell and auth-gated routing`

### Task 8: Message renderer + composer

**Files:**
- Create: `components/chat/message-list.tsx`, `components/chat/message-item.tsx`, `components/chat/composer.tsx`, `components/message-renderer/block-renderer.tsx`, `components/ui-blocks/code-block.tsx`, `components/ui-blocks/markdown-block.tsx`, `components/ui-blocks/table-block.tsx`
- Test: e2e `tests/e2e/chat.spec.ts` (mock `/api/chat` SSE + sync fixtures)

**Interfaces:**
- Consumes: Tasks 2/6/7.
- Produces (exact): `BlockRenderer({blocks})` (unknown ⇒ text); `Composer({onSend, streaming, onStop, queued})` auto-grow, Enter/Shift+Enter per settings, attach button disabled-until-P2 w/ tooltip, "queued — will send when online" state from outbox; actions copy/edit(user)/regenerate(assistant); `429` banner w/ switch-model shortcut (Review Focus #5).

- [ ] **Step 1: Write failing e2e** — streamed fixture markdown table+code renders; copy works; regenerate re-calls; 360px huge-table scrolls horizontally inside wrapper.
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement** — vendor **Vercel AI Elements** chat components (install via the `ai-elements` registry/CLI into `components/ai-elements/`, or hand-copy equivalent components if CLI unavailable offline; adapt to installed `ai`/React majors) themed to feel like ChatGPT Web (message rows, composer pill, copy/edit actions); react-markdown+remark-gfm+rehype-sanitize for the Response/markdown path, Shiki, KaTeX. Build `message-list/composer` on AI Elements primitives rather than bespoke equivalents (YAGNI: no custom design system beyond ChatGPT-like theming).
- [ ] **Step 4: Run to verify pass** desktop+mobile.
- [ ] **Step 5: Commit** — `feat: add message renderer and composer`

### Task 9: Model selector + conversation CRUD (server-backed)

**Files:**
- Create: `components/chat/model-selector.tsx`, `app/api/conversations/route.ts`, `app/api/conversations/[id]/route.ts`
- Test: e2e + `tests/conversations.test.ts` (owner isolation: B cannot GET/PATCH/DELETE A's conversation — Review Focus #1)

**Interfaces:**
- Consumes: Tasks 3–8.
- Produces: selector grouped by provider; free models badged `Free`, paid `Paid — enable in Settings` disabled, unconfigured provider `Not configured`; ≤1 free-fallback chain shown if configured. CRUD routes (create/list scoped/patch title+model+archive/delete→tombstone) all `requireUser` + `userId` scope; sidebar wires create/rename/delete/archive through store+sync.

- [ ] **Step 1: Write failing tests/e2e** — cross-user 404s; switch model persists across reload+pull; delete tombstones (other device pull hides it).
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify pass.**
- [ ] **Step 5: Commit** — `feat: add free-model selector and server-backed conversations`

### Task 10: Settings + data management + privacy/$0 disclosures + error recovery

**Files:**
- Create: `app/settings/page.tsx`, `lib/data/export-import.ts`, `app/api/settings/route.ts`, `app/error.tsx`, `components/settings/*`
- Test: `tests/export-import.test.ts` (round-trip; corrupt import ⇒ typed error, zero partial writes)

**Interfaces:**
- Consumes: Tasks 2–9.
- Produces (exact): `exportAll()` (JSON: conversations/messages/projects/settings + per-conversation `.md`, from server data) download; `importAll(json)` Zod-validated, transactional-ish (validate-all-then-write), dedupe by id as new rows `version:1`; `wipeUserData()` (hard delete user rows server-side + clear Dexie). Settings tabs: Providers (status only — configured? free quota hint; **no key entry fields**), General (theme, enter-to-send, custom instructions → `user_settings` synced), Data (export/import/wipe), Privacy (**processors list: Vercel, Neon, Cloudflare R2, chosen AI provider; "prompt+attachments leave this device when you chat"**; $0/free-tier budget note). Dexie-open failure banner w/ Export/Reset (Review Focus #6).

- [ ] **Step 1: Write failing tests.**
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run full suite** — `npx vitest run && npx playwright test`.
- [ ] **Step 5: Commit** — `feat: add settings, export/import and $0 privacy disclosures`

### Task 11: PWA polish + Vercel/Neon deploy-ready gate

**Files:**
- Modify: `public/manifest.webmanifest`, `app/layout.tsx` (metadata/icons/theme-color/`viewport-fit=cover`), `next.config.ts` (Serwist prod config)
- Create: `docs/DEPLOY.md` (exact $0 provisioning steps: GitHub private repo → Vercel Hobby import → Neon project (pooled+direct URLs) → env vars → `drizzle-kit migrate` → Better Auth secret → install PWA; free-quota watch-outs; **no real deploy claimed without owner accounts**), `.github/dependabot.yml` (npm + github-actions, weekly, grouped minor/patch PRs, **no auto-merge** — upstream → tests → preview → owner approval → production)

**Interfaces:**
- Consumes: Tasks 1–10. Produces: gate evidence in `docs/DEPLOY.md` checklist + commit body.

- [ ] **Step 1: Write failing e2e** — manifest fields (name/short_name/icons/display=standalone); offline reload serves shell + cached conversation.
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement** manifest/icons (192/512+maskable), SW caching (shell network-first, static cache-first).
- [ ] **Step 4: Run full suite + manual cross-device check** — `npm run build && npx vitest run && npx playwright test`; two-browser-profile sync check (profile A creates chat, profile B pulls it — Review Focus #1/#2 end-to-end). Real free-model round-trip: **only if owner has added a free key by then** — otherwise record `DEFERRED(owner key)` honestly in DEPLOY.md.
- [ ] **Step 5: Commit** — `feat: PWA polish, deploy guide and Phase 1 gate evidence`

## Self-review

- **Spec coverage:** PRD §7 MVP → Tasks 5–10; §8 router/free registry → 4/9; §9 blocks P1 → 2/8; §4.1 sync/auth → 2/3/5/9; §4.2 $0 → 1/4/10/11; §12 privacy → 10. Vision/docs/projects/memory/voice/R2-upload deferred to Roadmap (schema rows reserved Task 2).
- **Step scan:** each step one checkable action; signatures + tests determine bodies.
- **Type consistency:** table/repo/store names identical across tasks (Interfaces blocks normative).
- **Review Focus tests:** #1 → Tasks 2/3/9; #2 → Task 5; #3/#4 → Task 6 (+4 persistence); #5 → Tasks 4/8; #6 → Task 10.
