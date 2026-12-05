# MonoAgent — 50-Feature Plan to Beat Claude Code (research-based, 2026-12-05)

Basis: MonoAgent current assets (11 specialists, AST indexer, universal tools, Monaco, terminal, preview, Git checkpoints, Memory Vault, 4-tier approvals) + live research on Claude Code (official docs), Cursor, Windsurf, Copilot, Cline, Aider, Continue, Augment, Kiro + NVIDIA platform (integrate.api.nvidia.com).
Key research facts: Claude Code's moat is its harness, not autocomplete. Competitors win on Tab next-edit, semantic (embedding) codebase index, multi-model choice. NVIDIA free tier ~40 RPM/key → multi-key rotation is mandatory. NVIDIA embedding (nv-embedqa) + rerank models allow a fully NVIDIA semantic index.

## A. Agent Core (Claude Code parity)
1. [DONE] Plan Mode — read-only exploration, plan shown, no edits until Boss approves (Cline Plan/Act pattern) — DONE — plan-service + /plan gate; E2E pass
2. [DONE] Task/Todo checklist engine — persistent plan steps that survive compaction & restart — DONE — todos.json persistent; E2E pass
3. [DONE] Context manager — /context-style visual grid of what fills the window, per-category trim — DONE — context stats in Command Center; E2E pass
4. [DONE] Auto-compaction — summarise + continue near limit, with user-chosen focus — DONE — ≥80% compact + compact-history; E2E pass
5. [DONE] Hooks system — Pre/PostToolUse, Stop, SessionStart events → user scripts (format-on-edit, block secrets, notify) — DONE — hooks-service, PreToolUse blocks; E2E pass
6. [DONE] Slash commands + custom commands — /plan /spec /review /test /fix /compact + user-made .md commands — DONE — custom .md commands + built-ins
7. [EXISTING] Agent Skills (SKILL.md) — progressive-disclosure skill folders, auto or /name invoked — EXISTING — skill system carried over
8. [DONE] Output styles — Concise / Explanatory / Learning / custom tone-format presets — DONE — output styles selector + prompt injection

## B. Codebase Intelligence
9. [DONE] Semantic codebase index — NVIDIA nv-embedqa embeddings + local vector store, incremental re-index on save — DONE — nv-embedqa index vs mock endpoint; E2E pass
10. [DONE] Rerank retrieval — NVIDIA rerank model re-orders semantic + grep results before context injection — DONE — nv-rerankqa with fallback; E2E pass
11. [DONE] Repo Map — Tree-sitter/PageRank symbol map of the whole repo (Aider pattern) for large repos — DONE — repo-map PageRank-lite; E2E pass
12. [DONE] @-mentions — @file @codebase @docs @web @terminal @git context attachments in chat — DONE — @git/@docs/@web/@terminal/@file/@codebase wired
13. [PARTIAL] LSP code intelligence — go-to-definition, references, live type errors after edits — PARTIAL — Monaco TS diagnostics; no external LSP server
14. [PARTIAL] Cross-repo / monorepo context — index linked repos together (Augment pattern) — PARTIAL — per-workspace index; linked repos not merged

## C. NVIDIA Multi-Model Engine (our differentiator)
15. [DONE] Multi-key pool — unlimited keys, encrypted vault, rotation on 429, cooldown, failover, 401 never retried on same key — DONE — multi-key vault (NVIDIA rebuild, re-verified)
16. [DONE] Per-role model routing — Orchestrator=Nemotron Ultra, Coder=Kimi, Fast=GLM Flash (live-verified defaults) — DONE — per-role routing (NVIDIA rebuild, re-verified)
17. [DONE] Architect/Editor two-model split — strong model plans, fast model applies diffs (Aider pattern) — DONE — AGENT_RUN_SPLIT architect→coder
18. [PARTIAL] Auto model selection — router picks model by task type/size, user can pin — PARTIAL — role routing; no automatic task router
19. [DONE] Live model discovery — /v1/models picker, health/uptime per model, deprecated-model auto-migration — DONE — live /v1/models discovery (rebuild, re-verified)
20. [PARTIAL] Model race mode — same sub-task to 2 models in parallel, reviewer model picks/merges best result — PARTIAL — multi-model fan-out exists; no auto pick/merge
21. [DONE] Self-hosted NIM path — point the same core at a local/partner NIM endpoint for production limits — DONE — NVIDIA_NIM_BASE_URL endpoint override

