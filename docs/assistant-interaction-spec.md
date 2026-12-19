# OpenGPT — Adaptive Interaction System & Specification

> **Purpose:** Captures the architectural principles, intent-detection pipeline, response block inventory, system behavior specification, and honest completion checklist adapted from the ChatGPT interaction-system blueprint into OpenGPT (`d:\OPENGPT`).

---

## 1. Core Architectural Shift: Interaction Engine > Plain Chatbot

OpenGPT separates **intelligence/planning** from **deterministic rendering**:

```text
User Message
  ↓
Context Retrieval (Working Chat + Persistent Brain + Episodic Summaries + Hybrid RAG)
  ↓
Intent Classification & Response Planner (`electron/interaction-engine.ts`)
  ↓
LLM Reasoning + Gated Tool Selection (`electron/tools.ts`, `electron/main.ts`)
  ↓
Validated Response Blocks & Fences (`src/lib/blocks.ts`, `src/components/ai-elements/response.tsx`)
  ↓
Adaptive UI Renderer (Markdown, Pastel `<ol>`, Bento, OpenUI, Mermaid, Map, Images, Quiz, Checklist, Charts, Code)
```

---

## 2. Dynamic System Prompt & User Toggles

Every prompt is assembled dynamically by `buildInteractionSystemPrompt()` in `electron/interaction-engine.ts`, honoring **Settings → Personalization**:

- **Custom instructions** (high-priority user directive textarea, up to 8,000 chars) + **Preview active profile**.
- **Response length:** `concise` | `balanced` | `detailed`.
- **Default persona:** `natural` | `teacher` | `engineer` | `socratic` | `concise_pro`.
- **14 persisted behavior/UI/tool/memory toggles** (`src/lib/assistant-prefs.ts`, SQLite `settings.assistant_prefs_json`):
  - **Reasoning & Interaction:** `autoIntentEnabled`, `teachingModeHelpers`, `criticalThinkingEnabled`, `avoidTrailingQuestions`
  - **Rich UI & Visual Blocks:** `richUiEnabled`, `pastelColorsEnabled`, `interactiveStudyEnabled`, `diagramsEnabled`, `mapsEnabled`
  - **Tools & Web Grounding:** `imageSearchEnabled`, `webSearchEnabled`, `codeToolsEnabled`
  - **Memory & Second Brain:** `memoryEnabled`, `brainDreamingEnabled`

Disabling a toggle both removes its tool from the active LLM call (`getEnabledDesktopTools`) and instructs the prompt **not** to emit that block type.

---

## 3. Adaptive Response Modes & Minimum-Sufficient Blocks

| Detected Intent(s) | Mode | Minimum Sufficient Blocks |
|---|---|---|
| Brief greeting / simple acknowledgement | `conversational` | Plain `markdown` only (no dashboard chrome) |
| Concept / "how X works" / architecture | `conversational` / `engineering` | `markdown` + `mermaid` (if flow/architecture) |
| "Teach me …" / study guide / ELI5 | `teaching` | Progressive lesson `markdown` + `mermaid` + instant-reveal `quiz` |
| "Quiz me" / MCQ / exam prep | `teaching` | `quiz` + concise explanations |
| Compare / vs / pros & cons | `conversational` | `markdown` + wrapped `table` |
| Research / latest / news / cite | `research` | Live `web_search` / `fetch_webpage` + inline `[title](url)` citations |
| Brainstorm / alternatives / ideas | `brainstorming` | `markdown` + compact `bento` cards + trade-offs |
| Code / debug / refactor / YAML | `engineering` | `code` (Shiki + Copy + Canvas) + root-cause diagnosis |
| Math / dataset / metrics / trend | `data` | `calculate` / `run_code` + KaTeX + `chart` |
| Trip / itinerary / places / route | `conversational` | `markdown` + interactive `map` + `checklist` + `images` |
| Visual reference / UI inspiration / photo | `conversational` | `search_images` tool + attributed `images` gallery & Lightbox |
| Plan / roadmap / milestones / PRD | `conversational` / `document` | `markdown` + persistent `checklist` |

---

## 4. Honest Completion Status Matrix (vs. Blueprint)

