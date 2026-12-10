# HIMAL AI / OpenGPT — Product Requirements Document

> **Your AI. Your memory. Your conversations.**
> A personal, local-first AI workspace with model-independent intelligence.

- **Status:** v0.2 — hybrid cloud+local architecture decided 2026-12-10 (supersedes v0.1 localhost-only storage)
- **Owner:** Himal (single user, personal product)
- **Working title:** HIMAL AI (repo: OpenGPT)
- **Companion docs:** [Design spec](docs/superpowers/specs/2026-12-10-himal-ai-design.md) · [Phase 1 plan](docs/superpowers/plans/2026-12-10-himal-ai-phase-1-foundation.md) · [Roadmap](docs/superpowers/plans/2026-12-10-himal-ai-roadmap.md)

---

## 1. What this is (and is not)

**It is:** a personal ChatGPT alternative that runs as one responsive web app (installable PWA). Same codebase renders a ChatGPT-Web-style experience on desktop/tablet and a ChatGPT-mobile-app-style experience on phones. **Strictly single-user (owner-only, at least for now):** one account ever — the point is to beat the ChatGPT subscription for everyday chat/brainstorming/coding/writing/research and to serve as the owner's knowledge base, with unlimited-feel chat saving (cloud-synced, storage-efficient; see honest quota note §4.2) and an experience that feels just like ChatGPT Web/app. Intelligence is interchangeable: free-tier OpenRouter/DeepSeek/OpenCode-compatible APIs, local models later. Build our own frontend/backend — **do not fork LibreChat/LobeChat** (deployment weight); borrow compatible components/engines only.

**It is not:** an agentic framework, a multi-user SaaS, or a wrapper hard-coded to one model provider. The model is replaceable; HIMAL's data and intelligence infrastructure are not. Explicitly excluded (owner decision 2026-12-10): OpenHands, E2B coding environments, LangGraph/multi-agent orchestration, autonomous computer-use agents, background task execution, separate agent servers, Docker-based infrastructure.

### Core value proposition

| Promise | Meaning |
|---|---|
| ChatGPT-like chat | Streaming, markdown, code, attachments, rich UI |
| Personal brain | Long-term memory, knowledge graph, life context |
| Model freedom | OpenRouter / DeepSeek / OpenCode / local — switch per conversation |
| Local ownership | Cloud DB (Neon) is source of truth + IndexedDB cache on every device; full export anytime — never trapped in one machine or vendor |
| Cross-device | Same account on laptop + phone PWA ⇒ same conversations/projects/memory (see §4.1) |
| $0 budget | Free tiers only: Vercel Hobby, Neon Free, Cloudflare R2 free quota, Better Auth self-hosted, free models/local Ollama (§4.2) |

### Why now / success looks like (Phase 1 gate)

The owner can daily-drive HIMAL instead of ChatGPT for chat/coding/writing: installable PWA on phone + desktop browser, multiple providers, conversations survive reload/restart with zero server database.

### Non-goals (for Phase 1; some may never be goals)

- Multi-user accounts, sharing, collaboration, billing/subscriptions. **Single-owner lock:** after the first account is created, further sign-ups are rejected (enforced server-side in auth hooks) — revisit only by explicit owner decision.
- Server-side chat storage or cross-device sync (Phase 4+ candidate, opt-in only).
- Arbitrary HTML/JSX from models (security — see §9 rich UI protocol).
- Training/fine-tuning, agent swarms, autonomous long-running agents.
- Native iOS/Android stores (PWA first; Tauri desktop later).

### Anti-goals (failure even if it "works")

- Lock-in: data only readable by this app/provider. → Export (JSON/MD) from day one.
- Prompt-stuffing the whole history/memory into every request (token blow-up).
- Silently sending data to a provider without telling the user (§12 privacy).

---

## 2. Users & primary spaces

**Primary user:** Himal — developer/student/creator, Dell G15, 8 GB RAM. Power-user expectations: keyboard-first desktop, fast mobile capture.