## D. Editor Superpowers
22. [DONE] Next-edit prediction (Tab) — predicts next edit + cursor jump, incl. rename propagation & missing imports (fast NVIDIA model) — DONE — Next Edit button + banner; E2E pass
23. [DONE] Inline diff review — accept/reject per hunk in editor, not only whole-file tray — DONE — DiffViewer per-hunk accept; writes accepted hunks
24. [DONE] Ghost-text autocomplete — fast inline completions while typing (Codestral/fast model) — DONE — Monaco ghost provider vs mock; E2E pass
25. [EXISTING] Inline AI prompt (Cmd+K style) — select code, describe change, diff in place — EXISTING — InlineAIPrompt Ctrl+K
26. [EXISTING] Image/screenshot input — paste UI screenshot or error photo, agent fixes from it — EXISTING — image attachments
27. [PARTIAL] Voice input — speak tasks to the agent (Windsurf pattern) — PARTIAL — dictation UI exists; not re-verified E2E
28. [PARTIAL] Browser/computer use — agent opens preview, clicks, reads console/DOM, fixes visual bugs itself — PARTIAL — preview/screenshot exist; no click/DOM loop

## E. Parallel Agents & Automation
29. [DONE] Parallel sub-agents — independent specialists run truly in parallel, isolated contexts, summary merge — DONE — parallel-runner truly parallel; E2E pass
30. [DONE] Git worktree agents — each parallel agent in its own worktree/branch, no file collisions (Cursor pattern) — DONE — worktree agents; E2E pass
31. [PARTIAL] Agent dashboard — live view of all running agents: task, model, key, tokens, stop/steer controls — PARTIAL — Agents tab dashboard; no live token stream view
32. [PARTIAL] Background tasks — long builds/tests run in background, agent continues, notified on finish — PARTIAL — async terminal/tests; no task queue UI
33. [DONE] Scheduled/loop agents — recurring jobs (nightly test-fix, dependency audit) — DONE — schedules-service + 30s ticker + UI
34. [DONE] Issue→PR mode — give a GitHub issue, agent implements, tests, opens draft PR (Copilot pattern) — DONE — gh issue load + draft PR create (agent run in between)

