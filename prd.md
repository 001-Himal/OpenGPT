# OpenGPT — Product Requirements & Architecture Status (Windows Desktop App)

> **Your AI. Your machine. Your Second Brain.**
> A local-only Windows 10/11 desktop conversational AI & Second Brain platform inspired by ChatGPT Web, built for natural conversation, brainstorming, study, planning, document Q&A, local Whisper/Kokoro speech, and deep long-term personal memory.

- **Status:** Implemented Local Windows Desktop Application v0.1.0 (**12 Vitest suites / 65 tests passing**, verified Vite 8 `.mts` code-split + Electron production bundle)
- **Owner:** Himal (single user, personal Windows laptop)
- **Target Platform:** Windows 10 / Windows 11 (`x86_64`)
- **Primary Focus:** **Conversational Assistant + Study Workspace + Nested Second Brain**, NOT an autonomous coding/IDE agent harness.
- **Companion Docs:**
  - [Agent Instructions](AGENTS.md)
  - [Adaptive Interaction Spec & Status](docs/assistant-interaction-spec.md)
  - [UI, OpenUI & Study Components Guide](docs/ui-and-components.md)
  - [Second Brain & Conversational Architecture](docs/second-brain-and-chatgpt-web-plan.md)
  - [OpenCode & Multi-Provider Router](docs/opencode-v1-architecture.md)
  - [Windows Build & Packaging Guide](docs/BUILD-WINDOWS.md)

---

## 1. Implemented Capabilities (Verified in Codebase & Tests)