**Personas (only one real user in v1):** the owner on (a) laptop, (b) phone via installed PWA.

**Three primary spaces:**

| Space | Job |
|---|---|
| **Chat** | Everyday conversation: brainstorm, learn, code, write, research |
| **Brain** | Personal knowledge: profile/episodic/knowledge/project memory, graph view |
| **Projects** | Workspaces: own conversations + instructions + files + context |

**Surfaces:**

| Surface | Behaviour |
|---|---|
| Desktop ≥1280px | Collapsible left sidebar (history/projects), model selector in header, centred message column, bottom composer, optional right context panel |
| Tablet 640–1023px | Compact sidebar (icons/overlay), same IA, touch targets ≥44px |
| Mobile <640px | ChatGPT-app style: top bar (menu + model name), full-screen thread, bottom-fixed composer, slide-out drawer history, full-screen sheets for model/attachments, keyboard-aware composer, safe-area insets |
| Installed PWA (standalone) | No browser chrome; same mobile layout; splash/manifest identity; offline shell, chats readable offline |

**Breakpoints (locked):**

```
<640px        mobile-app layout
640–1023px    compact tablet
1024–1279px   desktop, compact sidebar
>=1280px      full desktop
```

Use CSS media queries + a `useViewportMode()` hook + `matchMedia('(display-mode: standalone)')` for PWA styling. Do **not** shrink the desktop sidebar to 300px on mobile — separate mobile components/sheets.

---

## 3. The 12 systems

Priority = phase introduced. P1 = Phase 1 foundation, P2 = experience, P3 = intelligence, P4 = workspace.

| # | System | What it must do | Phase |
|---|---|---|---|
| 1 | Chat interface | Multiple conversations, streaming, edit, regenerate, copy, stop | P1 (edit/regen P1–P2) |
| 2 | Model router | Switch provider+model per conversation (default) or per message (advanced) | P1 |
| 3 | Instruction engine | System prompt hierarchy: app defaults < user custom < project < conversation | P1 basic, P2 full |
| 4 | Memory engine | Personal facts, retrieval, relationships; model-independent | P3 (capture stub P2) |
| 5 | Project system | Separate chats/files/instructions/context per project | P2 |
| 6 | File engine | PDF/DOCX/PPTX/XLSX/TXT/code/image parsing → text/context | P2 |
| 7 | Vision engine | Image + screenshot + diagram understanding via multimodal models | P2 |
| 8 | Web search | Search → retrieve → summarise → cite sources | P3 |
| 9 | Tool execution | Function calling, code execution sandbox, integrations | P3 |
| 10 | Rich UI renderer | Markdown, code, tables, charts, interactive blocks (§9) | P1 subset, P3 full |
| 11 | Voice | STT, TTS, voice conversation mode | P4 |
| 12 | Data management | Local storage, export/import, backup, deletion | P1 (export/import chats) |

**Difficulty note:** chat UI is easy; consistent instruction-following across models, useful memory retrieval, and reliable tool execution are the hard parts — hence phasing.

---

## 4. Architecture overview

```
┌──────────────────────────── Browser / PWA ────────────────────────────┐
│  UI: Chat / Brain / Projects / Settings (responsive, mobile≠desktop)  │
│  Stores (Zustand) ──▶ Dexie cache (mirror + outbox) ──sync──▶ Neon DB │
│  Context assembler ──▶ Provider adapters ──▶ /api/chat (route handler)│
│  Rich renderer: ContentBlock[] ──▶ approved component library         │
└──────────────┬────────────────────────────────────────────────────────┘
               │ HTTPS + SSE streaming (keys server-side when hosted)
┌──────────────▼────────────────────────────────────────────────────────┐
│  Next.js Route Handlers: /api/chat · /api/models · /api/search · /files│
│  Neon Postgres (Drizzle): users, conversations, messages, projects,  │
│  memories, settings, attachments-meta · Better Auth sessions          │
│  Provider adapters: OpenAI-compatible (free models first)               │
│                 capability-aware fallbacks · usage logging · $0 rules   │
└───────────────────────────────────────────────────────────────────────┘
        │                │                    │
   OpenRouter        DeepSeek            Local (Ollama later)
        └─ model is a config row, never hard-coded in UI ─┘
```

