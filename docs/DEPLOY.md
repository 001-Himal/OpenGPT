# HIMAL AI — Deploy Guide & Phase 1 Gate Evidence

Status at Task 11 (2026-12-10): the codebase is **deploy-ready locally**
(build + unit + dev e2e proven; production-PWA suite only **Partial** —
SW registration/precache proven, offline thread restore parked as a
Phase 1.1 pre-deploy blocker, see Gate Checklist), but
**no real deployment has been performed and no real provider key has been
exercised**. Real Vercel/Neon provisioning and a real free-model
round-trip are DEFERRED until the owner creates the accounts/keys. This
document is the exact runbook for that moment; nothing below claims a
deploy already happened.

## 1. $0 provisioning (exact order)

1. **Push to a private GitHub repo.** Create the repo (private), push
   branch `feat/phase-1-foundation` (or merge to `main` first). Vercel and
   Dependabot both key off GitHub.
2. **Create the Neon project** (neon.tech, free plan). Copy BOTH
   connection strings from the Neon dashboard:
   - `DATABASE_URL` — the **pooled** string (host contains `-pooler.`).
     App runtime only.
   - `DIRECT_URL` — the **direct / non-pooled** string (same host without
     `-pooler.`). Migrations only. Never use the pooled string for
     migrations and never serve app traffic from the direct one.
3. **Import into Vercel** (Hobby plan): New Project → import the GitHub
   repo → Framework Preset **Next.js**, Root Directory `./` (repo root).
   Do not deploy yet — env vars first.
4. **Set Vercel environment variables** (Production + Preview):
   - `DATABASE_URL` = Neon pooled string
   - `DIRECT_URL` = Neon direct string
   - `BETTER_AUTH_SECRET` = generate with:
     `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
   - `BETTER_AUTH_URL` = `https://<your-app>.vercel.app` (the exact
     production domain Vercel assigns)
   - Provider keys when available (see §2): `OPENROUTER_API_KEY`, and
     optionally `DEEPSEEK_API_KEY`. Leave unset until you have them.
   - R2 vars (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
     `R2_BUCKET`, `R2_PUBLIC_URL`) are Phase 2; leave blank in Phase 1.
5. **Run migrations once** against the direct connection:
   `npx drizzle-kit migrate` with `DIRECT_URL` set (locally:
   copy `.env.example` → `.env.local`, fill DIRECT_URL, run, then delete
   the local filler value before committing — never commit `.env.local`).
6. **Deploy** (Vercel Deploy button / push to the production branch).
7. **First sign-up creates THE owner account — do this immediately.**
   HIMAL AI is single-owner: the first account registered becomes the
   owner, and the app is operated as a one-person workspace. Register at
   `/sign-up` right after first deploy, before sharing the URL with
   anyone. Treat the deployed-but-unregistered window as exposed.
8. **Install the PWA on the phone**: open the deployed URL in the phone
   browser → Add to Home Screen / Install app. Verify it launches
   standalone (no browser chrome) with the HIMAL icon.
9. **Run the verify checklist** (§4) on the real deployment.

## 2. Free-tier quotas & honesty notes

| Service | Free tier used | Practical limit |
|---|---|---|
| Neon | Free project | ~1 GB storage, ~100 CU-hours/month compute (autosuspends when idle) |
| Vercel | Hobby | Personal, non-commercial use; limited build/runtime minutes |
| OpenRouter `:free` models | Free keys | Rate-limited per key/day (429s surface in-app as "Free model quota reached") |
| Cloudflare R2 | Free (Phase 2) | 10 GB storage when attachments ship |

- **There is no unlimited anything.** Neon suspends, Vercel Hobby caps
  minutes, free inference rate-limits. The app handles all three
  gracefully (queued/failed states, quota banner), but expect them.
- **AI inference needs free keys.** With no provider key configured,
  every model is disabled server-side and chat/conversation writes are
  rejected with `400 {error:"model_not_enabled"}` (Task 11 hardening) —
  nothing silently calls an unconfigured provider. When the owner adds
  keys: set the env vars in Vercel, then **verify the free model ids in
  `lib/providers/free-models.ts` against OpenRouter's current `:free`
  list at wiring time** — those ids are config and rotate upstream.
  Refreshing them is a registry edit, not a code change.
- DeepSeek-direct and paid OpenRouter entries stay disabled unless the
  owner both sets the key AND flips "paid models" in Settings. There is
  never an automatic paid fallback in Phase 1.

## 3. Gate checklist — PRD §7 MVP items → evidence

Recorded verification (Task 11, 2026-12-10, this machine):
`npx vitest run` → **76 passed (10 files)** · `npm run build` → **green**
· `npx playwright test` (dev, both projects) → **25 passed, 3 skipped**
(project-gated by design) · `npx playwright test -c playwright.prod.config.ts`
→ **1 passed, 2 skipped** (documented blockers below).