| Capability | Current Implementation | Where |
|---|---|---|
| **Local Electron Desktop Shell** | Electron 45 + Vite 8 + React 19 + Node 24 (`node:sqlite` + FTS5) + Windows Tray + `Alt+Space` global companion window | [electron/main.ts](electron/main.ts), [electron/preload.ts](electron/preload.ts) |
| **ChatGPT-Style Desktop UI & Canvas Auto-Hide** | Collapsible sidebar (logo hover-to-expand when collapsed; **auto-hidden when Canvas opens**), clean `New chat` Home reuse (no empty duplicate DB rows on repeated clicks), **Select chats** multi-select bulk delete, `/` **slash commands** palette (18 modes/creators/actions), scroll-up-safe streaming in main thread & Thought drawer, `Brain`, `Library`, `Projects`, `Pinned`, `Recents`, clean borderless model header, real incognito `Temporary chat` (`chat:temp`), top-right **Model Settings** popover (Auto-router toggle, strict wait timer, unlimited model blacklist + picker), `Ctrl+K` search, `ScrollTimeline`, `Light` / `Dark` / `OLED` / `System` themes | [src/components/sidebar/app-shell.tsx](src/components/sidebar/app-shell.tsx), [src/components/sidebar/desktop-sidebar.tsx](src/components/sidebar/desktop-sidebar.tsx), [src/components/sidebar/conversation-list.tsx](src/components/sidebar/conversation-list.tsx), [src/components/chat/composer.tsx](src/components/chat/composer.tsx), [src/lib/slash-commands.ts](src/lib/slash-commands.ts) |
| **Unified Thinking & Activity Breathing Pill** | Single compact collapsible status pill (`Thinking… Xs` / `Thought for Xs · N steps · M sources`) with a 2-line breathing preview before output begins, auto-collapsing into one clickable rail + drawer on response start | [src/components/chat/message-item.tsx](src/components/chat/message-item.tsx) |
| **Adaptive Interaction Engine & Personalization Toggles** | Automatic intent classification & response planning (`electron/interaction-engine.ts`), dynamic system prompt spec, Custom instructions, Response length (`concise`/`balanced`/`detailed`), Default persona (`natural`/`teacher`/`engineer`/`socratic`/`concise_pro`), and 14 persisted toggles controlling teaching helpers, Rich UI, pastel accents, quizzes, diagrams, maps, web image search, web search, code tools, memory & Brain Dreaming | [electron/interaction-engine.ts](electron/interaction-engine.ts), [src/lib/assistant-prefs.ts](src/lib/assistant-prefs.ts), [src/components/modals/settings-modal.tsx](src/components/modals/settings-modal.tsx) |
| **Balanced Prose, Bento, OpenUI, Diagrams, Maps & Images** | Prose-first generation mixing natural Markdown (creamy pastel `<ol>` pills) with zero-gap 6-col Bento grids (` ```bento `), transparent-host OpenUI (` ```openui `), sandboxed SVG Mermaid diagrams (` ```mermaid `), interactive OpenStreetMap maps (` ```map `), attributed Wikimedia/Openverse reference galleries + Lightbox (`search_images` + ` ```images `), **instant-reveal ` ```quiz ` MCQs**, and **persistent ` ```checklist ` trackers** — zero horizontal scroll inside cards | [src/lib/bento-layout.ts](src/lib/bento-layout.ts), [src/components/ui-blocks/bento-block.tsx](src/components/ui-blocks/bento-block.tsx), [src/components/ui-blocks/openui-block.tsx](src/components/ui-blocks/openui-block.tsx), [src/components/ui-blocks/mermaid-block.tsx](src/components/ui-blocks/mermaid-block.tsx), [src/components/ui-blocks/map-block.tsx](src/components/ui-blocks/map-block.tsx), [src/components/ui-blocks/image-gallery-block.tsx](src/components/ui-blocks/image-gallery-block.tsx) |
| **Multi-Provider Free Router, Recovery & Think Toggle** | OpenRouter `:free` discovery (accurate `supported_parameters` tool-calling detection), OpenCode v2 (`chat` sandbox agent + empty-idle error detection), Groq / Gemini / NVIDIA / DeepSeek / custom OpenAI-compatible, unlimited `blacklistedModels` enforcement, explicit `autoRouterEnabled` On/Off toggle, strict `autoSwitchTimeoutSec` (`3s`–`15s`) wait, explicit Think ON (`"high"`) vs OFF (`reasoning: { enabled: false }` on OpenRouter + tight cap), tool-loop caps (`4`/round, `10`/turn, `4,500`-char JSON truncation), reasoning-only & preamble-only post-tool synthesis recovery, and real-time `model-switched` UI sync | [electron/providers.ts](electron/providers.ts), [electron/opencode.ts](electron/opencode.ts), [electron/stream-recovery.ts](electron/stream-recovery.ts), [electron/main.ts](electron/main.ts), [src/components/chat/model-selector.tsx](src/components/chat/model-selector.tsx) |
| **Unified Two-Tier Second Brain, AI Manager & Neural Graph** | Main Brain (core profile always active; `projects/*`, `decisions`, `focus` matched or recalled) vs **Temporary Brain** (`temporary` category excluded from unrelated chats), cascade chat deletion (`brain_entries`, `memories`, `rag_chunks`, `rag_chunks_fts`, `conversation_summaries` + disk sync), unlimited hierarchical categories (`brain_categories`), contradiction superseding, 3-revision auto-prune, atomic `%APPDATA%\himal-ai\brain\` sync, non-blocking post-turn Dreaming (only on non-empty replies), **Brain Chat** curator (`brain:chat`) with auto-refresh & multi-model fallback, and interactive **Neural Graph** popup | [electron/brain.ts](electron/brain.ts), [electron/db.ts](electron/db.ts), [src/components/brain/brain-view.tsx](src/components/brain/brain-view.tsx), [src/components/brain/brain-chat-modal.tsx](src/components/brain/brain-chat-modal.tsx), [src/components/brain/brain-graph-modal.tsx](src/components/brain/brain-graph-modal.tsx) |
| **Cross-Chat Reference, Branching & Quote-Reply** | `< 1 / 2 >` version switching for both edited user turns AND regenerated assistant replies, highlight-text floating `"Quote in reply"` popover, conversation summaries (`conversation_summaries`), and Hybrid RAG over past messages | [src/components/chat/message-item.tsx](src/components/chat/message-item.tsx), [src/components/chat/message-list.tsx](src/components/chat/message-list.tsx), [electron/db.ts](electron/db.ts) |
| **Unlimited Project Files & Preview Modal** | Unlimited uploads (`PDF` via `unpdf`, `DOCX` via `mammoth`, `PPTX`/`XLSX` via `jszip`, TXT/code/images) under `%APPDATA%\himal-ai\projects\<id>\files\`, persistent attachment chips, centered Preview Modal, and multimodal `image_url` vision forwarding | [electron/db.ts](electron/db.ts), [electron/files.ts](electron/files.ts), [src/components/ui/file-preview-modal.tsx](src/components/ui/file-preview-modal.tsx) |
| **Hybrid Local RAG & Keyless Free Search / Speech** | SQLite `rag_chunks` + `rag_chunks_fts` (BM25) + 128-dim cosine similarity; parallel Exa MCP, Wikipedia, DDG, Google News RSS (`web_search`, `fetch_webpage`); isolated `node:vm` `run_code`, `calculate`, Brain tools; Whisper/Kokoro local worker + browser TTS/STT fallback | [electron/search.ts](electron/search.ts), [electron/tools.ts](electron/tools.ts), [electron/speech.ts](electron/speech.ts) |

---

## 2. Local SQLite Schema (`%APPDATA%\himal-ai\himal.db`)

Engine: Node 24 built-in `node:sqlite` (`DatabaseSync`, WAL mode + FTS5).

- **Conversations & Messages:**
  - `projects` (`id, name, description, instructions, folder_path, color, created_at, updated_at`)
  - `project_files` (`id, project_id, name, mime_type, size_bytes, kind, storage_path, extracted_text, created_at`)
  - `conversations` (`id, title, project_id, provider_id, model_id, agent_mode, system_instruction, pinned, archived_at, message_count, last_message_at, created_at, updated_at`)
  - `messages` (`id, conversation_id, role, blocks_json, model_used_json, usage_json, edited_from_id, attachments_json, created_at, updated_at`) + `messages_fts`
  - `conversation_summaries` (`conversation_id, title, summary, key_topics_json, message_count, updated_at`)
- **Second Brain & RAG:**
  - `brain_categories` (`id, parent_id, slug, name, description, icon, color, sort_order, created_at, updated_at`)
  - `brain_entries` (`id, category, category_id, topic_key, title, content, status, supersedes_id, superseded_by, source_conversation_id, source_excerpt, event_date, event_time, confidence, created_at, updated_at`)
  - `memories` (`id, layer, kind, subject, content, confidence, source_conversation_id, metadata_json, created_at, updated_at`)
  - `rag_chunks` (`id, source_type, project_id, conversation_id, file_id, title, chunk_index, content, embedding_json, created_at`) + `rag_chunks_fts`
- **Preferences:**
  - `study_mastery` (`id, topic, question_key, correct_count, wrong_count, streak, ease_factor, interval_days, next_review_at, last_reviewed_at, conversation_id, created_at, updated_at`)
  - `settings` (`id, theme, custom_instructions, enter_to_send, default_provider_id, default_model_id, paid_models_enabled, opencode_url, speech_voice, blacklisted_models_json, auto_router_enabled, auto_switch_timeout_sec, assistant_prefs_json, created_at, updated_at`)

---

## 3. Repository Structure

```text
d:\OPENGPT\
├── electron/                   # Electron 45 Main & Preload Node.js backend
│   ├── brain.ts                # Nested Second Brain CRUD, contradiction supersede, Dreaming & brain/ sync
│   ├── db.ts                   # node:sqlite LocalDatabase, FTS5 + Vector Hybrid RAG, project/brain persistence
│   ├── files.ts                # PDF (unpdf), DOCX (mammoth), PPTX/XLSX (jszip), CSV/TXT parsers
│   ├── main.ts                 # BrowserWindow, Tray, Alt+Space, chat loop, model failover/sync, IPCs
│   ├── opencode.ts             # OpenCode v2 auto-discovery, sandboxed serve SSE & CLI fallback
│   ├── preload.ts              # Typed contextBridge (`window.himal`)
│   ├── providers.ts            # Live OpenRouter :free discovery + LocalProviderKeyStore routing
│   ├── search.ts               # Free live Web Search (Exa MCP, Wikipedia, DDG, Google News RSS)
│   ├── speech.ts               # Local Whisper/Kokoro process manager
│   ├── speech_worker.py        # Python STT/TTS bridge
│   ├── stream-recovery.ts      # Tool-loop caps, JSON truncation, runaway-reasoning & synthesis recovery
│   └── tools.ts                # web_search, fetch_webpage, calculate, run_code, run_python, search_documents, Brain tools
├── src/                        # React 19 + TypeScript + Tailwind v4 UI
│   ├── components/ai-elements/ # Response free-flow markdown/bento/math pipeline (`bento`, `quiz`, `checklist`, `openui`)
│   ├── components/brain/       # BrainView, BrainChatModal (AI curator), BrainGraphModal (interactive neuron graph)
│   ├── components/chat/        # Composer, MessageList, MessageItem, ModelSelector (+ ModelRouterSettingsButton), CanvasPanel, ScrollTimeline, VoiceModeModal
│   ├── components/modals/      # SearchModal, SettingsModal, WorkspaceModals
│   ├── components/sidebar/     # AppShell (Canvas auto-hide), DesktopSidebar, ConversationList
│   ├── components/ui/          # FilePreviewModal, AttachmentChip, Radix UI primitives
│   ├── components/ui-blocks/   # BentoBlock, OpenUIBlock (compact multi-color), InteractiveBlock (QuizCard, ChecklistCard), ChartBlock, CodeBlock, TableBlock, MarkdownBlock
│   ├── lib/                    # blocks.ts (Zod), slash-commands.ts, desktop.ts, context/assemble.ts, data/export-import.ts, providers/, theme.ts
│   └── stores/                 # chat-store.ts, ui-store.ts, settings-store.ts
├── scripts/                    # dev-electron.mjs, start-electron.mjs
├── tests/                      # 12 Vitest suites (65 tests)
├── docs/                       # assistant-interaction-spec.md, BUILD-WINDOWS.md, opencode-v1-architecture.md, second-brain-and-chatgpt-web-plan.md, ui-and-components.md
├── AGENTS.md
├── README.md
├── vite.config.mts             # Native ESM Vite 8 config with Rolldown vendor code-splitting
├── vitest.config.mts           # Native ESM Vitest config
└── prd.md
```

---

## 4. Security & Privacy Guarantees
- All conversations, attachments, project files, Brain folders, and API keys reside locally under `%APPDATA%\himal-ai\`.
- No raw `dangerouslySetInnerHTML` for LLM output — all content flows through `rehype-sanitize`, Zod `ContentBlockSchema`, and `@openuidev/react-lang`.
- `fetch_webpage` blocks private/SSRF hosts; `run_code` executes inside an isolated `node:vm` sandbox; provider API keys are redacted from Renderer IPC.

---

## 5. GitHub Repository, Releases & Future-Agent Notes
- **Public repo:** `https://github.com/001-Himal/OpenGPT` (`main`)
- **Published release:** [`v0.1.0`](https://github.com/001-Himal/OpenGPT/releases/tag/v0.1.0) (`OpenGPT.Setup.0.1.0.exe`, ~154 MB, SHA-256 `bf1cab7425ae32c10176c67cd37d395767292e1b2e10b43936a1ab290d616460`)
- **Tag-only releases:** Normal pushes to `main` trigger only `.github/workflows/ci.yml`. Only pushing a `v*` tag (e.g. `v0.2.0`) or `workflow_dispatch` triggers `.github/workflows/release.yml`.
- **Fresh installs:** Use `npm install --legacy-peer-deps` (`@openuidev/react-headless@0.20.6` vs `zustand@5.1.0`). Keep `typescript` on `5.9.x` unless migrating intentionally.
- **Canonical handoff context:** Start with [`AGENTS.md`](AGENTS.md) for commands, paths, `gh` CLI path, and non-regression invariants.