**Rule:** UI never calls a provider SDK directly. UI → context assembler → `ProviderAdapter` interface (§8).

### 4.1 Hybrid sync (decided 2026-12-10)

**Neon PostgreSQL (Drizzle) is the source of truth; Dexie/IndexedDB is a per-device cache** (fast paint, offline reads/drafts). Laptop and phone are both clients of the Vercel-hosted app — neither is a server. Flow: sign in → pull & cache → send (persist user msg server-side, stream reply, persist assistant msg) → other device pulls on open/sync. Sync records carry immutable `id`, `version`, `updatedAt`, `deletedAt` (soft delete/tombstones); push carries `baseVersion`, mismatch ⇒ server wins + client re-pulls (last-write-wins per record, never blind overwrite). Local writes go to a Dexie outbox flushed on reconnect. Every row is owner-scoped via the authenticated session — never trust a client-supplied `userId`. Attachments: metadata in Neon, bytes in Cloudflare R2 (refs in DB), device-cached thumbnails only.

### 4.2 Strict $0 budget (decided 2026-12-10)

Target **$0/month**: Vercel Hobby (personal/non-commercial only — revisit if ever commercial), Neon Free (~1 GB/project, ~100 CU-hours/mo), Cloudflare R2 free quota (10 GB, free egress), Better Auth self-hosted, GitHub Free, no paid domain (use `*.vercel.app`). AI inference has **no unlimited free tier**: use free-model quotas (OpenRouter `:free` etc.) + local Ollama later, with automatic fallback between free providers, per-provider usage logging, **no automatic paid fallback, no background AI calls, no spend without explicit opt-in**. Free hosting ≠ free AI — quotas are separate. All components must be replaceable without rewrite (exportable backups, provider adapters) so hitting a free-tier ceiling is a migration, not a death. On "limitless chat saving": be honest — Neon Free (~1 GB) is finite; the design goal is *unlimited-feel* via storage efficiency (compact `blocks` JSONB, no duplicated blobs, R2 for bytes), usage visibility in Settings, and one-click export/archive so a ceiling is managed, never a data loss.

**Update policy:** maintained upstream packages only; Dependabot/Renovate opens grouped PRs; flow is **upstream → tests → Vercel preview deployment → owner approval → production**. Never auto-deploy upstream releases to production.

---

## 5. Tech stack (locked for Phase 1)

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js (App Router) + React 19 + TypeScript strict** | Routing, SSR shell, route-handler proxy, PWA |
| Styling | **Tailwind CSS v4** | Responsive breakpoints, design tokens |
| Components | **shadcn/ui + Radix UI** (vendored in `components/ui`) | Accessible dialogs/menus/popovers/sheets |
| Icons | **Lucide React** | Consistent set |
| Motion | **Framer Motion** | Sidebar, sheets, transitions (respect `prefers-reduced-motion`) |
| State | **Zustand** + Dexie queries | UI/ephemeral state vs persisted data |
| DB (source of truth) | **Neon PostgreSQL + Drizzle ORM** (pooled URL for app, direct for migrations) | Cross-device chats/projects/memory; SQL/JSONB/FTS/pgvector later |
| DB (local cache) | **IndexedDB via Dexie.js** (mirror tables + sync outbox) | Instant paint, offline reads/drafts (§4.1) |
| Auth | **Better Auth** (email/password, Postgres-backed sessions) | Owner-scoped data; session-derived `userId` everywhere |
| Streaming | **Vercel AI SDK** (`ai`, `@ai-sdk/openai-compatible`) over SSE/fetch | Provider streaming, stop/abort, token usage |
| Backend + hosting | **Next.js Route Handlers on Vercel Hobby** (`*.vercel.app`, $0, personal use) | Keys server-side only; validate with Zod |
| File storage | **Cloudflare R2** (S3-compatible, free quota/egress), refs in Neon | Attachment bytes; thumbnails cached on device |
| Markdown | **react-markdown + remark-gfm** | Tables/lists/tasklists |
| Code | **Shiki** | Highlighting matching themes |
| Math | **KaTeX** (`rehype-katex`) | `$…$` / `$$…$$` |
| Charts | **Recharts** (P3 blocks) | Interactive charts from typed blocks |
| Validation | **Zod** | Requests, provider output, content blocks, imports |
| PWA | **Web App Manifest + Serwist service worker** (`@serwist/next`) | Installable, offline shell/app-icon/splash |
| Docs parsing (P2) | PDF.js, Mammoth (DOCX), SheetJS (XLSX), custom PPTX text extract | Client-side first |
| Tests | **Vitest** (unit) + **Playwright** (e2e responsive/PWA) | Phase gates run these |
| Desktop (P4) | **Tauri** (optional shell) | Native wrapper over the same web app; Neon remains source of truth |
| Source control | **GitHub Free** (private repo) | Vercel Git integration deploys on push |

