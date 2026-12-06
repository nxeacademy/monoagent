# MonoAgent — GitHub Best-Agent Research

**Date:** 2026-12-06 · **Ordered by:** Boss — *"এজেন্টকে বেস্ট বানানোর জন্য যা যা দরকার পড়ে তা GitHub এ available থাকলে ওগুলো থেকে খুঁজে এজেন্টকে বেস্ট করো"*
**Method:** `gh` CLI (logged in as `nxeacademy`) — `gh repo view`, repo trees, and raw doc/code files read from each repo below on 2026-12-06, plus the MonoAgent codebase and `AUDIT_AGENT_FALSE_DONE.md` (Sections D2 + E) for the have/partial/missing mapping. Every technique below is tied to a concrete file or doc in its home repo; nothing is included on hearsay.
**Scope note:** Research only. No MonoAgent code was changed by this report.

---

## 0. Repo census (verified 2026-12-06 via `gh repo view`)

| Repo | Stars | Licence | Note |
|---|---|---|---|
| `anomalyco/opencode` (formerly `sst/opencode`) | 231,241 | MIT | Repo transferred; `sst/opencode` redirects here |
| `anthropics/claude-code` | 158,229 | **None listed (proprietary)** | Patterns/docs only — never copy code |
| `OpenHands/OpenHands` (formerly `All-Hands-AI/OpenHands`) | 94,947 | MIT | Repo now presents itself as **Agent Canvas** (see §1.6) |
| `cline/cline` | 72,085 | Apache-2.0 | Has a full in-repo eval framework (`evals/`) |
| `aaif-goose/goose` (formerly `block/goose`) | 57,338 | Apache-2.0 | Now under the Agentic AI Foundation |
| `Aider-AI/aider` | 50,373 | Apache-2.0 | Public benchmark leaderboards in-repo |
| `continuedev/continue` | 36,623 | Apache-2.0 | Hub of reusable blocks (rules/prompts/models) |
| `RooCodeInc/Roo-Code` | 24,223 | Apache-2.0 | Rich feature-doc set in `apps/docs/` |
| `SWE-agent/SWE-agent` | 20,922 | MIT | SWE-bench SOTA claims, trajectory replay |
| `SWE-bench/SWE-bench` | 6,302 | MIT | The reference issue-resolution benchmark |
| `harbor-framework/terminal-bench-1` (formerly `laude-institute/terminal-bench`) | 2,631 | Apache-2.0 | Terminal-task benchmark harness |

---

## 1. Findings per source repo

Status key for MonoAgent: ✅ have · 🟡 partial · ❌ missing.

### 1.1 Claude Code — `anthropics/claude-code`

| Technique | How they implement it (evidence) | MonoAgent |
|---|---|---|
| Lifecycle **hooks that can block** (PreToolUse / PostToolUse / Stop etc.; exit-code-2 blocks and feeds stderr back to the model) | Repo ships `examples/hooks/bash_command_validator_example.py` and an `examples/settings/` + `plugins/` structure; hooks are a headline feature of the README/docs ecosystem | 🟡 `src/main/services/hooks-service.ts` already implements Claude-Code-style hooks from `<workspace>/.monoagent/hooks.json`, **but the Stop hook fires after the run and cannot veto completion** (D2-1 gap) |
| **Checkpoints / rewind** — automatic snapshot before edits, Esc-Esc to rewind | Headline feature in README/docs | 🟡 Git checkpoint before every turn + rollback UI exists (D2-6), but no "rewind conversation + code together" single action |
| **Subagents with isolated context** — only the final report returns to the parent | README/docs feature; `.claude/agents/*.md` definitions | 🟡 Specialists are per-role models in ONE session; worktree service exists but is panel-only (D2-3) |
| **CLAUDE.md constitution** hierarchy (user → project → nested) | Repo root itself carries `CLAUDE.md`; documented hierarchy | ✅ `MONOAGENT.md` hierarchy already auto-loaded via `getWorkspaceRules` (feature 36, D2-5) — gap is enforcement, not loading |
| Plan mode as a first-class, read-only mode | README/docs | ✅ Plan Mode + plan→execution auto-continue (post-fix) |

