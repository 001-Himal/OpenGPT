# OpenGPT (Windows Desktop App)

**Your AI. Your machine. Your Second Brain.**

A **local-only Windows 10/11 desktop application** built with **Electron 45 + Vite + React 19 + Node 24 (`node:sqlite` + FTS5)**, inspired by ChatGPT Web for natural conversation, brainstorming, study, decision-making, document Q&A, local voice dictation/read-aloud, and persistent personal context—with **zero cloud servers**, **zero sign-in walls**, and **zero file limits**.

> **Status Snapshot (2026-12-19):** Active **OpenGPT v0.1.0** Electron + Vite 8 Windows desktop app (renamed from HIMAL AI while preserving existing `%APPDATA%\himal-ai\` data). Core chat, real incognito `Temporary chat` (`chat:temp`), `/` slash commands, multi-select bulk delete, strict Think ON/OFF toggle, reasoning/tool-loop recovery, two-tier Main vs Temporary Second Brain with cascade delete & gated cross-chat RAG, streaming auto-scroll protection, adaptive-contrast OpenUI, free web search, unlimited project files, and local **Handy Whisper STT + Kokoro-82M TTS** are implemented (12 Vitest suites / 65 tests passing).

---

## Documentation

| Doc | Purpose |
|---|---|
| [`prd.md`](prd.md) | Product Requirements: current architecture, SQLite + Hybrid RAG schema, implemented features & repository layout |
| [`docs/assistant-interaction-spec.md`](docs/assistant-interaction-spec.md) | Adaptive interaction architecture, intent planner, dynamic system prompt, Personalization toggles & honest completion matrix |
| [`docs/ui-and-components.md`](docs/ui-and-components.md) | Layout, Model Settings, zero-gap Bento grids, OpenUI, Mermaid diagrams, maps, image galleries & study blocks |
| [`docs/second-brain-and-chatgpt-web-plan.md`](docs/second-brain-and-chatgpt-web-plan.md) | Nested Second Brain Grid, contradiction superseding, Brain Chat & Neural Graph |
| [`docs/opencode-v1-architecture.md`](docs/opencode-v1-architecture.md) | OpenCode v2 + OpenRouter `:free` + retry countdown + failover router architecture |
| [`docs/BUILD-WINDOWS.md`](docs/BUILD-WINDOWS.md) | Prerequisites, local data & speech paths, recent changelog, `npm run dev`, tests, and Windows `.exe` packaging |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Superseded legacy web deploy notes (kept for historical reference only) |

---

## Currently Implemented Stack & Features

- **Desktop Runtime:** Electron 45 + Node 24 (`node:sqlite` + FTS5) + Vite 8 + React 19 + TypeScript.
- **Model Routing & Controls (`electron/providers.ts`, `electron/opencode.ts`, `electron/main.ts`, `src/components/chat/model-selector.tsx`):**
  - **OpenRouter `:free` catalog** with dynamic live model discovery (`https://openrouter.ai/api/v1/models`), filtered strictly to `$0` models when paid mode is off.
  - **OpenCode v2** auto-detection/auto-launch (`opencode.exe` server + sandboxed `chat` agent).
  - **Auto-Router On/Off, Strict Wait Timer & Unlimited Model Blacklist:** Top-right **Model Settings** icon lets you toggle **Auto-router On/Off**, set a strict first-response wait timer (`3s`, `5s`, `10s`, or `15s` — waiting the full chosen duration even on early stalls/errors before switching), and permanently block/unblock any number of models (plus quick block buttons in the model dropdown).
  - **Reasoning, Tool-Loop Recovery & Think Toggle (`electron/stream-recovery.ts`, `electron/main.ts`, `electron/opencode.ts`):** Think **OFF** sends `reasoning: { enabled: false }` on OpenRouter with a tight `3,500`-char thinking cap and direct-answer rule; Think **ON** enables deep reasoning (`14,000`-char cap). Caps tool execution (`4` per round / `10` per turn) and trims tool JSON (`4,500` chars), recovers automatically from reasoning-only or preamble-only blank post-tool rounds via forced synthesis → fallback switch, and respects real OpenRouter `supported_parameters` tool-calling capability.
  - **Automatic `429` / timeout / empty-stream failover** across configured non-blacklisted free models/providers, plus direct Groq / Gemini / NVIDIA / DeepSeek / custom OpenAI-compatible support (`%APPDATA%\himal-ai\provider-keys.json`).
- **ChatGPT-Inspired Clean UI & Free-Flow Bento Layout (`src/`):**
  - Collapsible sidebar (`New chat`, `Second Brain`, `Library`, `Projects`, `Pinned`, `Recents`, **Select chats** multi-select bulk delete in row `...` menus, profile/theme menu) where the collapsed logo reveals the expand-sidebar icon on hover/focus without duplicate outer header controls, plus borderless model header, real incognito `Temporary chat` (`chat:temp`), `Canvas` split pane, `/` **slash commands palette** in the composer, scroll-up-safe streaming in both the thread and inner Thought drawer, and `Ctrl+K` full-text search.
  - **Light / Dark / OLED** themes, right-edge `ScrollTimeline`, **zero-gap 6-column Bento Grids (` ```bento `)**, **creamy pastel numbered lists**, **compact OpenUI**, **Mermaid diagrams (` ```mermaid `)**, **interactive OpenStreetMap maps (` ```map `)**, and **attributed web reference image galleries (`search_images` + ` ```images ` Lightbox)** mixed cleanly with natural Markdown prose.
  - **Adaptive Interaction Engine & Personalization Toggles (`electron/interaction-engine.ts`, `src/lib/assistant-prefs.ts`):** Auto-detects task intent/mode (conversation, teaching, brainstorming, research, coding, data, travel/maps) and lets you tweak **Response length**, **Default persona**, **Custom instructions**, and **14 behavior/UI/tool/memory toggles** in **Settings → Personalization** (with live active-profile preview).
  - **Second Brain AI Manager Chat & Neural Brain Graph (`src/components/brain/`):** Dedicated AI chat to audit, merge, or delete unwanted Brain entries using any enabled model, plus an interactive pan/zoom/draggable neuron network graph showing related-context synapses vs isolated clusters.
  - Gemini/Claude/ChatGPT-style **live Thinking & Progress Showcase** with elapsed timer (`Thinking… X.Xs`), source chips, and click-anywhere/click-rail collapse.
- **Local Voice Dictation & Natural Read Aloud (`electron/speech.ts`, `electron/speech_worker.py`, `src/hooks/use-speech.ts`):**
  - **Click-to-record & transcribe** directly in the chat composer using your local **Handy** installation (`transcribe.dll` + `whisper-large-v3-turbo-Q8_0.gguf` on Vulkan GPU).
  - **Natural local Read Aloud** powered by **Kokoro-82M (`kokoro-onnx`)** with 54 selectable male & female voices (American, British, Hindi, and more), playback speed selector (`0.85x`–`1.25x`), chunked prefetch playback, and voice preview in **Settings → Speech**.
- **Unlimited Project Files, Attachment Previews & Local Tools (`electron/db.ts`, `electron/files.ts`, `electron/search.ts`, `electron/tools.ts`):**
  - Unlimited file uploads inside Projects synced locally under `%APPDATA%\himal-ai\projects\<projectId>\files\`.
  - Always-visible file/image attachment chips in chat with a centered **Preview Modal** (`Copy text`, `Open in Canvas`, `Save .txt`).
  - Real PDF (`unpdf`), DOCX (`mammoth`), PPTX/XLSX (`jszip`), text/code parsing, and multimodal `image_url` vision forwarding.
  - Local **Hybrid RAG** (`rag_chunks` + `rag_chunks_fts` BM25 + 128-dim local dense vector cosine similarity) across Project files, chat attachments, and saved memories.
  - Keyless free live **Web Search** (Exa MCP `web_search_exa` + Wikipedia Extracts + DDG Instant + Google News RSS), `fetch_webpage`, `calculate`, sandboxed `run_code` JS VM, `search_documents`, `search_memories`, and `save_memory`.

---

## Quick Start (Windows 10/11)

- **Prebuilt Windows installer (v0.1.0):** https://github.com/001-Himal/OpenGPT/releases/download/v0.1.0/OpenGPT.Setup.0.1.0.exe
- **Releases & CI:** https://github.com/001-Himal/OpenGPT/releases · https://github.com/001-Himal/OpenGPT/actions

```powershell
npm install --legacy-peer-deps
npx tsc --noEmit
npm test
npm run build
npm start
```

See [`docs/BUILD-WINDOWS.md`](docs/BUILD-WINDOWS.md) for dev mode (`npm run dev`), speech runtime paths, GitHub Actions CI/release policy, and `.exe` packaging (`npm run package:win`).