**Hardware constraint (Dell G15, 8 GB RAM):** single `next dev` process; no Docker stack in P1; no in-browser local LLM; embeddings via API when memory lands (P3). Keep deps lean.

> `OPEN:` Serwist vs hand-rolled SW — Serwist assumed (maintained `@serwist/next`). Flag if you prefer zero-build-plugin PWA.

---

## 6. Data model (Phase 1 core; full schema evolves by phase)

Primary store: **Neon PostgreSQL via Drizzle** (tables mirror the shapes below, each row owner-scoped by `userId`); **Dexie/IndexedDB on each device is a cache mirror + outbox** (§4.1). All records: `id: string (uuid, client-generated for offline creates)`, `createdAt`, `updatedAt` (epoch ms), `version: number` (server-incremented), `deletedAt?: number|null` (soft delete/tombstone for sync).

```ts
Conversation {
  id, title, projectId?: string|null,
  providerId, modelId,            // pinned per conversation; changeable
  systemInstruction?: string,     // conversation-level override
  archivedAt?: number|null, pinned?: boolean,
  messageCount, lastMessageAt
}

Message {
  id, conversationId, role: 'user'|'assistant'|'system'|'tool',
  blocks: ContentBlock[],         // §9 — never raw HTML
  modelUsed?: {providerId, modelId},
  usage?: {promptTokens?, completionTokens?, costUsd?},
  editedFromId?: string|null,     // edit/regen lineage
  attachments?: AttachmentRef[],
  createdAt
}

Project {                          // P2, table created in P1 schema v1 empty
  id, name, description?, instructions?, icon?, color?, createdAt, updatedAt
}

AttachmentRef {                    // blobs in separate Dexie table `files`
  fileId, name, mimeType, sizeBytes, kind: 'image'|'document'|'text'|'code'|'other'
}

ProviderConfig {                   // non-secret config only; keys see §12
  id, kind: 'openai-compatible'|'opentcode'|'local', name,
  baseUrl?, enabled, createdAt
}

Settings {                         // singleton row id='app'
  defaultProviderId?, defaultModelId?, theme: 'system'|'light'|'dark',
  customInstructions?, density?, enterToSend: boolean, ...
}
```

**Dexie stores v1:** `conversations: id, projectId, lastMessageAt, title` · `messages: id, conversationId, createdAt` · `files: id, name, mimeType` · `projects: id, updatedAt` · `settings: id`.

**Brain (P3, design now, tables later):** SQLite (desktop) / IndexedDB (web interim). Four layers — profile, episodic, knowledge, project memory — as typed nodes + edges + sources (§10). Model-independent: nodes reference `sourceConversationIds`, never a provider.

**Invariants:**

- Deleting a conversation deletes its messages/files refs (cascade in app layer).
- Renaming/regenerating never mutates the original message (lineage via `editedFromId`).
- Switching model never loses memory/history (memory lives outside prompts).

---

## 7. Chat experience requirements

### Functional (Phase 1 MVP checklist — the gate)

