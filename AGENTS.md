# Agent Instructions

## Package Manager & Runtime
- Use **npm** (`npm install --legacy-peer-deps` — needed in CI/fresh installs due to `@openuidev/react-headless@0.20.6` vs `zustand@5.1.0` peer range) with Node.js v22+/v24+ (`node:sqlite` required) on Windows 10/11.
- Shell is **Windows PowerShell 5.1**: use `;` instead of `&&`, no POSIX `rg`/`head`/`tail` (use `Select-String`).
- Before launching `electron.exe` directly from scripts or terminals inside Electron, clear `ELECTRON_RUN_AS_NODE`: `Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue`.

## Repository & Release Workflow
- **Public GitHub repo:** `https://github.com/001-Himal/OpenGPT` (branch `main`, owner `001-Himal`).
- **Current published release:** `v0.1.0` (`OpenGPT.Setup.0.1.0.exe`, ~154 MB, SHA-256 `bf1cab7425ae32c10176c67cd37d395767292e1b2e10b43936a1ab290d616460`) at `https://github.com/001-Himal/OpenGPT/releases/tag/v0.1.0`.
- **Release policy (CRITICAL):** Regular pushes to `main` ONLY run `.github/workflows/ci.yml` (typecheck, Vitest, build). Do **NOT** create a release tag for routine commits — `.github/workflows/release.yml` builds & publishes Windows NSIS `.exe` **only** when a `v*` tag is pushed (e.g. `v0.2.0` after explicit user approval) or via `workflow_dispatch`.
- `release.yml` runs `npx electron-builder --win --publish never` (so `electron-builder` does not fail asking for `GH_TOKEN`), filters out `*__uninstaller*`, and uploads via `gh release create` / `gh release upload --clobber`.
- `gh` CLI v2.108.0 is installed at `C:\Program Files\GitHub CLI\gh.exe` (authenticated as `001-Himal`).
- Keep `typescript` on `5.9.x` unless intentionally migrating (Dependabot's `typescript 7.0.2` PR fails CI checks).

## Commands
| Task | Command |
|---|---|
| TypeScript check | `npx tsc --noEmit` |
| Run all tests (12 files, 65 tests) | `npm test` |
| Run single test file | `npx vitest run tests/db.test.ts` |
| Dev mode (Vite HMR + Electron) | `npm run dev` |
| Production build (`dist/` + `dist-electron/`) | `npm run build` |
| Launch built desktop app | `npm start` |
| Package Windows NSIS installer | `npm run package:win` |

## Architecture & Docs
| Need | File |
|---|---|
| Overview & quick start | `README.md` |
| Product requirements & schema | `prd.md` |
| Windows build & paths | `docs/BUILD-WINDOWS.md` |
| Model routing & IPC contract | `docs/opencode-v1-architecture.md` |
| Second Brain & RAG engine | `docs/second-brain-and-chatgpt-web-plan.md` |
| Adaptive interaction spec & status | `docs/assistant-interaction-spec.md` |
| UI blocks, OpenUI & theming | `docs/ui-and-components.md` |

## Key Conventions & Non-Regression Invariants
- Renderer stays sandboxed; all persistence, keys, search, speech, and LLM HTTP live in `electron/` exposed via `electron/preload.ts` (`window.himal`).
- Vite/Vitest configs use `.mts` (`vite.config.mts`, `vitest.config.mts`) for clean native ESM loading, with Rolldown vendor chunk splitting in `vite.config.mts` (`index` ~376 kB raw / 98 kB gzip; heavy libs split into `vendor-react`, `vendor-katex`, `vendor-charts`, `vendor-openui`).
- Override data directory in isolated smoke runs via `HIMAL_DATA_DIR=<tempDir>` and pass `--user-data-dir=<tempDir>` to Electron.
- Never render model output with `dangerouslySetInnerHTML`; validate persisted/rendered blocks through Zod (`ContentBlockSchema` in `src/lib/blocks.ts`).
- Keep OpenCode casual-chat sessions sandboxed (`%TEMP%\opengpt-opencode-chat`) with workspace tools disabled unless explicitly toggled.
- Never store or return raw provider API keys to Renderer JS or SQLite (`%APPDATA%\himal-ai\provider-keys.json` stays main-process only).
- **Cross-chat & RAG isolation:** Never re-introduce `OR source_type IN ('memory', 'brain_entry', 'chat_message')` inside `searchRag` when `conversationId` is set (`electron/db.ts`); keep `search_memories`, `conversation_summaries`, and non-core Brain categories (`projects/*`, `decisions`, `focus`) gated behind `shouldIncludeCrossChatRecall()` or strong topic match (`electron/brain.ts`, `electron/tools.ts`).
- **Second Brain tiers & cascade delete:** Keep `temporary` (**Temporary Brain**) excluded from unrelated chats, run post-turn Dreaming only when `accumulatedBody.trim().length > 0`, and keep `deleteConversation()` cascading across `brain_entries`, `memories`, `rag_chunks`, `rag_chunks_fts`, and `conversation_summaries` (+ `syncBrainToDisk`).
- **Stream/tool recovery & Think toggle:** Keep `reasoningEffort: "none"` (`reasoning: { enabled: false }` on OpenRouter + `3,500`-char cap) vs `"high"` (`14,000`-char cap), tool caps (`4`/round, `10`/turn, `4,500`-char JSON truncation), preamble-only blank post-tool round recovery (`electron/stream-recovery.ts`), and accurate OpenRouter `toolCalling` (`params.length === 0 ? true : params.includes("tools")` in `electron/providers.ts`).
- **Real Temporary Chat & UX invariants:** Temporary Chat must use the zero-persistence `chat:temp` IPC (no mock echo stubs). Keep upward-scroll detection in both `message-list.tsx` (`stickToBottomRef`) and `message-item.tsx` (`thoughtStickRef`).
- **Git hygiene:** Restart the built Electron app after `npm run build` so updated `dist-electron/main.cjs` loads; if stale Brain topics exist in a user's live `%APPDATA%\himal-ai\himal.db`, delete them via Second Brain / Brain Manager rather than editing user DB files blindly.
