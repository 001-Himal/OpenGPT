# OpenGPT — UI Architecture, Free-Flow Bento, OpenUI & Interactive Blocks

> **Scope:** Documents how the ChatGPT-style desktop layout, top-right Model Settings, message activity drawer, free-flow 6-column Bento & OpenUI cards, interactive study blocks, and adaptive theming work in `src/`.

---

## 1. Layout, Navigation & Canvas (`src/components/sidebar/app-shell.tsx`, `desktop-sidebar.tsx`)

- **Clean Borderless Header:** Left side renders **only** `<ModelSelector>` (with quick per-row model block buttons and a `Blocked (N)` view; plus `"Show sidebar"` only when Canvas hides the sidebar). Right side houses `Temporary chat`, `Canvas`, and the compact **Model Settings** (`SlidersHorizontal`) popover (Auto-router On/Off switch, strict `3s`/`5s`/`10s`/`15s` timer, unlimited model blocking + `+ More` picker, and `Unblock all`). Conversation prompt titles never clutter the top bar alongside the model name.
- **Hover-to-Expand Collapsed Logo Rail, Bulk Delete, Clean New Chat & Unread Green Dots:** When the desktop sidebar is collapsed (`collapsed === true`), hovering over the OpenGPT logo smoothly swaps in `<SidebarToggleIcon>` cleanly inline, and **New chat** sits right below it inside the sidebar — with zero duplicate toggle/new-chat buttons in the outer main header. Repeatedly clicking **New chat** lands cleanly on the Home composer without creating empty `"New chat"` rows until a prompt is actually sent. Each row's `...` menu includes **Select chats** to enter multi-select mode (checkboxes, **All / None**, inline confirm, bulk delete). Background-streaming or newly updated non-active chats display an emerald **green dot** (`unreadConversationIds` persisted in `localStorage`) that clears immediately when opened.
- **Slash Commands Palette & Scroll-Up-Safe Streaming (`src/lib/slash-commands.ts`, `composer.tsx`, `message-list.tsx`, `message-item.tsx`):** Typing `/` in the composer opens a keyboard-navigable palette (`ArrowUp`/`ArrowDown`/`Enter`/`Tab`/`Escape`) with 18 modes/creators/actions (`/think`, `/search`, `/research`, `/study`, `/canvas`, `/quiz`, `/diagram`, `/table`, `/bento`, `/map`, `/images`, `/code`, `/summarize`, `/brain`, `/library`, `/settings`, `/new`, `/clear`). Scrolling up during streaming or thinking immediately pauses auto-scroll in both the main chat thread and the expanded Thought drawer.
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

1. **Zero-Gap Bento Grids & Soft Creamy Pastel Colors (`src/lib/bento-layout.ts`, `src/components/ui-blocks/bento-block.tsx`, `src/index.css`):**
   - `computeBalancedBentoSpans()` packs cards into 6-column rows and automatically expands any incomplete or lonely trailing row so **every row sums to 6 columns**—never leaving half a row empty.
   - Uses subtle, creamy light pastel tints (`amber` cream, `sky`, `emerald`, `violet`, `cyan`, `indigo`) across cards and automatically renders rotating creamy pastel numbered pills (`1`, `2`, `3`, `4`...) on both Markdown `<ol>` lists (`.opengpt-prose ol`) and numbered `BentoBlock` items.
   - Enforces `min-w-0`, `overflow-x-hidden`, and `[overflow-wrap:anywhere]` across Bento cards, `TableBlock`, Markdown tables, and `.openui-card-shell` so content wraps cleanly with **zero horizontal scrollbars** inside cards.
2. **Balanced Natural Prose + Transparent Sized OpenUI (`src/components/ui-blocks/openui-block.tsx`):**
   - Models keep conversational explanations in open Markdown outside UI blocks and emit small focused ` ```openui ` widgets only where visual components help (never wrapping the whole reply in one giant container).
   - Card-grid OpenUI blocks (`SnippetCardBlock`, `OverviewCardBlock`, `ContextCardBlock`, etc.) render with a transparent outer host (no redundant outer box/background) while single widgets (`BarChart`, `Table`, `Steps`, `Form`) get a lightweight compact surface matching Dark/OLED or Light polarity.
   - Reads leading `// accent: sky | emerald | violet | amber` and `// size: third | half | wide | full` metadata comments so multiple OpenUI widgets sit side-by-side in one Bento row.
3. **Instant-Reveal Practice MCQs (` ```quiz ` in `interactive-block.tsx`):**
   - Accepts `{ title, questions: [{ question, options, answerIndex, explanation }] }`.
   - Clicking any option **immediately** checks & reveals whether it is right or wrong, highlights the true answer in green, displays the explanation underneath, updates live score, and provides `"Reveal remaining answers"` + `"Explain missed"`.
4. **Persistent Study Checklists (` ```checklist ` in `interactive-block.tsx`):**
   - Accepts `{ title, subtitle?, accent?: "emerald"|"sky"|"amber"|"violet"|"rose", groups?: [{ heading, items }], items?: [...] }`.
   - Renders checkable items with animated progress percentage, persisted to `localStorage` per `conversationId + title`, plus a `"Practice next unchecked →"` prompt trigger.
5. **Sandboxed Mermaid Diagrams (` ```mermaid ` in `mermaid-block.tsx`):**
   - Dynamically loads `mermaid` (`securityLevel: "strict"`), renders SVG safely via `<img src="data:image/svg+xml;charset=utf-8,..." />` (zero `dangerouslySetInnerHTML`), includes **Diagram / Source** toggle, **Copy**, and **Open in Canvas**, and gracefully shows source text on syntax errors during streaming.
6. **Interactive OpenStreetMap Maps (` ```map ` in `map-block.tsx`):**
   - Zero-dependency Web Mercator slippy tile map supporting drag-pan, zoom `+/-`/`Reset`, pastel numbered clickable pins, SVG route polyline, ordered itinerary stop notes, offline grid fallback, and direct OpenStreetMap / Directions links.
7. **Web Reference Image Galleries & Lightbox (` ```images ` in `image-gallery-block.tsx`):**
   - Paired with `search_images` (Wikimedia Commons + Openverse keyless attributed search). Deduplicates URLs, preserves source domain/author/license attribution, clearly labels **Web ref** vs **AI generated**, handles broken links gracefully, and provides a keyboard-accessible **Lightbox** modal (`ArrowLeft`/`ArrowRight`/`Escape`).