- [ ] Responsive desktop + mobile layouts (§2 breakpoints), PWA install
- [ ] Conversation sidebar + history (search titles P1.5), new/rename/delete/archive
- [ ] Streaming responses with stop button; partial content renders incrementally
- [ ] Markdown + GFM tables + Shiki code with copy button; KaTeX math
- [ ] Model selector (provider → model), persisted per conversation
- [ ] Copy message; edit user message + resend; regenerate assistant reply
- [ ] Local persistence (survives reload; offline read of history)
- [ ] Settings: API keys/base URLs, theme, custom instructions, data export/import/delete-all

### Phase 2 adds

- [ ] Image upload + vision; document upload + parsed context (§11 file engine)
- [ ] Projects workspaces; per-project instructions/files
- [ ] Message edit branching UI polish; conversation export (MD/JSON)

### UX details that matter

- Composer: auto-grow textarea, Enter=send / Shift+Enter=newline (setting), attach/voice/tool buttons, mic only when supported. Keyboard-aware on mobile (visualViewport), safe-area padding.
- Streaming UX: stop ⇒ keep partial as final message with "stopped" affordance; errors ⇒ inline retry, never lose user prompt.
- Empty states: desktop centred greeting + suggestion chips; mobile same, larger tap targets.
- Perf budgets: first paint shell < 2.5s on mid phone (PWA cached), sidebar virtualisation if >200 conversations (defer until needed).

---

## 8. Model router & provider abstraction

### Capability profile (per model, config — not code)

```ts
interface ModelProfile {
  id: string; providerId: string; displayName: string;
  capabilities: { text: true; vision?: boolean; toolCalling?: boolean;
    structuredOutput?: boolean; reasoning?: boolean; streaming?: boolean };
  contextWindow: number;            // tokens
  pricing?: { inputPer1M?: number; outputPer1M?: number; currency: 'USD' };
  enabled: boolean;
}
```

Models without `vision` ⇒ attach button disabled with tooltip. Without `streaming` ⇒ buffered render. Without `toolCalling` ⇒ tool UI hidden for that model.

### Adapter interface (the only provider contract)

```ts
interface ProviderAdapter {
  id: string; kind: ProviderKind;
  listModels(): Promise<ModelProfile[]>;
  streamChat(req: ChatRequest): AsyncIterable<StreamEvent>;
  // ChatRequest: messages (OpenAI-shaped), modelId, system, attachments?, tools?
  // StreamEvent: {type:'text-delta',text} | {type:'usage',...} | {type:'error',...} | {type:'done'}
}
```

Phase 1 adapters: **OpenAI-compatible** (covers OpenRouter + DeepSeek + any compatible base URL — one adapter, config differs) and a **stub** for OpenCode/local (`OPEN:` confirm OpenCode surface — CLI-only? API? local server? Adapter lands when surface is confirmed; UI must handle "not configured" gracefully).

**Routing rules:**

1. Conversation pins `providerId+modelId`; header selector changes apply to next message.
2. Fallback (opt-in setting): on provider error, offer configured fallback model — never silently switch paid models.
3. Context assembly (§8.1) must fit `contextWindow`: truncate oldest turns first, summarise later (P3).

### 8.1 Instruction & context hierarchy

Precedence (highest wins on conflict, all logged in dev):

```
app defaults  <  user custom instructions (Settings)  <  project instructions  <  conversation system  <  per-message system (tools)
```

Context assembler input: system stack + retrieved memory (P3, capped) + project files summary (P2) + recent messages (windowed). Output: token-budgeted message array + debug view in Settings (P3).

---

## 9. Rich UI generation protocol (typed content blocks)

Models never emit arbitrary HTML/JSX. They emit (or the app parses markdown into) typed blocks; frontend renders each with an approved component. Validate every block with Zod; unknown/invalid block ⇒ render as plain text/code fallback, never crash, never execute.

