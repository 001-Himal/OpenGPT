# OpenGPT — UI Architecture, Free-Flow Bento, OpenUI & Interactive Blocks

> **Scope:** Documents how the ChatGPT-style desktop layout, top-right Model Settings, message activity drawer, free-flow 6-column Bento & OpenUI cards, interactive study blocks, and adaptive theming work in `src/`.

---

## 1. Layout, Navigation & Canvas (`src/components/sidebar/app-shell.tsx`, `desktop-sidebar.tsx`)

- **Clean Borderless Header:** Left side renders **only** `<ModelSelector>` (plus `"Show sidebar"` only when Canvas hides the sidebar). Right side houses `Temporary chat`, `Canvas`, and the compact **Model Settings** (`SlidersHorizontal`) popover (Share icon removed from top-right). Conversation prompt titles never clutter the top bar alongside the model name.
- **Hover-to-Expand Collapsed Logo Rail:** When the desktop sidebar is collapsed (`collapsed === true`), hovering over the OpenGPT logo smoothly swaps in `<SidebarToggleIcon>` cleanly inline, and **New chat** sits right below it inside the sidebar — with zero duplicate toggle/new-chat buttons in the outer main header.
- **Auto-Hide Sidebar on Canvas Expand:** Opening `CanvasPanel` (`canvasOpen === true`) automatically hides `<DesktopSidebar>` on desktop so Chat + Canvas editor/preview share full width; clicking the top-left sidebar toggle closes Canvas cleanly and restores the sidebar.
- **Right-Edge Message Minimap (`src/components/chat/scroll-timeline.tsx`):** Segmented horizontal tick timeline beside the scroll area lets you hover to preview and click to jump directly to any prompt or turn.

---

## 2. Unified Thinking & Activity Breathing Pill (`src/components/chat/message-item.tsx`)

- Merges streamed `steps` (web search, webpage fetch, RAG/Brain lookups, failover) and `reasoning-delta` (`<think>` / reasoning models) into **one single compact indicator**:
  - **Active Breathing State:** Shows a single pulsing status pill (`Thinking… Xs` or `<active step> · Xs`) plus a 2-line preview bar ONLY before answer text starts streaming.
  - **Auto-Collapse & Expandable Drawer:** Automatically contracts into the single status pill (`Thought for Xs · N steps · M sources`) as soon as body output starts. Clicking the pill, left vertical guide rail, or drawer toggles one unified scrollable activity + thought drawer.

---

## 3. Free-Flow Bento Grids, Modular OpenUI & Interactive Study Blocks

Instead of stacking full-width single-column rectangles, `src/components/ai-elements/response.tsx` splits responses into Markdown prose segments and fenced UI blocks (including live streaming ` ```openui ` fences) and arranges consecutive UI widgets on a **6-column responsive Bento Grid** (`grid-cols-1 md:grid-cols-6`):

1. **Compact Multi-Size Bento Grids (` ```bento ` / ` ```grid ` in `src/components/ui-blocks/bento-block.tsx`):**
   - Renders `{ items: [...] }` cards with varied column spans (`span`: `2` = 1/3 row, `3` = 1/2 row, `4` = 2/3 row, `6` = full row, or automatic organic `4+2` / `3+3` / `2+2+2` sizing) and varied non-red accents (`sky`, `emerald`, `violet`, `cyan`, `amber`, `indigo`).
   - Supports compact metrics (`value`, `delta`), key-value rows, bullets, badges, tags, and short text notes mixed seamlessly between Markdown paragraphs.
2. **Harmonious Sized OpenUI (`src/components/ui-blocks/openui-block.tsx`):**
   - Matches app theme polarity (`mode="dark"` on elevated slate-graphite `#161b26` Dark / `#10141d` OLED with subtle border & gradient top accent bar; `mode="light"` on crisp white cards in Light mode) with compact padding (`src/index.css` strips redundant nested Card padding/borders).
   - Reads leading `// accent: sky | emerald | violet | amber` and `// size: third | half | wide | full` metadata comments so multiple OpenUI widgets sit side-by-side in one Bento row.
3. **Instant-Reveal Practice MCQs (` ```quiz ` in `interactive-block.tsx`):**
   - Accepts `{ title, questions: [{ question, options, answerIndex, explanation }] }`.
   - Clicking any option **immediately** checks & reveals whether it is right or wrong, highlights the true answer in green, displays the explanation underneath, updates live score, and provides `"Reveal remaining answers"` + `"Explain missed"`.
4. **Persistent Study Checklists (` ```checklist ` in `interactive-block.tsx`):**
   - Accepts `{ title, subtitle?, accent?: "emerald"|"sky"|"amber"|"violet"|"rose", groups?: [{ heading, items }], items?: [...] }`.
   - Renders checkable items with animated progress percentage, persisted to `localStorage` per `conversationId + title`, plus a `"Practice next unchecked →"` prompt trigger.
