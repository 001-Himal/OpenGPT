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
4. **Sidebar Toggle & Header Cleanup (`src/components/sidebar/app-shell.tsx`, `src/components/sidebar/desktop-sidebar.tsx`):**
   - When the sidebar is collapsed, hovering over the sidebar logo reveals the expand-sidebar icon; when expanded, the collapse button sits at the right end of the sidebar top row.
   - Removed duplicate outer header sidebar-toggle and **New chat** buttons outside the sidebar (keeping only `"Show sidebar"` when Canvas hides the sidebar).
5. **Model Blacklist & Configurable Auto-Switch Timer (`src/components/chat/model-selector.tsx`, `src/stores/chat-store.ts`, `electron/db.ts`, `electron/main.ts`):**
   - Replaced the top-right Share icon with a compact **Model Settings** icon opening a popover to block the active model permanently (`blacklistedModels`) or unblock models, and set the auto-switch timeout (`3s`, `5s`, `10s`, `15s`, or `Off`).
   - Enforced `blacklistedModels` across `resolveModel()`, `conversations:create`, preflight routing, `model-resolved`, and `freeFallbacks`.
   - Added exact `Promise.race` deadline enforcement and empty-stream fallback (plus `Off` disablement and Windows `taskkill` cleanup in `electron/opencode.ts`).
6. **Second Brain AI Manager Chat & Neural Graph (`electron/brain.ts`, `src/components/brain/brain-chat-modal.tsx`, `src/components/brain/brain-graph-modal.tsx`):**
   - Added **Brain Chat** (`brain:chat` IPC) with its own model selector to audit, add, merge, or delete unwanted Second Brain entries directly.
   - Added an interactive **Neural Graph** popup visualizing core, category hubs, color-coded entry neurons, and related-context synapses vs isolated clusters with pan/zoom/drag, search highlighting, and quick delete.
7. **Free-Flow Bento Grid & Compact Multi-Color OpenUI (`src/components/ui-blocks/bento-block.tsx`, `src/components/ai-elements/response.tsx`, `src/components/ui-blocks/openui-block.tsx`):**
   - Added 6-column responsive ` ```bento ` grids and sized ` ```openui ` modules (`// size: third|half|wide|full`) flowing naturally before, between, and after Markdown prose with varied non-red accents and live streaming support.

---

## 4. Development, Testing & Build Workflow

```powershell
# Install dependencies
npm install

# TypeScript strict check
npx tsc --noEmit

# Run Vitest unit & SQLite/RAG/provider tests (8 test files, 42 tests)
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

## 5. Packaging Windows `.exe` Installer

```powershell
# Build Vite + Electron and package NSIS Windows installer
npm run package:win
```

Output installer is emitted under `release/`.
