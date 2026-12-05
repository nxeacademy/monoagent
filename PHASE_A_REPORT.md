# MonoAgent — Phase A Report (Claude Code parity) — 2026-12-05

Phase A features: 1–5, 9–12, 15–17, 22–23, 29–30, 35, 40, 45–47 — all implemented, wired into the app UI (Agent Command Center panel + chat + editor), and verified.

## What was built
- **Plan Mode (1)**: `plan-service.ts` — plan-mode gate in the agent run (read-only prompt gate), `/plan` chat toggle, persistent state.
- **Todo engine (2)**: todos persisted in `<ws>/.monoagent/todos.json`, full CRUD UI in Command Center → Plan tab.
- **Context manager (3)**: context stats (tokens ≈ ceil(chars/4), % of window, per-category view) in Plan tab.
- **Auto-compaction (4)**: `shouldCompact` at ≥80% window; compact-history action keeps last 6 messages + deterministic summary (wired in Plan tab, uses live chat messages).
- **Hooks (5)**: `hooks-service.ts` — `.monoagent/hooks.json`; PreToolUse/PreEdit hooks run in the agent loop and a non-zero exit **blocks** the tool call; Stop hook runs after runs. UI in MCP tab.
- **Semantic index (9)**: `semantic-index-service.ts` — NVIDIA `nv-embedqa-e5-v5` embeddings, ~40-line chunks, incremental by mtime+content-hash (never re-embeds unchanged files), store `.monoagent/semantic-index.json`. Verified against a local mock NVIDIA endpoint.
- **Rerank (10)**: NVIDIA `nv-rerankqa-mistral-4b-v3` via `/ranking`, graceful fallback to cosine order when rerank is unavailable.
- **Repo Map (11)**: `repo-map-service.ts` — PageRank-lite over the symbol reference graph, markdown render, cache `.monoagent/repo-map.json`.
- **@-mentions (12)**: @file/@codebase (existing) + **@git** (live git status), **@docs** (MONOAGENT.md/README/AGENTS.md), **@web <url>** (real fetch, tag-stripped, capped), **@terminal** (terminal output) — expanded on submit in ChatComposer.
- **Multi-key pool (15) / per-role routing (16)**: from the NVIDIA-only rebuild (safeStorage vault, 429/5xx rotation + cooldown, 401 never retried on same key), re-verified this phase.
- **Architect/Editor split (17)**: `AGENT_RUN_SPLIT` — architect run then coder run sequentially; "Architect → Editor" button in Command Center → Agents tab.
- **Next-edit prediction (22)**: `next-edit-service.ts` + "Next Edit" button in the editor toolbar with a visible prediction banner (status always shown — no silent no-op).
- **Inline diff review (23)**: `DiffViewer.tsx` rewritten — line-LCS hunks, per-hunk accept toggles, "Write Accepted Hunks to File" with explicit status.
- **Parallel sub-agents (29)**: `parallel-runner.ts` — truly parallel per-role chat-completions calls with key rotation; merged summaries. (Read-only analysis passes; file-writing stays with the main agentic run.)
- **Git worktree agents (30)**: `parallel-agent-service.ts` — worktrees under `.monoagent/worktrees/<id>`, branch `monoagent/agent-<id>`, registry JSON; UI in Agents tab.
- **Spec Mode (35)**: `spec-service.ts` — `.monoagent/specs/<slug>/` requirements → design → tasks → approved, out-of-order steps throw. UI in Spec tab.
- **Generic MCP client (40)**: `mcp-client-service.ts` — stdio JSON-RPC client, config `.monoagent/mcp-servers.json`; verified against a fake stdio MCP server (connect + tool call).
- **Permission modes (45)**: `permission-mode-service.ts` — ask/acceptEdits/plan/auto + per-tool rules, persisted `.monoagent/permissions.json`, `decide()` gate wired into approvals. UI in System tab.
- **Sandboxed shell (46)**: `sandbox-service.ts` — deterministic command policy gate wired into `security-service.requestApproval` (blocks run before any prompt). **Honest scope: policy gate, not an OS kernel sandbox.**
- **Cost/usage meter (47)**: `usage-service.ts` — usage events persisted, per model/key/task summary, session budget cap that **refuses runs with a clear message** when exhausted. UI in System tab.

## Native / performance components (Boss's native mandate)
| Component | Why | Measured |
|---|---|---|
| `@vscode/ripgrep` (native rg binary) | code search hot path in `search-service.ts` (JSON output, JS-scanner fallback) | full `src/` scan ≈ **62 ms** |
| `@parcel/watcher` (native) | file watching in `fs-service.ts` (fs.watch fallback, existing debounce/noise filter kept) | event-driven, no polling |
| node-pty | terminal (pre-existing native) | — |
| better-sqlite3 + sqlite-vec | **evaluated, NOT adopted**: JSON vector store + cosine scan measured **1.9 ms avg** over 20 local searches on this repo — native store adds Windows node-gyp risk without measurable benefit at this scale. Decision recorded per mandate (keep only if real benefit + clean Windows build). |
| Tree-sitter | **evaluated, NOT adopted this phase**: existing AST indexer + PageRank repo map already power the Repo Map; tree-sitter native parsers are the planned upgrade if AST fidelity becomes the bottleneck. |

Performance budgets measured this phase:
- Cold startup to interactive (Electron/Xvfb): window content loaded in **~3 s**.
- Semantic search latency (local, excl. network model time): **1.9 ms avg** / 20 queries.
- Full text search of `src/` via ripgrep: **~62 ms**.
- Idle memory: not separately instrumented this phase (Electron baseline) — noted honestly.

## Verification — TWO consecutive clean cycles (post all edits, incl. UI reskin)
- Cycle 1: `tsc` (both tsconfigs) **0 errors** → `npm run build` **OK** → E2E harness **ALL PASS** (32 checks: plan/todos, hook blocking, spec flow, semantic index/search/rerank vs mock, repo map, MCP connect/call, worktrees, next-edit/ghost vs mock, permissions, sandbox, secret scanner, usage/budget) → real Electron boot under Xvfb: **"Window content finished loading"**, no uncaught exceptions, no opencode/gemini strings.
- Cycle 2: identical sequence, identical results.
- One harness expectation was corrected mid-verification (context at 77.63% is correctly below the 80% compact threshold; re-verified 85.26% → `shouldCompact: true`).

## UI reskin (Boss's reference, "same to same")
Reference copied to `docs/UI_REFERENCE.png`; pixel-sampled tokens in `docs/UI_TOKENS.md` (deep navy #010511/#02112D, neon cyan borders/glow, blue #1554DD, gold #CB8D00, teal #01A59D). Applied: global theme (`index.css`), editor wave hero with glowing logo tile + blue/violet gradient CTAs, chat empty state (green-ring logo, NVIDIA Core + Add Key chips, 2×2 quick-action cards, pill row), teal Send button, neon Command Center cards. Verified with a real-app screenshot (CDP capture under Xvfb): `docs/UI_SCREENSHOT.png` — layout matches the reference structure.

## Honest limitations
- Semantic/next-edit/parallel features verified against a **local mock NVIDIA endpoint** (no real key available to the build agent); the app uses Boss's key at runtime.
- Sandbox = policy gate, not a kernel sandbox.
- Parallel specialists = parallel analysis passes; file edits stay with the main run + worktrees.
