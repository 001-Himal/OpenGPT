# OpenGPT — Second Brain & ChatGPT-Web Architecture

> **Status (2026-12-17):** Implemented across `electron/brain.ts`, `electron/db.ts`, `electron/main.ts`, `electron/tools.ts`, `src/components/brain/brain-view.tsx`, `src/components/brain/brain-chat-modal.tsx`, and `src/components/brain/brain-graph-modal.tsx`, verified by `tests/brain.test.ts` and `tests/db.test.ts`.

---

## 1. Core Design Principles

1. **Structured Profile Injection (`buildBrainPromptSnapshot`) + Hybrid RAG:**
   - Every prompt automatically injects a compact snapshot of active nested Brain categories & entries, recent non-archived `conversation_summaries`, and Hybrid RAG hits (`rag_chunks_fts` BM25 + 128-dim local cosine vectors) across project files, chat attachments, Brain entries, and past chat messages.
   - **Temporary Chat Isolation:** Temporary chats skip Brain persistence, Dreaming extraction, and disk logging.
2. **Unlimited Nested Categories (`brain_categories`):**
   - Root categories (`Identity & Basics`, `Languages & Speech Style`, `Likes, Dislikes & Preferences`, `Food & Lifestyle`, `Current Focus & Up To`, `Decisions Log`, `Projects`, `Knowledge & Study`) plus unlimited nested subcategories (e.g., `Projects -> Software Projects -> OpenGPT`, `Projects -> Hardware`, `Projects -> Life`, or user/AI-created custom categories such as `Food -> Favorites`).
3. **Temporal Decisions, Contradiction Superseding & Auto-Pruning (`electron/brain.ts`):**
   - Every `brain_entry` records `topic_key`, `event_date` (`YYYY-MM-DD`), `event_time` (`HH:mm`), `status` (`active` | `superseded`), `supersedes_id`, `superseded_by`, and `source_conversation_id`.
   - New entries sharing a `topic_key` automatically supersede the prior active entry cleanly rather than silently clobbering context, ensuring the AI always treats the latest timestamped fact/decision as truth.
   - Any `topic_key` chain exceeding 3 historical revisions automatically prunes older superseded entries from `brain_entries`, `rag_chunks`, and the `%APPDATA%\himal-ai\brain\` folder.
4. **Dual Persistence: SQLite + Human-Readable Folder Sync (`%APPDATA%\himal-ai\brain\`):**
   - Atomic sync writes `index.md`, category `.md` files (with nested hierarchy), `decisions.md`, and `brain.json` whenever Brain data changes via manual edits, Dreaming, or `save_memory`.
5. **Non-Blocking Post-Turn "Dreaming" Extractor (`runPostTurnBrainDream`):**
   - Runs asynchronously after non-temporary chat turns to extract durable identity/preference/project/decision updates (via deterministic patterns + optional free LLM pass), refresh `conversation_summaries`, index chat turns into `rag_chunks`, and sync `%APPDATA%\himal-ai\brain\`.
6. **ChatGPT-Web Conversational Features, Brain Chat & Neural Graph (`src/`):**
   - Grid-based `BrainView` in the sidebar (search, category/tree filtering, inline CRUD, history inspection, source-chat navigation, and Explorer reveal).
   - **Second Brain AI Manager (`src/components/brain/brain-chat-modal.tsx`, `brain:chat`):** Dedicated popup chat with its own model selector to audit, add, merge, organize, or delete unwanted Brain entries directly.
   - **Neural Brain Graph (`src/components/brain/brain-graph-modal.tsx`):** Interactive pan/zoom/draggable neuron network popup showing the central core, category hubs, color-coded entry neurons, and related-context synapses vs isolated clusters, with search highlight and quick neuron deletion.
   - Dual-sided `< 1 / 2 >` branching across both edited user messages and regenerated assistant replies (`editedFromId` + `listMessageBranches`), plus highlight-text floating `"Quote in reply"` popover.