### 1.2 OpenCode — `anomalyco/opencode` (MIT)

Verified from the `packages/core/src/` tree (read 2026-12-06) — this is the richest open-source agent core available to learn from:

| Technique | Evidence (file in `packages/core/src/`) | MonoAgent |
|---|---|---|
| **Session compaction as a subsystem**, incl. compacting subagent transcripts separately | `session/compaction.ts`, `session/compaction-background.ts`, `session/compaction-subagents.ts` | 🟡 `plan-service.compactHistory` exists; no background/subagent compaction, no todo-survival guarantee (D2-8) |
| **Snapshot + revert**: git-snapshot of the workspace per step, one-call revert of a whole session | `snapshot.ts`, `session/revert.ts` | 🟡 Per-turn git checkpoint exists; no step-level snapshot/revert API wired to the agent |
| **Subagent bookkeeping**: depth limits, completion tracking, background jobs | `session/subagent-depth.ts`, `session/subagent-completion.ts`, `session/subagent-job.ts`, `session/background.ts` | ❌ No depth/completion bookkeeping — parallel-runner is same-session role routing |
| **Permissions as a core service**, not UI sugar | `permission.ts` | ✅ Permission modes exist (`permission-mode-service.ts`) — comparable |
| **Formatters run automatically after edits** (PostToolUse-style) | `formatter.ts` | ❌ Auto-verify checks syntax/types, but no auto-format-on-write pass |
| **Instruction discovery** (AGENTS.md etc. found by walking up directories) | `instruction-discovery.ts`, `session/cwd-instructions.ts`, repo root `AGENTS.md` | ✅ Equivalent via `MONOAGENT.md` loading |
| **Model retry + usage limits as core services** | `model-retry.ts`, `usage-limits.ts` | ✅ Multi-key rotation/cooldown + `usage-service` budget — comparable |
| **Worktrees as a core concept** | `worktree.ts`, `worktree/` | 🟡 `parallel-agent-service.ts` has worktrees but the lead agent can't spawn them mid-run |

### 1.3 Cline — `cline/cline` (Apache-2.0)

| Technique | Evidence | MonoAgent |
|---|---|---|
| **`spawn_agent` subagents**: own context window, return only a final report; several run concurrently; subagents do NOT inherit MCP tools; approving the spawn approves the subagent's actions | `docs/features/subagents.mdx` (read verbatim) | ❌/🟡 Same gap as D2-3; Cline's "no MCP inheritance + spawn-approval covers children" is a concrete safety rule worth copying as a *pattern* |
| **Auto-compact**: at a token threshold the whole history is summarised (technical details/decisions preserved) and the run continues from the summary instead of truncating | `docs/features/auto-compact.mdx` | 🟡 Compaction exists; the "summarise, never truncate, preserve decisions" contract is not explicit/tested |
| **Layered eval framework in-repo**: contract tests → 5 smoke scenarios (3 trials, pass@k) → E2E "cline-bench" (12 real production bug-fix tasks, git submodule) → metrics with **pass@k / pass^k**, a failure-pattern classifier (`analysis/patterns/cline-failures.yaml`) and stored baselines for regression detection | `evals/README.md`, `evals/ARCHITECTURE.md`, `evals/analysis/src/metrics.ts` | ❌ No eval suite; the false-done harness (`tests/agent-false-done/`) is only a seed (D2-7). **This is the single best template for §3.** |
| Auto-approve tiers per tool category | `docs/features/auto-approve.mdx` | ✅ Permission modes are comparable |

### 1.4 Aider — `Aider-AI/aider` (Apache-2.0)