```ts
type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'markdown'; markdown: string }              // P1 parser target
  | { type: 'code'; language: string; code: string; filename?: string }
  | { type: 'table'; columns: string[]; rows: string[][]; caption?: string }
  | { type: 'chart'; chartType: 'bar'|'line'|'pie'; data: unknown; options?: object } // P3
  | { type: 'image'; src: string; alt?: string; caption?: string }
  | { type: 'file'; fileId: string; name: string }
  | { type: 'interactive'; component: 'counter'|'calculator'|'toggle-group'; props: Record<string, unknown> } // P3, allow-listed props only
  | { type: 'openuI'; lang: string }                        // P3 core: OpenUI Lang via @openuidev/react-lang, rendered ONLY against our approved component library — model output can never execute arbitrary code/JSX
  | { type: 'citation'; url: string; title?: string; snippet?: string } // P3 web
  | { type: 'tool_call'; tool: string; args: unknown; callId: string }
  | { type: 'tool_result'; tool: string; callId: string; result: unknown; ok: boolean };
```

Phase 1 ships: `text`, `markdown`, `code`, `table` (markdown tables). Others are schema-reserved so stored messages stay forward-compatible.

**Generative UI (owner decision 2026-12-10, core feature):** adopt **OpenUI** (`@openuidev/react-lang` renderer inside the Next.js app — no separate agent server) for streaming, model-generated interactive UI (charts, forms, tables, cards, tabs, dashboards, custom components from our design system) emitted as `openuI` blocks and rendered only through our approved component library. CopilotKit evaluated and **deferred/rejected for now** (its runtime/agent-server shape conflicts with the no-separate-servers exclusion); revisit only if OpenUI proves insufficient. **Chat UI components: Vercel AI Elements** (Conversation/Message/PromptInput-class components) inside the ChatGPT-feel shell — vendored, themed to match ChatGPT, not a fork of LibreChat/LobeChat.

**Security:** no `dangerouslySetInnerHTML` for model output; markdown sanitised (rehype-sanitize); interactive props Zod-validated; links `rel="noopener"`; code never auto-executed (P3 code exec = sandboxed iframe/worker, separate design).

---

## 10. Personal brain / memory engine (Phase 3; capture design now)

Four layers, one graph:

| Layer | Contents | Example |
|---|---|---|
| Profile | Preferences, background, goals | "prefers TypeScript" |
| Episodic | What happened, when, in which conversation | "2026-09: decided X in chat Y" |
| Knowledge | Concepts, facts, relationships | "Collecto → bookmark manager" |
| Project | Decisions, progress, requirements, files | Collecto node w/ sources |

**Worked example:** user says *"I'm planning a bookmark manager called Collecto"* ⇒ recognise project entity ⇒ create/update project node ⇒ edge to "software development" interest ⇒ save conversation as source ⇒ retrievable months later with citation to source message.

**Retrieval (never dump everything into the prompt):** structured-fact lookup + semantic (embeddings, pluggable provider) + keyword (BM25-ish/SQLite FTS later) + relationship traversal (1-hop cap) + time decay/recency + source refs. Token-budgeted, deduplicated, conflict-resolved (newer explicit user statement wins; both kept with provenance).

**Capture:** explicit ("remember this") + user-reviewed suggestions (P3) — no silent surveillance. Memories editable/deletable in Brain UI; every memory shows its source.

**Engine choice (P3, evaluate-first):** spike **Mem0** against our custom retrieval (§10 above) on the Collecto example + quote/cost/Docker footprint; adopt only if it fits Neon-only, $0, no-separate-server constraints (hosted Mem0 free tier must not send memory off-platform without explicit opt-in — privacy §12). **Graphiti: later** — only if a Neon-compatible graph approach (e.g. pgvector + relational edges, no extra graph-DB server) proves sufficient; no new infrastructure service for it.

**UI (P3/P4):** centre visual graph, left expandable hierarchy, right detail pane, chat/voice docked bottom. Graph rendering via canvas/SVG with node cap + clustering (perf guardrail for 8 GB RAM).

---

## 11. File, vision, web, tools, voice (phase-scoped)

