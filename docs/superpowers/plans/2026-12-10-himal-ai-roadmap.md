# HIMAL AI — Roadmap Plans (Phases 2–4, outline)

> One detailed plan per subsystem gets written at that phase's start (per writing-plans scope check). This file is the contract those plans must satisfy; it is not itself executable task-by-task.

**Specs:** `prd.md` §§10–13, 15 · `docs/superpowers/specs/2026-12-10-himal-ai-design.md`

## Phase 2 — ChatGPT experience

| Sub-plan | Deliverable | Gate |
|---|---|---|
| 2a Projects | Project CRUD, per-project instructions/files, project-filtered sidebar | Isolation test: project A context never leaks into B |
| 2b Files + vision | PDF.js/Mammoth/SheetJS parsers, image pipeline, capability-gated attach (`prd.md` §11). **Docling evaluation note:** adopt only if deployment fits Vercel/$0/no-Docker; otherwise browser parsers remain default | PDF + screenshot → vision model round-trip; per-file token cap enforced; Docling go/no-go recorded |
| 2c ChatGPT import | `prd.md` §13 parser over export zip/JSON, dedupe, attachment restore | Fixture export imports to identical titles/messages; re-import is idempotent |
| 2dbare polish | Edit-branching UI, conversation MD export, custom-instructions precedence UI | §8.1 hierarchy visible/tested |

## Phase 3 — Intelligence layer

| Sub-plan | Deliverable | Gate |
|---|---|---|
| 3a Brain DB | Nodes/edges/sources (profile/episodic/knowledge/project), SQLite-ready schema over Dexie interim | "Collecto" `prd.md` §10 example passes; memory survives provider switch |
| 3b Retrieval | Structured + keyword + semantic (pluggable embeddings) + 1-hop graph, budget/dedupe/conflict rules. **Mem0 spike first:** adopt only if it fits Neon-only/$0/no-separate-server + privacy §12; else custom retrieval. Graphiti later (Neon-compatible graph only, no extra server) | Budget test: retrieval never exceeds assembler cap; stale-vs-new conflict keeps provenance; Mem0 go/no-go recorded with evidence |
| 3c Web + tools | Search provider adapter, `citation` blocks, tool registry (Zod), sandboxed code exec (separate security design first) | Cited answers render sources; tool args validated; sandbox escape tests |
| 3d Rich blocks full + OpenUI | `chart` (Recharts) + allow-listed `interactive` blocks + **OpenUI generative UI** (`@openuidev/react-lang`, `openuI` blocks, approved component library only, streaming render). CopilotKit stays deferred unless OpenUI insufficient | Fuzz: malformed OpenUI lang/props ⇒ text fallback, no arbitrary code exec; interactive chart/form demo streams into chat |

## Phase 4 — Personal AI workspace

| Sub-plan | Deliverable | Gate |
|---|---|---|
| 4a Brain UI | Graph centre / hierarchy left / detail right / chat+voice dock; node caps + clustering | Usable at 1,000 nodes on Dell G15 (8 GB) |
| 4b Voice | Web Speech STT/TTS → streaming provider STT | Push-to-talk dictation into composer; spoken replies toggle |
| 4c Local models | Ollama-compatible adapter behind `ProviderAdapter` | Offline chat works with machine off network |
| 4d Desktop + sync hardening | Tauri shell; realtime sync between open devices; encrypted backup design | Export→import on second device restores identical state (basic pull-sync already ships in Phase 1, §4.1 of PRD) |

## Sequencing notes

- Phase 2c (import) pulls forward if owner answers PRD §17 Q3 = "as early as possible" — swap with 2a.
- 3a schema must be designed during Phase 2 (tables reserved) to avoid a painful Dexie/SQLite migration later.
- No Phase 4 plan gets detailed until Phase 3 gate passes.
