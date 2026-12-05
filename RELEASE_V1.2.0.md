# MonoAgent v1.2.0 — Release Report

Date: 2026-12-05 · Publisher: **Mono Software LGT** · Repo:
https://github.com/nxeacademy/monoagent · Previous release: v1.1.0 (untouched
by this release).

v1.2.0 stacks five mandates on top of the v1.1.0 50-feature build: the Rust
performance core + Rust Agent Engine, the publisher change, the chat-panel
glitch fix, the live todo rebuild, and the full-surface UI-match pass.

## 1. Rust core + Agent Engine
See `PERFORMANCE_ROUND2.md` for the full report and benchmarks. Headlines:
vector top-k 2.05–2.93×, PageRank 2.3–3.0×, large-file diff ≫10× (Myers vs
O(n·m) LCS), parallel tool batches execute in Rust off the main process with
structured, recoverable errors. Engine E2E (mock full-stack task, parallel
calls + induced error + recovery + verify): **17/17 PASS**. Context-pack in
Rust was measured slower and dropped, honestly recorded.

## 2. Publisher — Mono Software LGT
`package.json`: `author.name = "Mono Software LGT"`,
`build.copyright = "Copyright © Mono Software LGT"`, version 1.2.0.
(Note: `build.win.publisherName` was initially set but removed — it is not a
valid property in electron-builder 26's schema and failed the first v1.2.0
Actions run; the EXE's CompanyName is derived by electron-builder from
`author.name`, which the pipeline check below verifies on the real binary.)
**Verification:** the Windows Actions job reads the built Setup EXE's
`VersionInfo.CompanyName` in PowerShell and **fails the release** unless it
equals `Mono Software LGT` (step "Verify publisher metadata"). v1.1.0 assets
were not modified.

## 3. Chat panel glitch fix — root causes found & fixed
Boss's report: cannot scroll up during a run; real-time coding/tool view
glitchy. Actual root causes (all confirmed in code):
1. **Per-token store writes**: every streamed token called `set()` in
   `updateLastAssistantMessage` / `updateMessageById` / `appendToolOutput`,
   re-rendering every store subscriber per token. → Stream coalescing buffers
   (text flush ~50 ms, tool output ~75 ms per id; flushed before any
   structural update and when the run ends).
2. **Memo defeated**: `MessageBubble` is memoized, but ChatPanel passed
   inline arrow props, so every row re-rendered anyway. → Stable `useCallback`
   handlers; `ToolCallCard` wrapped in `React.memo`, keyed by stable tool id,
   updating in place with elapsed timer + capped expandable output.
3. **Scroll hijack**: the follow logic relied on React `onScroll` with a
   120 px threshold and had no wheel-intent capture, so streaming rAF scrolls
   yanked the view back to the bottom. → `followRef` is the single source of
   truth: wheel-up / PageUp / ArrowUp / Home disengages follow **immediately**;
   follow re-engages only within 96 px of the bottom; one coalesced rAF
   performs auto-scroll, and only in follow mode; a floating
   "New activity / Scroll to bottom" pill appears when unseen activity
   arrives while scrolled up.
4. **Long sessions**: windowing — only the last 150 messages render, with a
   "↑ Show earlier messages (N more)" expander that preserves scroll
   position (search bypasses windowing).
5. **Structure**: fixed header, message area is the only scroller
   (`data-chat-scroller`), fixed composer; plus a **dock toggle**
   (right ⇄ bottom, persisted; conversation + scroll state preserved).

**Scripted verification** (real Electron/Xvfb, CDP): 210 seeded messages +
simulated stream (same store actions the IPC handler calls) — user scrolls
up mid-stream: **scrollTop drift = 0 px across 8 samples over ~3 s** while
content kept arriving; the "New activity" pill appeared; clicking it resumed
follow (gap to bottom converged to 0 while the stream continued).
Screenshots: `docs/ui-screens/chat-streaming-scrolled-up.png`,
`chat-after-stream.png`.

## 4. Todo / task list rebuild — root causes & fix
Root causes of the old "useless" list: live steps rendered only inside the
streaming message bubble and vanished when the run ended; there was no
Verified state and no link between verification and step state; the only
persistent list was the Command Center Plan tab's static manual CRUD.
Fix: an agent-driven **LiveTodoPanel** pinned at the top of the chat panel
(fixed header area — never scrolls, never steals chat scroll):
- Driven by the run itself (`todowrite` → `task_plan` events →
  `syncTaskPlan`), merged by id/title; trivial (<2 step) tasks stay silent.
- States: Pending (dim) → In Progress (cyan + spinner + elapsed) →
  Completed (green ✓) → **Verified** (shield + label) → Failed (red ✗ +
  reason + Retry). Auto-advance: when nothing is in progress, the next
  pending step activates — no clicks.
- Verify gating: `verify_result` events (Gate-3 auto-verify, the
  `verify_workspace` tool, passing check commands) upgrade Completed →
  Verified **only on a real pass**; on failure the step whose work was
  checked returns to In Progress with the error as its detail, and after 3
  failed verifications it becomes Failed. Never fake-complete.
- Persistence: same `.monoagent/todos.json` (via the new `PLAN_SAVE_TODOS`
  IPC), so state — including Verified — survives restart/compaction; the
  Command Center Plan tab remains as the manual editor of the same store.

**Scripted verification** (same Electron session): 5-step mock run — panel
appeared at run start; transitions Pending → In Progress → Completed →
Verified in order with auto-advance; step 2's first verify deliberately
failed → it returned to In Progress with `tsc: routes.ts(12,4) Type error
TS2345` visible in the panel; after the fix it verified; final state all 5
Verified with the "ALL VERIFIED" badge. Screenshots:
`docs/ui-screens/todo-mid-run.png`, `todo-completed.png`.

