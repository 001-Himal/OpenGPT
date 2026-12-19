# OpenGPT — Multi-Provider & OpenCode v2 Desktop Router Architecture

> **Architecture Snapshot:** OpenGPT routes all LLM inference strictly through Electron's main process (`electron/providers.ts`, `electron/opencode.ts`, `electron/main.ts`) across **OpenRouter (`:free` live discovery)**, **OpenCode v2**, **Groq**, **Google Gemini**, **NVIDIA NIM**, **DeepSeek**, and **Custom OpenAI-compatible** endpoints (Ollama, LM Studio, local servers). Credentials remain on disk in `%APPDATA%\himal-ai\provider-keys.json` or OpenCode local auth and are never exposed to Renderer JS or SQLite.

---

## 1. Unified Conversational Routing & Failover (`electron/providers.ts` & `electron/main.ts`)

1. **OpenRouter Free Catalog Discovery:**
   - Fetches `https://openrouter.ai/api/v1/models` (cached cleanly) and enforces strictly `$0` / `:free` text models when Paid Models are disabled.
   - Infers vision (`input_modalities` includes `"image"` / `-vl` / `gemma-4`), reasoning support (`supported_parameters` includes `"reasoning"` / `"include_reasoning"`), and accurate `toolCalling` (`params.length === 0 ? true : params.includes("tools")`).
2. **Pre-Flight Outdated/Blacklisted Model Upgrade & Concrete Fallback Order:**
   - Before starting a turn, if the conversation's saved `providerId` / `modelId` is missing, disabled, or in `settings.blacklistedModels`:
     - When `autoRouterEnabled` is **On**, `electron/main.ts` switches to the top enabled non-blacklisted free fallback (`google/gemma-4-31b-it:free` -> `meta-llama/llama-3.3-70b-instruct:free` -> `z-ai/glm-5.3:free` -> `gemini-2.5-flash` -> `llama-3.3-70b-versatile` -> `openrouter/free`), persists the update via `db.updateConversation`, and emits `model-switched`.
     - When `autoRouterEnabled` is **Off**, no automatic switch occurs; `electron/main.ts` surfaces a clear error if the chosen model is blacklisted or disabled.
3. **Harness-Grade Retry Countdown, `Retry-After`, Quota Detection & Strict Failover Timer (`electron/main.ts`, `src/lib/providers/openai-compatible.ts`, `electron/opencode.ts`):**
   - `openai-compatible.ts` parses `retry-after-ms` / `retry-after` headers, extracts upstream JSON error messages (and inline SSE `{"error":...}` events), and classifies transient (`429` / `5xx` / network drop) vs non-retryable / `quotaExhausted` (`free-limit` / `provider.quota`) errors.
   - Before switching models (and even when Auto-router is **Off**), `electron/main.ts` runs up to **4 same-model retries** with an increasing backoff schedule (`1.5s`, `2.5s`, `4s`, `6s` + jitter, or `Retry-After`) and a live **1-second countdown pill** (`"Rate limited … next try in Xs (2/4)…"`).
   - When `autoRouterEnabled` is **On** (`3s`, `5s`, `10s`, or `15s`), `electron/main.ts` only switches after the same-model retries are exhausted (or stall/non-retryable quota) **and** never before `attemptDeadline` (`autoSwitchTimeoutSec * 1000`), waiting any remaining seconds via `waitWithCountdown` (cancellable anytime via Stop).
   - `electron/opencode.ts` passes `--standalone` in `streamViaCli` so the sandboxed `chat` agent runs cleanly without conflicting with the background service, and surfaces OpenCode Zen `provider.quota` (`free-limit`) refusals cleanly without wasteful retries.
   - `electron/main.ts` maintains in-memory temporary cooldowns (`modelCooldowns`): `429` cools down that model for `45s+` (respecting `Retry-After`), and `opencode/*` `quotaExhausted` cools down the `opencode/*` free pool for `10m` so Auto-router jumps straight to non-quota'd providers (`openrouter`, `groq`, `gemini`, `numes/*`, etc.).
   - `runPostTurnBrainDream()` (`electron/brain.ts`) keeps local deterministic extraction + summaries on every turn while skipping hidden LLM extraction calls on `opencode` and OpenRouter `:free` models (and throttling non-free background calls to once per `90s`), eliminating 2x free-tier rate-limit drain. Simple greetings (`preferPlainProse`) also omit tool schemas to cut prompt tokens.
   - On failover, `electron/main.ts` rebuilds `loopMessages[0]` with the new active model's real name/ID, persists the new model on the conversation row, emits `model-switched` live to `<ModelSelector>`, and retries.
   - When OpenAI-compatible SSE chunks (`src/lib/providers/openai-compatible.ts`) return a resolved underlying `parsed.model` (e.g., `openrouter/free` resolving to a concrete upstream model), `electron/main.ts` checks `isModelBlacklisted()` and either switches away if blocked or updates `activeModelId`, SQLite, and the UI header in real time.