| Capability | Phase | Notes |
|---|---|---|
| Image upload → vision model | P2 | capability-gated; downscale/compress client-side; thumbnails in IndexedDB |
| Docs PDF/DOCX/PPTX/XLSX/TXT/code | P2 | Parse where possible in-browser (PDF.js/Mammoth/SheetJS); inject as context with per-file token cap; originals in R2. **Docling: evaluate** — Python/server-shaped, conflicts with Vercel-serverless/$0/no-Docker unless a hosted or local-dev-only deployment fits; default stays browser parsers |
| Web search + citations | P3 | Provider-agnostic search API (Tavily/Exa/**Brave Search MCP optional** — only if it runs as a hosted/free endpoint without a separate always-on server we must babysit); results → `citation` blocks |
| Tool calling + code exec | P3 | Tool registry with Zod schemas; code in sandbox (Pyodide/WebWorker or server) — separate security design before enabling |
| Voice STT/TTS/live chat | P4 | Web Speech API first (free, on-device where supported); streaming STT provider later |
| Local models | P4 | Ollama-compatible adapter behind same interface; `localhost` base URL |

---

## 12. Privacy, keys & local-first rules

- **Local storage ≠ private inference.** When an external provider is used, prompt + attachments leave the device. Settings → Privacy must say exactly this, per provider, with a "what leaves this device" summary. No dark patterns.
- **API keys (v0.2, supersedes v0.1):** server-side env only (Vercel env / local `.env.local`), injected by route handlers — **never in browser JavaScript, never stored in Neon/IndexedDB**. Settings page shows provider status (configured/not) without exposing values. Never commit keys; `.env.example` only. Local dev on the Dell uses `.env.local` the same way.
- **Cloud egress (v0.2):** chats/settings/memory now also live in Neon, and auth/app traffic transits Vercel; attachment bytes go to R2. Privacy settings must list these processors plainly alongside AI providers (§4.2 $0 rules). Export-all remains the exit hatch.
- **Free-tier only (decided 2026-12-10):** Phase 1 ships with **no keys** — tests/fixtures/mock streams; real calls start when the owner adds free-tier keys later. Model registry defaults to free models (e.g. OpenRouter `:free`); paid models are disabled behind an explicit enable + cost warning. Handle free-tier `429`/rate-limit errors with a clear retry message.
- **Data ownership:** full export (JSON + Markdown + files zip), import, per-conversation delete, wipe-all. Export works offline.
- **Telemetry:** none in P1. No analytics SDKs.
- **Backups:** user-triggered export; automatic cloud backup is out of scope until sync design (P4).

---

## 13. ChatGPT import (prioritised feature — phase TBD, design in P2)

`OPEN:` owner priority — recommended **P2 alongside projects**, because historical chats become the brain's seed corpus.

Accept ChatGPT export (zip/JSON: `conversations.json` + attachments):

1. Parse → reconstruct conversations/messages/projects (best-effort mapping).
2. Deduplicate by ChatGPT conversation id; never overwrite local edits silently.
3. Organise attachments into file store with original names.
4. (P3) Memory extraction pass over imported history → draft brain nodes for review.

Import is a pure function over files (testable with fixtures) — see Phase 2 plan.

---

## 14. Repository structure (target)

```
himal-ai/
├── app/                  # Next.js App Router: page, chat/[id], projects, brain, settings, api/{chat,models,search}
├── components/
│   ├── ui/               # shadcn/ui vendored primitives
│   ├── chat/             # thread, message, composer
│   ├── sidebar/ desktop/ mobile/
│   ├── message-renderer/ ui-blocks/   # §9 block renderers
│   └── brain/ projects/ settings/
├── lib/
│   ├── providers/        # adapters + free-model capability registry ( §8 )
│   ├── memory/ context/ streaming/ sync/   # sync: push/pull/outbox client
│   ├── auth.ts           # Better Auth config (server)
│   ├── server/db/        # Drizzle schema + Neon queries (owner-scoped) + migrations
│   ├── database/         # Dexie cache schema + repos + outbox
│   ├── document-parser/ tools/
│   └── blocks.ts         # ContentBlock Zod schemas (§9)
├── hooks/ stores/ types/
├── public/manifest.webmanifest + icons/
├── tests/ e2e/
└── prd.md  docs/
```

Naming: kebab-case files, PascalCase components, `useX` hooks, stores `useChatStore` etc. All shared types in `lib/blocks.ts` / `types/` — no duplicate model types in UI.

---

## 15. Phase gates & roadmap

| Phase | Ships | Gate (exit criteria) |
|---|---|---|
| **1 Foundation** | Responsive+PWA shell, Better Auth, Neon/Drizzle schema, Dexie cache + sync (push/pull/outbox), chat sidebar/history, streaming, markdown/code, free-model selector, settings/export, Vercel-deploy-ready config | MVP checklist §7 all checked; Playwright desktop+mobile smoke; reload-persistence test; **cross-device test: create on "device A" (browser profile), read on "device B"**; adapters proven on fixtures until owner adds free keys, then one real free-model round-trip |
| **2 Experience** | Vision, doc parsing, projects, custom instructions, edit/regen polish, ChatGPT import | Attach PDF+image to vision-capable model works; import fixture round-trips; project isolation test |
| **3 Intelligence** | Memory/brain DB, semantic retrieval, web search+citations, tool calling, chart/interactive blocks | "Collecto" example §10 passes end-to-end; memory survives model switch; block-validation fuzz test |
| **4 Workspace** | Graph UI, voice, advanced file analysis, local models, backup/sync design, Tauri desktop | Graph usable at 1k nodes on G15; Tauri build stores SQLite; export→import on second device restores state |

Detailed task plans: [Phase 1](docs/superpowers/plans/2026-12-10-himal-ai-phase-1-foundation.md) · [Roadmap P2–P4](docs/superpowers/plans/2026-12-10-himal-ai-roadmap.md). One plan per subsystem; each phase's plan is written/refined before that phase starts (don't over-plan P4 now).

---

## 16. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Provider API drift (OpenRouter/DeepSeek shapes) | Single adapter + contract fixtures; capability flags |
| 8 GB RAM dev friction | No Docker P1; lean deps; build-only-on-demand; graph node caps |
| IndexedDB limits/quota (files) | Store metadata+blobs separately; quota warning >80%; export prompt |
| Token blow-up (history+memory+files) | Context assembler with hard budget per source (§8.1) |
| Model ignoring block protocol | Markdown-first P1; Zod-validate; text fallback renderer |
| PWA update/cache staleness | Serwist config + versioned SW; Playwright standalone-mode test |

---

## 17. Open questions (owner answers change the build — defaults assumed until answered)

1. **Providers & keys today?** Which do you hold: DeepSeek, OpenRouter, OpenAI, other? OpenCode surface (API/CLI/local)? *Default: OpenAI-compatible adapter tested against OpenRouter + DeepSeek; OpenCode = stub.*
2. **Hosting:** ✅ **Decided 2026-12-10 (v0.2):** Vercel Hobby + Neon Free + R2 — laptop is a client, not the server; local `next dev` against Neon (pooled app URL / direct migrations). Supersedes v0.1 localhost-only.
3. **ChatGPT import timing:** P2 (recommended) vs P1 vs P3? Do you have an export handy for fixtures (privacy-redacted sample OK)?
4. **Local models:** Ollama on the G15 in P4? Any model already pulled?
5. **Name/branding:** "HIMAL AI" display name, repo OpenGPT — lock for manifest/icons? Logo/icon asset or placeholder generated?
6. **Sync:** ✅ **Decided 2026-12-10 (v0.2):** multi-device from Phase 1 (Neon source of truth + Dexie cache/outbox, §4.1). Realtime push between open devices is a later enhancement; pull-on-open/focus suffices for P1.
7. **Data sensitivity:** anything that must **never** go to cloud providers (local-model-only mode toggle)?

Answers → update this section + design spec "Decisions" log, then re-issue affected phase plan.
