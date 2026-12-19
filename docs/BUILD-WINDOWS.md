# OpenGPT — Windows Desktop Build & Packaging Guide

> **Target:** Local-only Windows 10 / Windows 11 (`x86_64`) desktop application built with **Electron 45 + Vite 8 + React 19 + Node 24 (`node:sqlite` + FTS5)**.

---

## 1. Prerequisites (Windows 10/11)

1. **Node.js (v22+ / v24+)** and **npm**.
2. **At least one free/local model source** (configured inside the app **Settings → Providers & Keys**, or via OpenCode CLI):
   - **OpenRouter API Key** (free `:free` models auto-discovered live — `$0` enforced when Paid Models toggle is off).
   - **OpenCode CLI v2** (`opencode --version` >= `2.0.18`), authenticated via `opencode` -> `/connect` or `%USERPROFILE%\.config\opencode\opencode.json`.
   - Or **Ollama** / **LM Studio** / **Groq** / **Google Gemini Free Tier** / **Custom OpenAI-compatible** endpoint.
3. **Optional Local Speech Engines (Configured):**
   - **Handy** (`%LOCALAPPDATA%\Programs\Handy\transcribe.dll` + `whisper-large-v3-turbo-Q8_0.gguf`) for local Vulkan-accelerated microphone dictation.
   - **Kokoro-82M ONNX** (`%APPDATA%\himal-ai\speech\venv` + `kokoro-v1.0.int8.onnx` + `voices-v1.0.bin`) for natural local Read Aloud voices.

---

## 2. Local Data & Speech Runtime Locations

