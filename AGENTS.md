# Agent Instructions

## Package Manager & Runtime
- Use **npm** (`npm install`) with Node.js v22+/v24+ (`node:sqlite` required) on Windows 10/11.
- Shell is **Windows PowerShell 5.1**: use `;` instead of `&&`.
- Before launching `electron.exe` directly from scripts or terminals inside Electron, clear `ELECTRON_RUN_AS_NODE`: `Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue`.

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

## Key Conventions
- Renderer stays sandboxed; all persistence, keys, search, speech, and LLM HTTP live in `electron/` exposed via `electron/preload.ts` (`window.himal`).
- Vite/Vitest configs use `.mts` (`vite.config.mts`, `vitest.config.mts`) for clean native ESM loading, with Rolldown vendor chunk splitting in `vite.config.mts`.
- Override data directory in isolated smoke runs via `HIMAL_DATA_DIR=<tempDir>` and pass `--user-data-dir=<tempDir>` to Electron.
- Never render model output with `dangerouslySetInnerHTML`; validate persisted/rendered blocks through Zod (`ContentBlockSchema` in `src/lib/blocks.ts`).
- Keep OpenCode casual-chat sessions sandboxed (`%TEMP%\opengpt-opencode-chat`) with workspace tools disabled unless explicitly toggled.
- Never store or return raw provider API keys to Renderer JS or SQLite (`%APPDATA%\himal-ai\provider-keys.json` stays main-process only).