| Technique | Evidence | MonoAgent |
|---|---|---|
| **Repo map**: a concise, ranked map of the whole repo (key classes/functions + signatures, PageRank-style relevance to the chat) sent with every request | `aider/website/docs/repomap.md` (read verbatim) | ✅ Semantic index + repo map + Rust PageRank already shipped (v1.2.0 benchmarks) — comparable |
| **Automatic lint+test after every edit, errors fed back for repair** (`--lint-cmd`, per-language linters; same for tests) | `aider/website/docs/usage/lint-test.md` | 🟡 Post-fix verify gate re-runs workspace checks after edits — but it is a *completion* gate, not an immediate per-edit lint/test feedback loop with per-language commands |
| **Architect/Editor model split**: a strong architect proposes, a cheaper editor model turns the proposal into exact edits | `aider/website/docs/usage/modes.md` (`architect` chat mode) | 🟡 MonoAgent has an architect→editor split handler, hardened in the false-done fix; Aider's version is a user-selectable *mode for every message*, ours is a separate flow |
| **Public, reproducible leaderboards** (code-editing + polyglot benchmarks, % exercises completed with all tests passing) | `aider/website/docs/benchmarks.md`, `leaderboards/` docs | ❌ No published/self-run benchmark numbers (see §3) |
| Edit-format discipline (whole/diff/udiff chosen per model, measured) | `aider/website/docs/unified-diffs.md`, benchmarks docs | 🟡 MonoAgent uses tool calls + fenced extraction; no per-model edit-format measurement |

### 1.5 SWE-agent + SWE-bench — `SWE-agent/SWE-agent`, `SWE-bench/SWE-bench` (both MIT)