All user data stays strictly on this Windows machine (existing `%APPDATA%\himal-ai\` data is preserved automatically across the OpenGPT rename; override root with `HIMAL_DATA_DIR`):
- **SQLite Database (FTS5 + Hybrid Vector RAG):** `%APPDATA%\himal-ai\himal.db`
- **In-Chat Uploaded Attachments:** `%APPDATA%\himal-ai\attachments\`
- **Unlimited Project Files & Extracted Text Mirrors:** `%APPDATA%\himal-ai\projects\<projectId>\files\`
- **Provider API Keys:** `%APPDATA%\himal-ai\provider-keys.json` (main-process only, redacted from Renderer)
- **Second Brain Folder Sync:** `%APPDATA%\himal-ai\brain\`
- **Local TTS Runtime & Models (Kokoro-82M):**
  - Python venv (`kokoro-onnx`, `onnxruntime`, `numpy`, `espeakng-loader`): `%APPDATA%\himal-ai\speech\venv\`
  - ONNX model & voice pack (`kokoro-v1.0.int8.onnx`, `voices-v1.0.bin`): `%APPDATA%\himal-ai\speech\models\`
- **Local Whisper STT (via Handy):**
  - Native DLLs (`transcribe.dll`, `ggml-vulkan.dll`, `ggml.dll`): `%LOCALAPPDATA%\Programs\Handy\`
  - GGUF model (`whisper-large-v3-turbo-Q8_0.gguf`): auto-resolved from `%APPDATA%\com.pais.handy\settings_store.json` and `%USERPROFILE%\.cache\huggingface\hub\models--handy-computer--whisper-large-v3-turbo-gguf\`

---

## 3. Summary of Recent Changes (2026-12-17)

1. **Handy Whisper Microphone Dictation (`electron/speech.ts`, `electron/speech_worker.py`, `src/hooks/use-speech.ts`, `src/components/chat/composer.tsx`):**
   - Clicking the microphone button in the composer captures microphone audio via Web Audio, downsamples to 16 kHz mono Float32 PCM, and transcribes locally using Handy's `transcribe.dll` and `whisper-large-v3-turbo-Q8_0.gguf` directly into the input box.
   - Electron main grants `"media"` permission in `electron/main.ts` and keeps a persistent Python speech worker alive across turns.
2. **Natural Local Read Aloud with Kokoro-82M (`src/hooks/use-speech.ts`, `src/components/modals/settings-modal.tsx`, `src/stores/ui-store.ts`):**
   - Replaced robotic system Web Speech synthesis with local `kokoro-onnx` (`kokoro-v1.0.int8.onnx` + `voices-v1.0.bin`, 54 voices).
   - Added chunked + prefetched playback for smooth multi-sentence reading and clean cancellation.
   - Upgraded **Settings → Speech** with Whisper/Kokoro readiness cards, grouped male & female voice selection (American, British, Hindi, etc.), playback speed selector (`0.85x`–`1.25x`), and **Test voice** preview.
3. **OpenGPT Rename & Data Preservation:**
   - Renamed UI surfaces, HTML `<title>`, window/tray titles, prompts, and export filenames from `HIMAL AI` to **OpenGPT** while preserving `%APPDATA%\himal-ai\` DB/keys and migrating localStorage keys.
4. **Sidebar Toggle, Header Cleanup & Clean New Chat Flow (`src/components/sidebar/app-shell.tsx`, `src/components/sidebar/desktop-sidebar.tsx`, `src/components/sidebar/conversation-list.tsx`):**
   - When the sidebar is collapsed, hovering over the sidebar logo reveals the expand-sidebar icon; when expanded, the collapse button sits at the right end of the sidebar top row.
   - Removed duplicate outer header sidebar-toggle and **New chat** buttons outside the sidebar (keeping only `"Show sidebar"` when Canvas hides the sidebar).
   - Clicking **New chat** returns directly to the empty Home composer (`activeConversationId = null`) and prunes/hides unsent empty `"New chat"` drafts rather than flooding SQLite and the sidebar with duplicate empty `"New chat"` rows; a real conversation is created only once a first message is sent (`handleHomeSend`).
5. **Auto-Router On/Off Toggle, Strict Wait Timer & Unlimited Model Blacklist (`src/components/chat/model-selector.tsx`, `src/stores/chat-store.ts`, `electron/db.ts`, `electron/main.ts`):**
   - Replaced the top-right Share icon with a compact **Model Settings** icon opening a popover with an explicit **Auto-router On/Off** switch, wait timeout buttons (`3s`, `5s`, `10s`, `15s`), unlimited blocked-model management (**Block current**, **+ More** searchable model picker, scrollable list with **Unblock all**, plus per-row quick **Block** buttons in the left `<ModelSelector>` dropdown).
   - Enforced `blacklistedModels` across `resolveModel()`, `conversations:create`, preflight routing, `model-resolved`, and `freeFallbacks` with no 3-model limit.
   - Enforced exact `attemptDeadline` waiting (`waitWithSignal` + `Promise.race`) so stalls, early `rate_limited` / `provider_error` failures, and empty streams wait the full selected timer before switching, and turning Auto-router **Off** keeps execution strictly on the chosen model.
6. **Second Brain AI Manager Chat & Neural Graph (`electron/brain.ts`, `src/components/brain/brain-chat-modal.tsx`, `src/components/brain/brain-graph-modal.tsx`):**
   - Added **Brain Chat** (`brain:chat` IPC) with its own model selector to audit, add, merge, or delete unwanted Second Brain entries directly.
   - Added an interactive **Neural Graph** popup visualizing core, category hubs, color-coded entry neurons, and related-context synapses vs isolated clusters with pan/zoom/drag, search highlighting, and quick delete.
7. **Balanced Prose-First Bento Grids & Transparent OpenUI (`electron/main.ts`, `src/components/ui-blocks/bento-block.tsx`, `src/components/ai-elements/response.tsx`, `src/components/ui-blocks/openui-block.tsx`):**
   - Added 6-column responsive ` ```bento ` grids and sized ` ```openui ` modules (`// size: third|half|wide|full`) flowing naturally before, between, and after Markdown prose with varied non-red accents and live streaming support.
   - Replaced the verbose `OPENUI_OFFICIAL_SYSTEM_PROMPT` injection in `electron/main.ts` with concise prose-first guidance so models write normal Markdown text mixed with small focused cards/widgets rather than wrapping whole replies inside one giant outer UI container.
   - Updated `OpenUIBlock` (`hasInnerCards`) so card-grid OpenUI blocks render with a transparent outer host (`bg-transparent p-0`) and no redundant outer box/background.
8. **Adaptive Interaction Engine, Personalization Toggles & Rich Media Blocks (2026-12-18):**
   - Added `electron/interaction-engine.ts` (`classifyIntent`, `buildInteractionSystemPrompt`), `src/lib/assistant-prefs.ts`, and `settings.assistant_prefs_json` in `electron/db.ts`.
   - Upgraded **Settings → Personalization** with Response length, Default persona, active profile preview, Reset defaults, and 14 behavior/UI/tool/memory toggles.
   - Added `search_images` (Wikimedia Commons + Openverse keyless attributed image search), `ImageGalleryBlock` (with Lightbox), `MermaidBlock` (sandboxed SVG data URI), and `MapBlock` (interactive OpenStreetMap slippy tile map with pins & route polylines).
   - Added `docs/assistant-interaction-spec.md` with the adapted system specification and honest completion matrix.
9. **Production Hardening, Think Toggle, Brain Privacy, UX & Build Polish (2026-12-19):**
   - **Stream & Tool-Loop Recovery (`electron/stream-recovery.ts`, `electron/main.ts`, `src/lib/providers/openai-compatible.ts`):** Added `finishReason` capture, runaway-reasoning abort (`14,000` chars Think ON / `3,500` Think OFF), tool execution caps (`4`/round, `10`/turn), `truncateToolResultJson` (`4,500` chars), forced no-tools synthesis pass for reasoning-only and preamble-only blank post-tool rounds, and `roundBody` preservation in `tool_calls` turns.
   - **Think Toggle & Provider Accuracy (`electron/main.ts`, `electron/providers.ts`, `electron/opencode.ts`):** Think OFF explicitly sends `reasoning: { enabled: false }` on OpenRouter with a direct-answer instruction; OpenRouter free catalog respects `supported_parameters` (`toolCalling`) without `|| true`; OpenCode detects empty-idle silent completes and honors Think mode directives.
   - **Real Incognito Temporary Chat (`chat:temp`):** Replaced the mock echo stub in `src/App.tsx` with a real zero-persistence, zero-Brain IPC stream (`electron/main.ts`, `electron/preload.ts`, `src/lib/desktop.ts`).
   - **Brain Chat Auto-Refresh & Fallback (`electron/brain.ts`, `src/components/brain/brain-chat-modal.tsx`):** Auto-retries `fetchModels(true)` on empty cache, adds Refresh button & error states, uses `reasoningEffort: "none"`, synthesizes reasoning-only replies, and falls back across up to 2 healthy models.
   - **Cross-Chat Isolation, Two-Tier Second Brain & Cascade Delete (`electron/db.ts`, `electron/brain.ts`, `electron/tools.ts`, `electron/main.ts`):** Strictly scoped `searchRag` FTS5, vector, and recency queries to `conversationId` & `sourceTypes`; seeded `temporary` (**Temporary Brain**) tier; restricted default Main Brain injection to core profile categories (`identity`, `language`, `preferences/*`, `food`, `people`) while gating `projects/*`, `decisions`, `focus`, `conversation_summaries`, and `search_memories` behind explicit recall/match; skipped low-importance summaries & empty-body Dreaming; cascaded `deleteConversation` across `brain_entries`, `memories`, `rag_chunks`, `rag_chunks_fts`, and `conversation_summaries` with disk sync.
   - **Scroll Lock, Multi-Select Delete & Slash Commands (`src/components/chat/message-list.tsx`, `src/components/chat/message-item.tsx`, `src/components/sidebar/conversation-list.tsx`, `src/components/chat/composer.tsx`, `src/lib/slash-commands.ts`):** Fixed upward scroll-fight during streaming in both the chat thread and inner Thought box; added **Select chats** multi-select bulk delete in the sidebar `...` menu; added a keyboard-navigable `/` slash commands palette (18 commands).
   - **ESM Configs & Bundle Code-Splitting (`vite.config.mts`, `vitest.config.mts`):** Migrated configs to `.mts` (eliminating Vite/Vitest ESM CJS warnings) and added Rolldown vendor chunk splitting (`vendor-react`, `vendor-openui`, `vendor-charts`, `vendor-katex`, `vendor-markdown`, `vendor-motion`, `vendor-radix`).

---

## 4. Development, Testing & Build Workflow

```powershell
# Install dependencies
npm install --legacy-peer-deps

# TypeScript strict check
npx tsc --noEmit

# Run Vitest unit & SQLite/RAG/provider tests (12 test files, 65 tests)
npm test

# Run the Electron desktop app in dev mode (Vite HMR + Electron main)
npm run dev

# Build production renderer (dist/) + Electron main/preload/speech worker (dist-electron/)
npm run build

# Launch the built production desktop app
npm start
```

> **Note for scripts/subprocesses inside Electron terminals:** Clear `ELECTRON_RUN_AS_NODE` before launching `electron.exe` directly (`Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue`), otherwise Electron boots in plain Node mode.

---

## 5. Packaging Windows `.exe` Installer & GitHub Releases

```powershell
# Build Vite + Electron and package NSIS Windows installer locally
npm run build
npx electron-builder --win --publish never
```

Output installer is emitted under `release/`.

### Automated GitHub Actions (Public Repo: `https://github.com/001-Himal/OpenGPT`)
- **CI (`.github/workflows/ci.yml`):** Runs on every push/PR to `main` (`npm install --legacy-peer-deps`, `npx tsc --noEmit`, `npm test`, `npm run build`). Does **not** cut a release.
- **Release Windows Installer (`.github/workflows/release.yml`):** Runs **only** on `v*` tag push or manual `workflow_dispatch`. Builds with `--publish never`, excludes `*__uninstaller*`, and publishes the `.exe` via `gh release create` (or `gh release upload --clobber` if the release already exists).
- **Published v0.1.0:** https://github.com/001-Himal/OpenGPT/releases/tag/v0.1.0 (`OpenGPT.Setup.0.1.0.exe`, SHA-256 `bf1cab7425ae32c10176c67cd37d395767292e1b2e10b43936a1ab290d616460`).
- **Known maintenance notes:**
  - Keep `typescript` on `5.9.x` unless doing an intentional major migration (Dependabot `typescript 7.0.2` PR fails CI).
  - Non-blocking GitHub Actions annotation notes Node.js 20 deprecation for `actions/checkout@v4` and `actions/setup-node@v4` (safe to bump when merging Dependabot action updates).