| Capability | Status | Where / Notes |
|---|---|---|
| Streaming chat, model switching, Auto-router On/Off, retry countdowns, unlimited blacklist, Think ON/OFF, tool-loop caps & synthesis recovery | **Done** | `electron/main.ts`, `electron/opencode.ts`, `electron/stream-recovery.ts`, `src/components/chat/model-selector.tsx` |
| Real incognito Temporary Chat (`chat:temp`, zero DB / Brain reads or writes) | **Done** | `electron/main.ts`, `electron/preload.ts`, `src/App.tsx` |
| `/` slash commands palette & multi-select bulk chat delete | **Done** | `src/lib/slash-commands.ts`, `src/components/chat/composer.tsx`, `src/components/sidebar/conversation-list.tsx` |
| Scroll-up-safe streaming (main thread + Thought drawer) | **Done** | `src/components/chat/message-list.tsx`, `src/components/chat/message-item.tsx` |
| Intent classifier, dynamic system spec & 14 Personalization toggles + Custom instructions | **Done** | `electron/interaction-engine.ts`, `src/lib/assistant-prefs.ts`, `src/components/modals/settings-modal.tsx` |
| Markdown, GFM, KaTeX math, Shiki code (Copy + Canvas + SVG preview) | **Done** | `src/components/ai-elements/response.tsx`, `src/components/ui-blocks/code-block.tsx` |
| Zero-gap 6-col Bento grid + creamy pastel numbered pills + zero horizontal scroll | **Done** | `src/lib/bento-layout.ts`, `src/components/ui-blocks/bento-block.tsx`, `src/index.css` |
| Compact OpenUI widgets (`@openuidev/react-ui`, transparent multi-card host) | **Done** | `src/components/ui-blocks/openui-block.tsx` |
| Charts (`bar`, `line`, `pie` via Recharts + OpenUI charts) | **Done** | `src/components/ui-blocks/chart-block.tsx` |
| Interactive MCQs (`quiz`) & persistent checklists (`checklist`) | **Done** | `src/components/ui-blocks/interactive-block.tsx` |
| Mermaid diagrams (safe sandboxed SVG data URI, Source/Diagram toggle, Canvas) | **Done** | `src/components/ui-blocks/mermaid-block.tsx` |
| Interactive OpenStreetMap maps (pan/zoom, pastel pins, route polyline, stop list) | **Done** | `src/components/ui-blocks/map-block.tsx` |
| Web reference image search (Wikimedia Commons + Openverse) + attributed Lightbox gallery | **Done** | `electron/search.ts`, `electron/tools.ts`, `src/components/ui-blocks/image-gallery-block.tsx` |
| Unified two-tier Second Brain (Main vs Temporary), gated cross-chat RAG, cascade chat delete, Brain Chat fallback & Neural Graph | **Done** | `electron/brain.ts`, `electron/db.ts`, `src/components/brain/` |
| Local PDF/DOCX/PPTX/XLSX/text parsing + Attachment Preview + Multimodal image vision | **Done** | `electron/files.ts`, `src/components/ui/file-preview-modal.tsx` |
| Sandboxed JS VM (`run_code`), isolated Python (`run_python`) + recursive-descent `calculate` | **Done** | `electron/tools.ts` (stripped secrets, `-I` isolated Python, 4s timeout) |
| Spaced-repetition mastery tracker (SM-2-lite) + due-review Brain recall | **Done** | `electron/db.ts` (`study_mastery`), `interactive-block.tsx`, `brain-view.tsx` |
| Live provider-health / cooldowns readout + `Clear` + Groq/Gemini prompt | **Done** | `electron/main.ts` (`models:health`), `model-selector.tsx` |
| Canvas Edit / Preview / Line Diff view + shortcuts (`Ctrl+Shift+M`, `Ctrl+Shift+B`) | **Done** | `canvas-panel.tsx`, `app-shell.tsx`, `workspace-modals.tsx` |
| Clean `.md` export for conversations & Library | **Done** | `workspace-modals.tsx`, `src/App.tsx` |
| Local voice dictation (Handy Whisper) & natural Read Aloud (Kokoro-82M) | **Done** | `electron/speech.ts`, `electron/speech_worker.py` |
| AI Image Generation API (creating original illustrations) | **Not built yet** | Requires an image-gen API key or local SD/Flux runtime (not configured in local `$0` setup) |
| Video embeds, product/business live APIs, computer use, MCP client | **Not built yet** | Future Phase 5 enhancements |
