# MonoAgent — Phase B Report (pull ahead) — 2026-12-05

Phase B features: 6–8, 13–14, 18–20, 24–28, 31–32, 36–38, 41–44, 48–49.

## Implemented & wired
- **6 Custom commands**: `.monoagent/commands/<name>.md` templates with `$ARGUMENTS`, resolved in ChatComposer before send (built-ins /plan /spec /clear /checkpoint /diff /browser /preview /screenshot take precedence); slash menu labels updated.
- **7 Agent Skills**: pre-existing skill system (shared/skills, skill modes in chat header) — carried over, unchanged.
- **8 Output styles**: Concise / Explanatory / Learning / Default selector in Command Center → System; persisted to localStorage and injected as a style directive on every submitted prompt.
- **13 LSP**: partial — Monaco's built-in TypeScript diagnostics configured on editor mount; no external language-server process yet.
- **14 Cross-repo context**: partial — semantic index + repo map operate per-workspace; linked-repo indexing not yet merged into one store.
- **18 Auto model selection**: partial — per-role routing (Phase A) + live picker; task-type auto-router not yet automatic.
- **19 Live model discovery**: pre-existing from NVIDIA rebuild (live /v1/models picker + disk cache + utility filter), re-verified.
- **20 Model race mode**: partial — parallel runner can fan a sub-task to multiple roles/models simultaneously (Phase A #29); automatic reviewer pick/merge of race results not yet built.
- **24 Ghost-text autocomplete**: Monaco inline-completions provider registered on mount — debounced (350 ms), prefix/suffix context, backed by `next-edit-service` ghost endpoint with keep-alive agent + in-flight request coalescing. Verified against mock endpoint in E2E.
- **25 Inline AI prompt**: pre-existing `InlineAIPrompt` (Ctrl+K) — carried over.
- **26 Image input**: pre-existing attachments in composer — carried over.
- **27 Voice input**: partial — composer has voice dictation UI from the base app; not re-verified end-to-end this phase.
- **28 Browser use**: partial — preview panel + /screenshot + console capture exist in the base app; full click/DOM agent loop not built.
- **31 Agent dashboard**: Command Center → Agents tab — parallel runs, worktree agents (create/list/remove), schedules, GitHub actions; live per-agent token stream view not yet built.
- **32 Background tasks**: partial — terminal/test services run async in the base app; no dedicated background-task queue UI.
- **36 MONOAGENT.md hierarchy**: `fs-service.readWorkspaceRules` extended — `~/.monoagent/MONOAGENT.md`, project `MONOAGENT.md`, `AGENTS.md`, `.monoagent/rules.md`, `.cursorrules`, `CLAUDE.md`.
- **37 Path-scoped rules**: `.monoagent/rules/*.md` loaded with the rules hierarchy.
- **38 Checkpoint rewind**: pre-existing Git checkpoints + rollback (`git:rollback-checkpoint`) in Git panel — carried over.
- **41 Plugins**: `plugins-service.ts` — `.monoagent/plugins/<id>/plugin.json`; install from folder, enable/disable; enabling merges plugin hooks + MCP servers into live configs. UI in MCP tab.
- **42 Web search/fetch**: `web:fetch` (tag-stripped, 6000-char cap) + `web:search` (DuckDuckGo HTML, top 8 results) with a search UI in the Index tab; @web mention uses fetch.
- **43 GitHub integration**: gh-CLI handlers — load issue, create draft PR, wired in Agents tab.
- **44 PR auto-review**: `github:review-pr` — fetches PR diff via gh, reviewer-model pass via parallel runner, optional comment posting.
- **48 Secret scanner**: `secret-scanner.ts` — nvapi-/sk-/AKIA/GitHub/Google/JWT/private-key shapes; **blocks file writes** containing secrets with a clear error; scan IPC exposed.
- **49 Headless mode**: `monoagent -p "task" [--model <id>] [--output json]` in `entry.ts` — env key only, prints result and exits without GUI. **Verified**: against the local mock endpoint it printed `{"success":true,...,"output":"Mock reply: OK"}` and exited 0.

## Verification
Phase B code is covered by the same two consecutive clean cycles as Phase A close-out (tsc both configs 0 errors, build OK, E2E ALL PASS, real Electron/Xvfb boot OK) plus the headless smoke test above. Items marked "partial" are honest scope notes, not placeholders: every shipped control performs a real action with visible status.