4. **Separated Reasoning, Think Toggle, Tool-Loop Caps & Synthesis Recovery (`electron/stream-recovery.ts`, `electron/main.ts`):**
   - `src/lib/providers/openai-compatible.ts` extracts `delta.reasoning_content`, `delta.reasoning`, `delta.reasoning_details`, and inline `<think>...</think>` / `<thought>...</thought>` tags into `reasoning-delta`, and forwards `finishReason` on `done`.
   - Think **ON** sends `reasoningEffort: "high"` (`14,000`-char reasoning guard). Think **OFF** sends `reasoningEffort: "none"` (`reasoning: { enabled: false }` on OpenRouter) with a tight `3,500`-char guard and direct-answer rule.
   - Tool execution is capped at `4` calls/round and `10` calls/turn (`MAX_TOOL_CALLS_PER_ROUND`, `MAX_TOTAL_TOOL_CALLS`), with each tool result trimmed to `4,500` chars (`truncateToolResultJson`). Reasoning-only and preamble-only blank post-tool rounds trigger forced no-tools synthesis → fallback switch → clear error.

---

## 2. OpenCode v2 Bridge (`electron/opencode.ts`)

1. **Auto-Detection & Managed Local Server:**
   - Discovers `opencode.exe` on Windows, checks `opencode service status` (or auto-starts `opencode service start`), discovers providers/models (`opencode api provider.list` + `opencode models`), and connects `/api/event` SSE **before** posting prompts so reasoning, text, and token usage stream immediately.
2. **Sandboxed `chat` Agent Isolation:**
   - Spawns sessions inside an isolated temp sandbox (`%TEMP%\opengpt-opencode-chat`) with `.opencode/agents/chat.md` (`effect: deny` on workspace/shell tools) so OpenCode acts cleanly as a general conversational assistant without probing local folders. Injects Think ON/OFF directives and converts silent empty `session.idle` finishes into retryable `provider_error` events.
3. **CLI JSON Fallback:**
   - Falls back to `opencode run --format json --agent chat --model <id> --thinking` if SSE session creation fails.

---

## 3. Main-to-Renderer IPC Surface (`electron/preload.ts` ↔ `src/lib/desktop.ts`)

| Domain | IPC Channels | Purpose |
|---|---|---|
| **Models & OpenCode** | `models:list`, `opencode:status`, `opencode:launch` | Live catalog, OpenCode connection probe, one-click service launch |
| **Conversations & Chat** | `conversations:list/create/update/delete/search`, `messages:list/deleteFrom/updateUser`, `chat:send`, `chat:stop`, `chat:temp`, `chat:event` | Local CRUD, cascade delete to Brain/RAG, real incognito temp chat (`chat:temp`), streaming (`text-delta`, `reasoning-delta`, `step`, `usage`, `model-switched`, `done`, `error`) |
| **Second Brain** | `brain:list`, `brain:upsertEntry`, `brain:deleteEntry`, `brain:upsertCategory`, `brain:deleteCategory`, `brain:openFolder`, `brain:chat` | Nested Second Brain CRUD, AI curator chat, contradiction trace, Explorer folder open |
| **Projects & Files** | `projects:list/upsert/delete`, `projects:listFiles/addFile/deleteFile`, `files:parse/readPreview` | Unlimited project knowledge files, PDF/DOCX/PPTX/XLSX parsing, centered preview |
| **Memories, Settings & Speech** | `memories:*`, `settings:get/save`, `speech:status/transcribe/tts`, `data:export/import/wipe` | Legacy memories sync, app settings (blacklist & timeout), local Whisper/Kokoro bridge, JSON + ChatGPT import |