## F. Spec & Workflow (Kiro pattern)
35. [DONE] Spec Mode — requirements.md (acceptance criteria) → design.md → tasks.md → code, each approved before next — DONE — spec-service gated flow; E2E pass
36. [DONE] MONOAGENT.md memory hierarchy — project + user + nested rules files, @imports (CLAUDE.md pattern, AGENTS.md-compatible) — DONE — MONOAGENT.md hierarchy in readWorkspaceRules
37. [DONE] Path-scoped rules — rules that load only for matching folders/file types — DONE — .monoagent/rules/*.md path-scoped rules
38. [EXISTING] Checkpoint rewind — restore conversation, code, or both to any earlier point (shadow-git, separate from user history) — EXISTING — git checkpoints + rollback
39. [DONE] Team-shared configs — export/import rules, skills, model assignments as shareable bundles (Continue Hub pattern) — DONE — bundle export/import (no keys)

## G. Ecosystem
40. [DONE] Generic MCP client — connect any MCP server (GitHub, DB, browser, Slack), scoped project/user, on-demand tool loading — DONE — MCP stdio client vs fake server; E2E pass
41. [DONE] Plugin system — versioned bundles of skills+commands+hooks+MCP, one-click install — DONE — plugins install/toggle, hooks+MCP merge
42. [DONE] Web search/fetch tools — agent searches docs & error messages itself — DONE — web fetch + web search handlers + UI
43. [DONE] GitHub integration — PR creation, inline review comments, @monoagent mentions in issues — DONE — gh issue/PR handlers in Agents tab
44. [DONE] BugBot-style PR review — automatic review agent on every PR — DONE — PR review pass via gh + reviewer model

## H. Trust, Cost & CI
45. [DONE] Permission modes — Ask / Accept-Edits / Plan-only / Auto (classifier approves low-risk, blocks risky), per-tool allow/ask/deny rules — DONE — permission modes + rules; E2E pass
46. [DONE] Sandboxed shell — filesystem/network limits for agent-run commands — DONE — sandbox policy gate wired into approvals; E2E pass
47. [DONE] Per-task cost & usage meter — tokens/requests per model, per key, per task; session budget caps with stop — DONE — usage meter + budget cap; E2E pass
48. [DONE] Secret scanner hook — blocks commits/edits leaking keys; redacts keys in logs — DONE — secret scanner blocks writes; E2E pass
49. [DONE] Headless mode — monoagent -p "task" --output json for scripts/CI, max-turns & budget flags — DONE — headless -p verified vs mock (exit 0, JSON out)
50. [DONE (watch-once)] Self-healing CI loop — watch CI, auto-fix failures, re-push until green or budget ends — DONE (watch-once) — CI failure diagnosis pass; not an unattended loop

## Phasing
- Phase A (Claude Code parity): 1–5, 9–12, 15–17, 22–23, 29–30, 35, 40, 45–47
- Phase B (pull ahead): 6–8, 13–14, 18–20, 24–28, 31–32, 36–38, 41–44, 48–49
- Phase C (moat): 21, 33–34, 39, 50


## Build status (2026-12-05, this build)
- Phase A: COMPLETE — two consecutive clean cycles (tsc ×2 configs 0 errors, build OK, E2E 32/32, Electron/Xvfb boot OK). See PHASE_A_REPORT.md.
- Phase B: implemented per PHASE_B_REPORT.md (partials honestly marked above).
- Phase C: implemented per PHASE_C_REPORT.md.
- UI: reskinned to Boss's reference "same to same" — docs/UI_REFERENCE.png, docs/UI_TOKENS.md, verified screenshot docs/UI_SCREENSHOT.png.
- Native components: @vscode/ripgrep (search ~62 ms over src/), @parcel/watcher (file events). better-sqlite3/sqlite-vec and Tree-sitter evaluated and NOT adopted — JSON vector scan measured 1.9 ms avg at this repo scale; native store/parsers add Windows node-gyp risk without measured benefit (see PHASE_A_REPORT.md).
- Performance: cold start to loaded ~3 s (Xvfb); semantic search 1.9 ms avg local (excl. network); rg scan ~62 ms.
- v1.2.0 addendum (2026-12-05): Rust sidecar `monoagent-core` added — vector top-k (2.05–2.93×), PageRank (2.3–3.0×), Myers diff (≫10× on large files), parallel scan, and the Rust Agent Engine (parallel tool execution + schema gate + structured errors + JSON repair). Context-pack in Rust measured slower and was dropped. Full numbers: PERFORMANCE_ROUND2.md.
- v1.2.0: chat-panel restructure (stream coalescing, scroll-follow fix with New-activity pill, message windowing, right/bottom dock toggle) and the agent-driven LiveTodoPanel (auto-advance + verify gating, persisted to todos.json) — scripted Electron verification in RELEASE_V1.2.0.md.
- v1.2.0: UI rebuilt as a full-surface design system (wave artwork, gradient-border/glow system, monoagent-neon Monaco theme) — side-by-side proof docs/UI_COMPARISON.png, screenshot set docs/ui-screens/. Publisher: Mono Software LGT (verified in the Windows pipeline).