| PRD §7 MVP item | Status | Evidence |
|---|---|---|
| Responsive desktop + mobile layouts, PWA install | ✅ Proven locally; real install DEFERRED to §1 step 8 | `tests/e2e/pwa.spec.ts` (manifest name/short_name/display/icons incl. maskable), `tests/e2e-prod/pwa-prod.spec.ts` test 1 (SW registers/activates/controls + precaches `/` and manifest), shell/chat mobile specs |
| Conversation sidebar + history, new/rename/delete/archive | ✅ Proven (mocked server) | `tests/e2e/models.spec.ts` (create/delete flows), `tests/e2e/shell.spec.ts`, `tests/conversation-routes.test.ts` (201 shape, cross-user 404, tombstone), `tests/conversations.test.ts` |
| Streaming responses + stop button; partial renders incrementally | ✅ Proven (mocked SSE); real provider DEFERRED | `tests/e2e/chat.spec.ts`, `tests/providers.test.ts` (adapter vs local SSE mock server) |
| Markdown + GFM tables + Shiki code + copy; KaTeX math | ✅ Proven | `tests/e2e/chat.spec.ts` (bold/table/python code block asserts), smoke e2e |
| Model selector (provider → model), persisted per conversation | ✅ Proven (mocked models) | `tests/e2e/models.spec.ts` Case A, `app/api/models/route.ts` + server-side enable validation in `tests/conversation-routes.test.ts` (`model_not_enabled`) |
| Copy message; edit user message + resend; regenerate | ✅ Proven | `tests/e2e/chat.spec.ts` (edit-resend, regenerate idempotency via clientMessageId) |
| Local persistence (survives reload; offline read of history) | ⚠️ Partial — see Known blockers | Dexie persistence across reload proven in dev e2e (`tests/e2e/chat.spec.ts` flows, cross-device spec); **networkless reload currently blocked** (below) |
| Settings: API keys/base URLs, theme, custom instructions, data export/import/delete-all | ✅ Proven, with design note | `tests/e2e/settings.spec.ts`, `tests/export-import.test.ts`, `tests/data.test.ts`. Note: provider keys are **server env only** by design (Settings shows configured status); there is deliberately no in-DB key storage. Delete-all **tombstones** rows server-side (soft delete with bumped versions) rather than hard-deleting, so a stale device's push CAS-conflicts instead of resurrecting wiped data; the local Dexie mirror is cleared too. |
| **Real free-model round-trip** | ⏸️ **DEFERRED** — owner adds a free key later (§2). Do not claim done. | Adapter proven against local mock SSE only (`tests/providers.test.ts`) |
| **Real Vercel/Neon deploy** | ⏸️ **DEFERRED** — no accounts/keys exist yet (§1 is the runbook) | `npm run build` green locally |
| **Cross-device sync** | ✅ Automated proof PASSED | `tests/e2e/cross-device.spec.ts`: two browser contexts sharing one fake server; device B opens device A's conversation and sees both messages (desktop + mobile projects) |

### Known blockers (honest)

1. **Networkless reload of guarded routes redirects to Sign-in.**
   `auth-store.refresh()` fails offline → user null →
   `AuthGuard` redirects (stores/auth-store.ts, components/auth-guard.tsx);
   there is no persisted session. Relatedly, in the production harness,
   ANY SW-controlled full navigation currently lands on Sign-in (the
   get-session fetch does not resolve to the mock user under SW control;
   root cause not isolated within the Task 11 effort cap — candidates:
   Serwist `defaultCache` runtime handling of `/api/auth/*`).
   Both prod-thread cases are `test.fixme` with retained bodies in
   `tests/e2e-prod/pwa-prod.spec.ts`. The dev-mode Dexie persistence and
   the production SW registration/precache proofs above are unaffected.
   **Manual verification after real deploy:** sign in, create a
   conversation, send a message, enable airplane mode, reload — record
   whether the thread renders; if it redirects to sign-in, blocker 1 is
   confirmed on-device and fixing it (persisted session or
   offline-tolerant guard; NetworkOnly rule for `/api/auth/*`) becomes
   the first Phase 1.1 task.
2. **Manual cross-device check (in addition to the automated proof):**
   sign in on phone + desktop with the same owner account, create a chat
   on one, confirm it appears on the other, reply from the second,
   confirm the first updates after reopening the conversation.

## 4. Post-deploy verify checklist

- [ ] `/sign-up` creates the owner account; `/sign-in` works on desktop + phone
- [ ] New chat → pick a free model → send → streamed reply + persisted history
- [ ] Rate-limit path: exhaust/choose a throttled free model → quota banner, composer still usable
- [ ] Stop button mid-stream keeps partial reply
- [ ] Edit + resend, regenerate, copy buttons work
- [ ] Settings: theme toggle, paid-models toggle off by default, export JSON downloads, import restores, delete-all wipes
- [ ] Install PWA from phone home screen; airplane-mode reload behaviour recorded (blocker 1)
- [ ] Cross-device manual check (§3 blocker 2)

## 5. Local dev quickstart

```bash
npm ci
cp .env.example .env.local   # fill DATABASE_URL (pooled) + DIRECT_URL (direct)
npx drizzle-kit migrate      # uses DIRECT_URL
npm run dev                  # http://localhost:3000
```

Local *app* dev needs a real `DATABASE_URL` (Neon free project suffices)
and, for chat, a real provider key in `.env.local` — with no key, models
stay disabled and chat correctly returns `model_not_enabled`. **Tests
need no database and no keys**: `npm test` (PGlite-backed),
`npx playwright test` (dev servers + mocks), and
`npx playwright test -c playwright.prod.config.ts` (production build)
all run fully offline against mocks.

## 6. Dependency updates

`.github/dependabot.yml` opens weekly npm (grouped minor+patch, max 5
PRs) and GitHub Actions PRs. There is **no auto-merge**: upstream →
Dependabot PR → full test suites → Vercel preview → **owner approval** →
production.