## 5. UI match pass — full-surface design system
Boss rejected the first reskin (flat dark + blue tint); the coordinator
confirmed. This pass rebuilt the look as a design system from pixel-sampled
tokens (`docs/UI_TOKENS.md`, extended with wave/border/glow samples: crest
#D8F1FF, luminous cyan core #09FAFE, azure #8FB8E6):
- **Wave artwork**: layered SVG (`WaveBackground.tsx`) — azure mass
  (#1554DD→#0EA5E9→#09FAFE), violet under-wave, blurred + thin crest strokes —
  as the hero background, with `.wave-tint` overlays on panels.
- **Gradient borders + glow**: `.grad-border` system (cyan→violet default;
  green/gold/rose/violet variants) applied to the hero panel, right card,
  composer, settings modal, command palette, slash/@-mention menus, approval
  dialog, Command Center cards, and per-card gradient borders on the 2×2
  quick-action cards.
- **Top bar**: gradient MONOAGENT wordmark, green JOIN Chat pill (focuses
  the composer — real), NVIDIA chip (live dot reflects the real engine
  state), + Add key (opens Settings — real), gold Sign In.
- **Right card**: large `</>` in a glowing green double-ring, matching the
  reference; hero logo tile bright cyan, larger.
- **Every surface**: Settings A–Z (incl. NVIDIA Model Command Center, key
  rows, model picker, role assignments), Command Center (all six tabs),
  Explorer + dotted texture, editor tabs, **Monaco theme `monoagent-neon`**
  (bg #050D1F, cursor #09FAFE, violet keywords, azure types, emerald strings,
  gold numbers — also used by both diff editors), terminal tabs, chat +
  tool-call cards + todo panel, Diff Review, Preview, Git/Search/Memory/
  Specialists/Project-Intel/Settings side panels, AutoTest + Artifact
  panels, empty/loading/error states — one spacing/radius/border/typography
  language throughout.
- **Proof**: `docs/UI_COMPARISON.png` (reference | app, same 1565×1005
  empty-workspace state) + a 18-screenshot set under `docs/ui-screens/`
  (main, settings, command center ×7, diff review, preview, chat + todo
  mid-run/completed, command palette, approval dialog).

## 6. Crop-level UI correction pass (post-review, same release)
Boss + coordinator zoom-diffed the first v1.2.0 candidate and rejected the
buttons and Explorer. Root error: several CTAs used **solid bright gradient
fills** where the reference uses **dark glass + glowing coloured borders**.
Fixed exactly:
- Hero **Create File** → dark navy glass, 1.5px bright cyan border + outer
  glow, cyan icon, white bold text, 14px radius, tall padding. **Open
  Folder** → dark violet glass, violet glowing border, light icon.
- Explorer **Open Folder** → dark blue glass + cyan border + cyan icon;
  right-card **Open Folder** → dark glass + gold border; card path/model
  pill → dark glass + green border. Solid fills remain ONLY where the
  reference has them (Sign In gold, active mode pill, Send teal, Home tile,
  progress bars). Command Center primary buttons and the Settings Add Key
  button were also converted from solid fills to the glass rule.
- **Explorer rebuilt**: icon rail now matches the reference set/order/size —
  large bright glowing icons (Home filled blue tile, Files, Layers, Search,
  Source Control, Specialists/Debug, Vault, Settings gear; bottom cluster:
  Command Center, account, folder, gold avatar) with a blue gradient
  ambience on the rail's left edge; the old cube emblem and dim 18px icons
  are gone. Panel background = the shared wave artwork (panel variant) with
  brighter dotted texture; "No folder opened" icon bright cyan and larger;
  filter input has the glowing cyan border; EXPLORER header brighter with
  larger icons. This pass also caught and fixed a real paint-order bug: the
  absolute wave/dot overlays painted **above** the panel's static content,
  hiding the empty-state text/button — content layers now sit at z-10.
- **Chat panel** crop-checked against the reference right column: Lead/Skill
  chips, NVIDIA Core chip, gold-glass Add Key, model pill, green-ring card,
  gold-glass Open Folder, green-glass pill, 2×2 glass-border quick cards,
  command pills, grad-border composer with teal Send — all present.
- Proof: zoomed side-by-side crops at identical coordinates in
  `docs/ui-crops/` (comparison-explorer / -hero-buttons / -topbar /
  -right-card / -chat-panel) + refreshed `docs/UI_COMPARISON.png`.
- Release mechanics, stated plainly: an intermediate v1.2.0 release was
  published by Actions from the pre-correction commit and existed only
  briefly; it was deleted and v1.2.0 re-tagged on the corrected tree so the
  version Boss receives contains these fixes. v1.1.0 was not touched.

## Quality gate
Two consecutive clean cycles on the final tree: `tsc` (both tsconfigs) 0
errors, `npm run build` OK, Phase A E2E suite ALL PASS, Rust engine E2E
17/17, real Electron/Xvfb boot + the scripted chat/todo/UI scenarios above.

## Honest limitations
- Live NVIDIA paths (embeddings, chat) are verified against a local mock
  endpoint — no real key was available to the build; the app uses the user's
  own key at runtime by design.
- The sandbox is a policy gate (command classification), not an OS-level
  container. Parallel specialists are parallel analysis passes over shared
  context, not separate simultaneous model sessions. LSP-grade features are
  Monaco-only.
- The EXE is **unsigned** (no code-signing certificate) — Windows SmartScreen
  will warn on first run.
- Model reply speed is NVIDIA API time; v1.2.0 accelerates local hot paths
  only (see PERFORMANCE_ROUND2.md).