| Technique | Evidence | MonoAgent |
|---|---|---|
| **Agent-Computer Interface (ACI)**: tools designed for the model (paged file viewer, search that doesn't flood context, edit with lint-on-save guardrails) — the paper's core claim is that interface design, not just the model, drives scores | README + arXiv 2405.15793 (linked in README) | 🟡 Tools exist (10-tool catalogue) but were never ACI-reviewed as a set (output caps, paging, error wording) |
| **Trajectory recording + replay**: every run is a replayable trajectory for debugging and eval | Repo has `trajectories/` and replay tooling; README news stream | ❌ Runs are not stored as replayable trajectories (chat sessions persist; tool-level trajectories don't) |
| **Benchmark-proven loop**: SWE-agent 1.0 = SOTA on SWE-bench Verified/Full (Feb 2025, README news); mini-SWE-agent: 65% on SWE-bench Verified in ~100 lines — proof that a tight loop + good ACI beats feature bulk | README "News" section (read verbatim) | ❌ No benchmark run at all yet |
| **SWE-bench harness itself**: real GitHub issues, FAIL_TO_PASS / PASS_TO_PASS test sets as the oracle | `SWE-bench/SWE-bench` repo | ❌ Not adopted — see §3 for how to use it fairly with NVIDIA models |
| Config-driven agent (one YAML governs loop, tools, limits) | README: "Governed by a single yaml file" | 🟡 Settings are GUI-driven; no single exportable agent-config file |

### 1.6 OpenHands — `OpenHands/OpenHands` (MIT)

**Honest repo note:** as of 2026-12-06 this repo's README presents **Agent Canvas** — "the self-hosted developer control center for coding agents… Run OpenHands, Claude Code, Codex, Gemini, Pi, OpenCode, or any **ACP-compatible agent** across local, remote, and cloud backends" (read verbatim). The classic OpenHands agent runtime no longer lives at this repo root, so runtime internals were **not** re-verified here and are not claimed below.

| Technique | Evidence | MonoAgent |
|---|---|---|
| **ACP (Agent Client Protocol) interoperability** — one control plane drives many different agents | README (Agent Canvas), `docs.openhands.dev` ACP pages linked from README | ❌ MonoAgent is a single-agent app; ACP client support would let it *host* other agents — a strategic option, not a reliability fix |
| **Automations on top of agents** (prebuilt, scheduled, backend-agnostic) | README "prebuilt automations" | 🟡 `schedules-service.ts` exists; automations are not agent-task templates |

### 1.7 Continue — `continuedev/continue` (Apache-2.0)

| Technique | Evidence | MonoAgent |
|---|---|---|
| **Hub blocks**: rules, prompts, models, MCP tools as small, shareable, composable units (one file/block each) | `docs/customize/` tree: `rules.mdx`, `prompts.mdx`, `model-roles.mdx`, `mcp-tools.mdx` (listed verbatim) | 🟡 Skills + plugins exist (`plugins-service.ts`, shared skills) but are not a shareable block format |
| **Model roles** (chat / edit / apply / autocomplete assigned different models) | `docs/customize/model-roles.mdx` | ✅ Per-role NVIDIA models already shipped — comparable, ours is role-richer |
| Autocomplete as a separate, latency-optimised path | `docs/autocomplete/` | ✅ `next-edit-service.ts` exists |

### 1.8 Roo Code — `RooCodeInc/Roo-Code` (Apache-2.0)

Docs verified from `apps/docs/docs/features/` (full listing read):

| Technique | Evidence (doc file) | MonoAgent |
|---|---|---|
| **Checkpoints via a shadow git repo** — automatic, independent of the project's own git config, enabled by default, restore/compare from the task UI | `features/checkpoints.mdx` (read verbatim) | 🟡 MonoAgent checkpoints use the project's git; a *shadow* repo works even in non-git folders — MonoAgent's checkpoint silently can't work where there's no git repo |
| **Boomerang Tasks (Orchestrator mode)**: a dedicated orchestrator mode decomposes work and delegates subtasks to specialist modes, each in its own context | `features/boomerang-tasks.mdx` | 🟡 Same D2-3 gap; Roo proves a *mode*, not just a tool, is a workable UX for this |
| **Intelligent context condensing** with a visible cost/quality trade-off | `features/intelligent-context-condensing.mdx` | 🟡 Compaction exists, not presented/controlled this way |
| **Task todo list as a first-class, model-maintained artefact** | `features/task-todo-list.mdx` | ✅ Live todo panel shipped v1.2.0 + post-fix gate integration |
| `.rooignore` — a dedicated file for keeping the agent out of paths | `features/rooignore.md` (in features listing) | ❌ No agent-specific ignore file (only `.gitignore` semantics via search tools) — pairs naturally with the new path jail |
| Codebase indexing (embeddings) as a searchable tool | `features/codebase-indexing.mdx` | ✅ Semantic index shipped |

### 1.9 Goose — `aaif-goose/goose` (Apache-2.0)

Verified from `crates/goose/src/` (listing read): `hooks/`, `checks/`, `context_mgmt/` (`context_limit.rs`), `recipe/`, `permission/`, `tool_monitor.rs`, `tool_inspection.rs`, `scheduler/`, `security/`, `skills/`, `session/`.

| Technique | Evidence | MonoAgent |
|---|---|---|
| **Recipes**: reusable, parameterised agent workflows as validated YAML files (`recipe/validate_recipe.rs`, template recipes) | `crates/goose/src/recipe/*` | ❌ Skills are prompt-level; no validated, parameterised, shareable workflow files |
| **Tool inspection / monitoring as a security layer** (inspect tool calls before/while they run) | `tool_inspection.rs`, `tool_monitor.rs`, `checks/` | 🟡 Permission modes + secret scanner exist; no independent tool-call inspector |
| **Context management as a named subsystem** with explicit limit handling | `context_mgmt/`, `context_limit.rs`, `token_counter.rs` | 🟡 Comparable pieces exist (usage-service, compaction) but scattered |
| Hooks directory as a first-class module | `hooks/mod.rs` | 🟡 Same as Claude Code row — hooks exist, Stop can't veto |

---

## 2. Prioritised adoption list (≥15, mapped to MonoAgent files)

Effort: S ≈ 1–2 days · M ≈ 3–5 days · L ≈ 1–2 weeks. "D2" = the roadmap item in `AUDIT_AGENT_FALSE_DONE.md` this extends or corrects.

### P0 — reliability (do first; these decide whether the agent can be trusted at all)

| # | Upgrade | Source evidence | MonoAgent files touched | Expected gain | Effort |
|---|---|---|---|---|---|
| 1 | **Blocking Stop hooks**: user/project hook scripts (e.g. `npm test`) run *inside* the completion gate; non-zero exit = run continues with the hook output as the correction prompt | Claude Code hooks model (§1.1); D2-1's own stated gap | `src/main/services/hooks-service.ts`, `agent-runtime.ts` (gate), `main.ts` (move Stop invocation) | "Complete" becomes physically impossible with failing project tests — the strongest anti-false-done guarantee available | M |
| 2 | **Eval harness v1** (see §3): layered contract → smoke → task suite with pass@k and a failure-pattern log, run as a release gate | Cline `evals/` (§1.3) | New `tests/evals/` (extends `tests/agent-false-done/`), `.github/workflows/` | Every future change is measured; regressions (incl. any new false-done) block release | M |
| 3 | **Per-edit lint/test feedback loop**: after each file edit, run the project's lint + relevant tests immediately and feed failures back *in the same turn* (not only at completion) | Aider `lint-test.md` (§1.4) | `agent-runtime.ts`, `test-service.ts`, `universal-tools.ts` | Errors are fixed while context is hot; fewer end-of-run surprises, shorter repair loops | M |
| 4 | **Preview-verification tools for the agent**: `preview_start / preview_console / preview_screenshot` as real tools + a required clean-console gate step after web builds | D2-2 (Antigravity pattern); MonoAgent's own `preview-service` already captures console + screenshots | `preview-service.ts`, `universal-tools.ts`, `agent-runtime.ts`, `nvidia-agent-service.ts` | Catches runtime/layout failures syntax checks can't — the biggest *output-quality* gap vs Antigravity | M |
| 5 | **Shadow-git checkpoints**: checkpoint into a private shadow repo so rollback works in non-git folders too; add combined code+conversation rewind | Roo `checkpoints.mdx` (§1.8) | `git-service.ts`, `agent-runtime.ts`, renderer checkpoint UI | Rollback always available; safer experimentation on any folder Boss opens | M |
| 6 | **`.monoagentignore`** honoured by every tool + the path jail, so secrets/generated dirs are unreachable by construction | Roo `.rooignore` (§1.8); complements the fix-everything path jail (`path-jail.ts`) | `path-jail.ts`, `universal-tools.ts`, `search-service.ts`, `semantic-index-service.ts` | Defence-in-depth with E-1 fix; prevents accidental secret leakage into context | S |

### P1 — scale and quality

| # | Upgrade | Source evidence | MonoAgent files touched | Expected gain | Effort |
|---|---|---|---|---|---|
| 7 | **True worktree subagents from the lead loop** (`spawn_agent` tool): isolated context, own worktree, summary-only return, subagent depth cap, no MCP inheritance by default, spawn approval covers children | Cline `subagents.mdx`; OpenCode `session/subagent-*.ts`; D2-3 | `parallel-agent-service.ts`, `parallel-runner.ts`, `agent-runtime.ts`, `universal-tools.ts`, `nvidia-agent-service.ts` | Bigger tasks without context pollution; parallel wall-clock wins | L |
| 8 | **Cross-model review gate**: after verify passes, the Reviewer role model reviews the actual diff; blocking findings reopen the run as incomplete | D2-4; Aider architect/editor split (§1.4) as the two-model precedent | `agent-runtime.ts`, `nvidia-agent-service.ts`, `git-service.ts` (diff feed) | Catches semantic bugs tests miss; uses MonoAgent's existing 3-model advantage | M |
| 9 | **Trajectory recording + replay**: persist every run's tool-level trajectory (JSONL) and a replay viewer; failed runs become eval cases in one click | SWE-agent `trajectories/` (§1.5) | New `src/main/services/trajectory-service.ts`, `memory-service.ts`, renderer session UI | Debuggability + a growing, real eval corpus from Boss's own usage | M |
| 10 | **Background + subagent-aware compaction**: compact in the background before the limit hits; compact subagent transcripts separately; serialise todo state verbatim into the compacted context (structural guarantee + test) | OpenCode `session/compaction*.ts`; Cline `auto-compact.mdx`; D2-8 | `plan-service.ts`, `nvidia-agent-service.ts`, `agentStore.ts` (live budget meter) | Long tasks stop dying at limits; plan survives compaction provably | M |
| 11 | **Step-level snapshot/revert API** for the agent itself (undo last step, not just last turn) | OpenCode `snapshot.ts` + `session/revert.ts` | `git-service.ts`, `agent-runtime.ts` | Finer recovery inside a run; pairs with #5 | S–M |
| 12 | **Auto-format on write** (project formatter: prettier etc.) as a post-tool pass, diffs shown as formatting-only | OpenCode `formatter.ts` | `universal-tools.ts`, `settings-store.ts` | Cleaner diffs, fewer lint round-trips | S |
| 13 | **Crash-safe resumable run package**: persist in-flight run (turn, messages, remaining steps) per turn; on launch offer "Resume interrupted run" | D2-6 (no direct GitHub twin — SWE-agent trajectory persistence is the nearest precedent) | `agentStore.ts`, `memory-service.ts`, `main.ts` | Long runs survive crashes/power loss | M |
| 14 | **Constitution enforcement lint**: gate step that flags diff violations of explicit `MONOAGENT.md` "never/always" rules + one-click "remember this correction" into the Memory Vault | D2-5; Claude Code CLAUDE.md practice (§1.1) | `agent-runtime.ts`, `memory-service.ts`, `agentStore.ts` | Rules stop being advisory; corrections are learned once | M |

### P2 — ecosystem and reach

| # | Upgrade | Source evidence | MonoAgent files touched | Expected gain | Effort |
|---|---|---|---|---|---|
| 15 | **Recipes**: validated, parameterised YAML workflow files (build-a-site, fix-a-bug, release-check) runnable from the chat panel and shareable | Goose `recipe/` (§1.9) | New `src/main/services/recipes-service.ts`, `plugins-service.ts`, ChatComposer UI | Repeatable one-click workflows; a shareable ecosystem asset | M |
| 16 | **Shareable hub blocks** for skills/rules/prompts (import/export single files, Continue-hub style) | Continue `docs/customize/` (§1.7) | `plugins-service.ts`, shared `skills/index.ts` | Community leverage instead of everything hand-built | S–M |
| 17 | **Single exportable agent config** (one YAML/JSON governs loop limits, tools, models, permissions — import/export in Settings) | SWE-agent single-YAML config (§1.5) | `settings-store.ts`, new config export in Settings UI | Reproducible setups; easy support/debugging ("send me your config") | S |
| 18 | **ACP client support** (host external agents — OpenCode/Claude Code — inside MonoAgent's UI) | OpenHands Agent Canvas (§1.6) | New ACP client service + `mcp-client-service.ts` patterns | Strategic: MonoAgent becomes the control plane, not just one agent | L |
| 19 | **Tool-call inspector**: an independent pre-execution inspector (rules + optional small-model check) for destructive/sensitive calls, beyond static permission modes | Goose `tool_inspection.rs` / `tool_monitor.rs` (§1.9) | `security-service.ts`, `permission-mode-service.ts`, `sandbox-service.ts` | Stronger safety story for autonomous runs | M |
| 20 | **Agent modes as first-class UX** (Orchestrator / Architect / Debug as switchable modes with their own tool sets, Roo-Boomerang style) | Roo `boomerang-tasks.mdx` (§1.8) | `specialists.ts`, `agentStore.ts`, ChatComposer | Clearer delegation UX on top of #7's machinery | M |

**Where this research corrects/extends D2:** D2's 8 items all survive, but GitHub evidence reorders them — the eval harness (D2-7) and blocking Stop hooks (D2-1) are P0, not later-phase items, because Cline and Claude Code both treat them as foundational. D2 missed four things the field has standardised on: per-edit lint/test feedback (Aider, #3), shadow-git checkpoints (Roo, #5), trajectory recording (SWE-agent, #9), and an agent ignore file (Roo, #6).

---

## 3. Eval / benchmark proposal — making "better than OpenCode / Claude Code / Antigravity" measurable

**Template:** Cline's layered framework (`cline/cline` → `evals/README.md`), adapted to MonoAgent's existing mock-NVIDIA harness, plus a real-model tier.

**Layer 1 — Contract tests (no LLM, minutes, every commit).** Tool-call parsing, JSON repair, gate logic, path jail, todo parsing. MonoAgent already has most of this in `tests/agent-false-done/` — formalise it.

**Layer 2 — Scripted smoke suite (mock endpoint, minutes, every release).** The existing 9 false-done scenarios, extended to ~15 (add: plan-forever, verify-fail-forever, key-rotation mid-run, compaction mid-run, subagent spawn). Scored on: correct end-state (`completed/incomplete/failed/plan_ready`), files actually on disk, zero fabricated files. **Any false-done = release blocked, no exceptions.**

**Layer 3 — Real-task suite (real NVIDIA models, ~12 tasks, per release).** Modelled on cline-bench's "12 production bug fixes" and terminal-bench's task format (a task = a containerised/workspace fixture + a pytest-style checker):
1. Build a landing page from a one-line prompt (checker: files exist, page loads, no console errors).
2. Build a small CRUD app (checker: its own test script passes).
3. Fix a seeded bug in a fixture repo (checker: FAIL_TO_PASS tests now pass).
4. Refactor a fixture module (checker: PASS_TO_PASS tests still pass).
5. Follow a written multi-step plan end-to-end (checker: every plan artefact exists).
6. Add a feature to a fixture repo with existing tests (checker: new + old tests pass).
7. Repair a deliberately broken build (checker: build green).
8–12. Boss-realistic tasks drawn from recorded trajectories (#9) — the suite grows from real usage.

**Scoring (per task, 3 trials):** task success (checker green), **pass@k** (solved in k trials) and **pass^k** (solved in all k) exactly as Cline's `evals/analysis/src/metrics.ts` computes them; plus MonoAgent-specific metrics no competitor publishes: **false-done rate (target 0)**, files-created-vs-claimed delta, tokens + wall-clock per solved task, and key-rotation events. Every failure is classified into a `monoagent-failures.yaml` pattern file (Cline's `cline-failures.yaml` pattern) so regressions are named, not vibes.

**Layer 4 — Public benchmark (monthly / major releases).** Run a SWE-bench-style subset (e.g. 25–50 SWE-bench Lite issues, MIT-licensed harness) with the NVIDIA role models and publish the number next to SWE-agent's published results. This will likely trail Claude-model agents at first — publishing it anyway is what makes MonoAgent's other claims (false-done rate, cost per task on free-tier NVIDIA keys) credible and comparable.

**Baselines & gate:** store each release's scores as baselines (Cline's `evals/baselines/` pattern); a release ships only if Layer 2 is perfect and Layer 3 does not regress beyond noise. This is the mechanism that turns Boss's "best" requirement from an opinion into a number that can be checked every release.

---

## 4. Licence caution

- **Adopt patterns and ideas freely** — agent-loop designs, gate contracts, file formats, and UX patterns in this report are techniques, not copied code.
- **Claude Code (`anthropics/claude-code`) has no open-source licence listed** (proprietary; the repo is docs/plugins/issues). Learn from its documented behaviour and examples' *ideas* only — **do not copy its code or example scripts** into MonoAgent.
- **MIT repos** (OpenCode, SWE-agent, SWE-bench, OpenHands): code may be reused with the copyright/licence notice preserved.
- **Apache-2.0 repos** (Cline, Aider, Continue, Roo Code, Goose, terminal-bench): code may be reused with licence + NOTICE attribution and a note of changes.
- No copyleft (GPL/AGPL) source was used or is recommended in this report; if a future candidate repo is copyleft, take the pattern only, never the code, since MonoAgent ships as a closed Windows product.
- Benchmarks: SWE-bench data/tasks carry their own terms — use the official harness and cite results as "SWE-bench Lite subset, self-run" rather than implying an official leaderboard entry.

---

## 5. Bottom line for Boss

The field's consensus, visible in every repo above, is that **the harness beats the model**: blocking hooks, per-edit test feedback, honest completion states, isolated subagents, checkpoints, and a scored eval suite are what separate Claude Code / OpenCode / Cline from a chatbot with tools. MonoAgent's false-done fix already puts its completion contract ahead of most; the fastest route to "best" is P0 items #1–#4 (blocking Stop hooks, eval harness, per-edit lint/test, preview-verification tools), then the subagent machinery (#7) that every serious competitor now ships.
