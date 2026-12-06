# MonoAgent — Agent "False Done" Audit

**Date:** 2026-12-06 · **Version audited:** v1.2.0 (commit 22ddae5) · **Reporter:** Boss (real Windows use)
**Symptom:** Chat panel shows the whole task finished/complete, but no work was actually done.
The agent produced a preview and an implementation plan, then turned itself off before
implementing the plan.

**Method:** Code audit of the full agent path (renderer store → IPC → NvidiaAgentService loop →
Brain Completion Gate → CodeArtifactWriter) plus **real-time reproduction**: the real compiled
`NvidiaAgentService` (dist/) was run under Electron-as-Node against a deterministic mock NVIDIA
endpoint (`tests/agent-false-done/`), with scripted model behaviour per scenario. No real NVIDIA
key was used. For each scenario we recorded what the run *claimed* (`runPrompt` return value —
which the renderer turns into the "completed" UI + success sound) vs. what *actually changed on
disk* in a fresh temp workspace.

---

## A. Reproduction results (BEFORE the fix)

| # | Scenario (scripted model) | Run claimed | Actually on disk | Verdict |
|---|---|---|---|---|
| S1 | `todowrite` 3 steps, then says "complete" 5×, would only start writing afterwards | `success: true` after 6 requests | Only template files `index.html`, `css/styles.css`, `js/main.js` fabricated by the safety-net synthesizer; the model's own `write_file` calls (script steps 7+) were **never reached**; no todo ever completed | **FALSE DONE** |
| S2 | Returns a markdown implementation plan with `- [ ]` checklist, then stops | `success: true` after 3 requests | Same fabricated template files; planned files (`styles.css` at root, plan content) never created; checklist steps never executed | **FALSE DONE — Boss's exact case** |
| S2b | Returns the plan markdown forever, never works | `success: true` after 3 requests | Same fabricated template files | **FALSE DONE** |
| S3 | `/plan` flow (plan-only request) | `success: true`, no distinct state | Template files were **created during a plan-only request** — plan mode itself violated by the safety net | **FALSE DONE + plan-mode violation** |
| S4 | NVIDIA endpoint returns HTTP 500 | Main process: `success: false` | Nothing | Main is honest, but the **renderer discards the result** (see RC-5) → UI still plays success and presents completion |
| S4b | Stream socket destroyed mid-task (after `todowrite`) | Main process: `success: false` | Nothing; 3 pending todos silently dropped | Same renderer problem; pending work lost, no resume state |
| S5 | Writes syntactically broken `app.js`, then stops; would fix it only if asked again | `success: true` after 3 requests | `app.js` still broken (`function broken( {`), verify event `success: false` was emitted and then ignored | **FALSE "VERIFIED"** — run ends successful with failing verification |
| S5b | Writes broken `app.js`, never fixes | `success: true` | Broken file remains | **FALSE DONE** |
| S6 | Plain Q&A question, text answer (control) | `success: true` | Nothing (correct — no work needed) | OK |

Full machine-readable results: `tests/agent-false-done/results/before.json`
(after the fix: `results/after-cycle1.json`, `results/after-cycle2.json`).

---

## B. Root causes (ranked by severity)

### RC-1 — CRITICAL — Template synthesizer fabricates "work" when the model did nothing
`src/main/services/code-artifact-writer.ts:1518-1531` (`syncFilesToDisk`), called from
`src/main/services/nvidia-agent-service.ts:933` (pre-fix numbering).
When a run ends with **zero** files written by tools, the "safety net" does not just extract
fenced code the model emitted — if none is found and the prompt smells like a web build, it calls
`synthesizeProjectFiles()` and writes a generic ~14 KB "MONOAGENT FLAGSHIP" template
(`index.html`, `css/styles.css`, `js/main.js`), then the run appends `> ✅ Created: …` notices.
The plan's actual steps, files and content are never implemented, yet the disk now contains
*plausible-looking* files and the run reports success. This is the direct mechanism behind
"preview/plan made, task shown complete, nothing (real) done". It even fires during
plan-only runs (S3), creating files the user explicitly did not ask to create yet.

### RC-2 — CRITICAL — `runPrompt` returns `success: true` for any non-empty output
`src/main/services/nvidia-agent-service.ts` (end of `runPrompt`, pre-fix ~line 1020).
The final return is `{ success: true, output: fullAssistantOutput }` unconditionally. The only
failure path for "nothing happened" (`nothingProduced`) requires the output to be *also* empty,
so a plan, an apology, or a summary with zero tool calls and zero files is a "success".
There is no concept of *incomplete* anywhere in the result.

### RC-3 — CRITICAL — Brain Completion Gate silently gives up
`src/main/services/agent-runtime.ts:365-463` (pre-fix), `evaluateBrainCompletionGate`:
- Gate 1 (incomplete todos) only nudges while `continueNudges < 2`, then waves the run through.
- Combined with the 2 "empty/missing-action" nudges in `nvidia-agent-service.ts`, the total
  give-up budget is **4 stop-attempts** (reproduced in S1: the model only had to say "complete"
  a few times and the gate surrendered).
- At `turn >= maxTurns - 2` the gate returns `shouldContinue: false` unconditionally — near the
  turn limit, *any* unfinished state is accepted as final.
- Gate 3 (auto-verify) is one-shot (`autoVerifyRan`): after a failed verify + one nudge, the
  next stop attempt skips verification entirely and ends `success: true` with broken code on
  disk (reproduced in S5/S5b: verify event `false`, final verdict success).

### RC-4 — CRITICAL — Markdown / `/plan` / Plan-Mode plans are invisible to the gate
`brainState.latestTodos` is only assigned in `executeToolBatchParallel` from a tool result's
`taskSteps` (`agent-runtime.ts` ~line 189) — i.e. only when the model calls the `todowrite`
tool. A plan produced as markdown text (the common case, and exactly what the `/plan` prompt
format and Plan Mode's `- [ ]` checklist instruction ask for) never enters `latestTodos`, so
Gate 1 sees "nothing remaining" and passes instantly (reproduced in S2/S2b).

### RC-5 — HIGH — Renderer presents completion regardless of the run result
`src/renderer/src/store/agentStore.ts` `sendPrompt` (pre-fix ~lines 1001-1009, 1013+):
`await window.monoagent.agent.runPrompt(...)` — the return value is **not captured at all**;
`sound.playSuccess()` plays unconditionally on resolution, and the `finally` block clears
`isRunning` and finalizes the assistant message with no success/incomplete distinction
(falling back to text like "Completed N file changes"). HTTP 500s and mid-stream aborts
(S4/S4b, main-process `success: false`) therefore still look like completed runs in the UI.

### RC-6 — HIGH — Plan flows have no continuation and no honest end-state
- `agentStore.ts` (pre-fix line 766): any text starting with `/plan` **or the plain words
  `plan `** is rewritten into a plan-ONLY prompt. A user typing "plan and build X" gets only a
  plan — and the run then ends as a normal "success" (RC-2/RC-5), with no "Plan ready — not yet
  implemented" state.
- The only way forward is the **manual** Proceed/Execute button in `TaskPlanChecklist.tsx`;
  nothing auto-continues from plan → execution, and nothing tells the user the work has *not*
  been done.
- Plan Mode (main.ts AGENT_RUN handler) has the same dishonest end-state: the read-only plan
  run returns through the same `success: true` path.

### RC-7 — MEDIUM — Architect→Editor split can silently no-op
`src/main/main.ts` `AGENT_RUN_SPLIT` (pre-fix ~lines 583-608): the editor phase runs even if
the architect phase returned empty/failed output (plan text is just sliced from whatever came
back), and if the editor phase itself ends in a plan-only/false-done state (RC-2), the split
returns that as the run's result with no cross-check.

### RC-8 — MEDIUM — Errors/aborts drop pending work with no resume state
In `nvidia-agent-service.ts` the `catch` path returns `{ success: false }` with no remaining-step
information (S4b: 3 pending todos vanished). Combined with RC-5, an aborted/errored run is
indistinguishable from a finished one and cannot be resumed from where it stopped.

---

## C. What "done" must mean (fix contract)

1. A run may end as **completed** only when: no plan/todo step is pending, implementation
   actually happened for implementation requests (files written by tools or by real fenced-code
   extraction — never by template synthesis), and verification passed (or no verification is
   applicable). Plain Q&A runs need no files.
2. If the model stops after planning, the loop **auto-continues** into execution — markdown
   checklists are parsed into the same todo state as `todowrite`, and the completion gate has
   **no silent give-up caps**. At a genuine hard limit (turn budget), the run ends as
   **incomplete** with the remaining steps listed — never as success.
3. Verification failure can never be waved through: verify re-runs after every fix attempt;
   an unverified run ends incomplete.
4. Errors, aborts and empty outputs end as **failed/incomplete** in the renderer too: the
   store must check the run result, play the alert (not success) sound, tag the message with
   its real `runStatus`, and keep remaining steps visible for resume.
5. Plan-only behaviour exists only when explicitly requested (`/plan`, Plan Mode toggle,
   architect phase) and ends in an explicit **"Plan ready — not yet implemented"** state.

---

## D. FIX + VERIFICATION

### D.1 What was changed (7 source files; no push, no release)

**Main process — the agent loop (`src/main/services/nvidia-agent-service.ts`)**
- Run results are now typed and honest: `AgentRunResult { success, output, status, remainingTodos }`
  with `status ∈ completed | incomplete | failed | plan_ready`, plus a `run_finished` stream
  event carrying the same verdict. The unconditional `success: true` return (RC-2) is gone.
- Earned-completion verdict at end of every run: loop exhaustion, pending plan steps, an
  implementation request with zero files, or unverified edits each produce **incomplete**
  with a visible banner (`⚠️ Run incomplete — this task is NOT finished.` + remaining steps +
  resume instruction). Errors/aborts/empty outputs produce **failed**, with remaining steps
  preserved (RC-8).
- Markdown plans are parsed into the brain on every zero-tool-call turn
  (`mergePlanTodosIntoBrain`) and emitted as `task_plan`, so the live todo panel and the gate
  see them (RC-4).
- Gate is consulted **before** the prose-only nudge logic; the bounded prose nudges (max 2)
  now end as incomplete instead of falling through to success.
- **Template synthesis removed from the agent path (RC-1):** the post-loop fallback now uses
  only `CodeArtifactWriter.extractFiles` — code the model actually emitted — and salvaged
  files must pass the verification gate before they can support a "completed" verdict.
  `syncFilesToDisk`/`synthesizeProjectFiles` remain available to the explicit artifact-sync
  IPC feature, but an agent run can no longer fabricate a project. Plan-only runs extract
  nothing.
- Explicit plan-only detection (`runOptions.planOnly`, `[PLAN MODE — READ-ONLY]`,
  `[ARCHITECT PHASE — PLAN ONLY]`, `[PLAN ONLY REQUEST]` markers): such runs end as
  **plan_ready**, implement nothing, and are never presented as completed (RC-6).
- System prompt now states a plan/checklist alone is never the finished task.

**Completion gate (`src/main/services/agent-runtime.ts`)**
- Gate rewritten (RC-3): **no give-up caps and no turn-limit bypass.** While turns remain,
  unfinished todos / unresolved failures / unverified edits always send the agent back to
  work. At genuine budget exhaustion the gate returns `incomplete` with a reason and the
  remaining step titles.
- Verification is no longer one-shot: it re-runs whenever unverified edits exist, so a failed
  verify followed by a fix attempt is always re-checked; a failed verify can never be
  forgotten (S5/S5b).
- New exported helpers: `parseMarkdownPlanTodos` (checkbox + Step-N lines, placeholder-safe),
  `mergePlanTodosIntoBrain` (never downgrades finished steps), `remainingBrainTodos`,
  `isTodoDoneStatus` (completed **or** verified counts as done).

**Split flow (`src/main/main.ts`)** — RC-7: architect phase runs with `planOnly: true`; if it
fails or returns an empty plan, the handler returns `failed` immediately and the editor phase
never starts on a phantom plan.

**Renderer (`src/renderer/src/store/agentStore.ts`, `App.tsx`, `MessageBubble.tsx`,
`src/shared/types.ts`)** — RC-5/RC-6:
- `sendPrompt` captures the run result: `runStatus` + `remainingTodos` are stored on the
  assistant message (`AgentMessage.runStatus`), the **success sound plays only for
  completed/plan_ready** (alert sound otherwise), and honest banners are appended for
  incomplete ("Remaining steps… type continue to resume"), plan_ready ("Plan ready — not yet
  implemented…") and failed runs.
- Plan-only is now triggered **only** by the explicit `/plan` command (or Plan Mode in the
  main process). Plain text starting with "plan " is a normal implementation request again.
- `App.tsx` handles `run_finished` events in the thought line; `MessageBubble.tsx` renders
  explicit Incomplete / Failed / Plan-ready banners, and the green "Execution Verified &
  Complete" card can no longer appear for incomplete/failed/plan_ready messages.

### D.2 Verification — two consecutive clean cycles (Boss's gate)

Both cycles ran the identical full gate on the final code. **Cycle 1 and Cycle 2: all green.**

| Check | Cycle 1 | Cycle 2 |
|---|---|---|
| `tsc -p tsconfig.main.json` (noEmit) | 0 errors | 0 errors |
| `tsc -p tsconfig.json` (renderer) | 0 errors | 0 errors |
| `npm run build` (main + Vite renderer) | OK | OK |
| Scripted agent scenarios (mock NVIDIA, real compiled service) | 9/9 scenarios correct | 9/9, identical |
| Scenario assertions (`check-scenarios.mjs`, 20 assertions) | ALL PASSED | ALL PASSED |
| Real Electron/Xvfb boot smoke | Window finished loading, 0 load failures | Same |

Scenario outcomes after the fix (`results/after-cycle1.json`, `results/after-cycle2.json`):
- **S1** todowrite-then-stop ×5: gate keeps the agent working → model's own `write_file` calls
  run, planned `index.html` + `styles.css` on disk, verify passes → **completed** (10 requests).
- **S2** markdown plan (Boss's case): plan parsed into todos, agent auto-continues, planned
  files created at planned paths, verify passes → **completed** (7 requests).
- **S2b** plan-forever: **incomplete** after the 24-turn budget, 3 remaining steps listed,
  **zero files fabricated**.
- **S3** `/plan`: **plan_ready**, 1 request, **zero files created**.
- **S4** HTTP 500 → **failed**. **S4b** mid-stream abort → **failed**, 3 pending todos
  preserved for resume.
- **S5** broken code: verify sequence `false → false → true` (re-verified after every fix
  attempt); completed only after a real pass, fixed file on disk.
- **S5b** never fixed: **incomplete**, verify failed on every attempt, never marked verified.
- **S6** plain Q&A: **completed** normally (no false incomplete).

Test harness: `tests/agent-false-done/` (`mock-nvidia.mjs`, `run-all.mjs`,
`run-scenarios.mjs`, `check-scenarios.mjs`, `run-extra.mjs`, `ui-smoke.mjs`, `results/`).
No real NVIDIA key was used anywhere. Nothing was pushed to GitHub; no release was cut.

---

## D2. Betterment roadmap (beyond this fix, for Boss's approval)

Requested by Boss (2026-12-06) while the fix was running: *"এটাকে কিভাবে আরো better করা যায়
একটু দেখো তো"* — how can this be made even better. These items are **not** part of this fix
pass; each is a separate, approvable upgrade, prioritised, and grounded in what MonoAgent
already has vs. lacks today.

1. **Deterministic stop-gate, Claude Code Stop-hook style.** *Why:* a run should be physically
   unable to stop as "complete" while tests/lint fail — enforced by the harness, not by trusting
   the model. *Today:* this fix moves MonoAgent most of the way there (the in-loop Brain Gate now
   re-runs workspace verification after every edit and can only end as incomplete). *Gap:* the
   existing `hooks-service` supports a `Stop` event but it fires *after* the run in `main.ts` and
   cannot veto completion; making user/project Stop-hook scripts (e.g. "run npm test") a blocking
   part of the gate is the remaining step.
2. **See-its-own-output loop (Antigravity-style browser verification).** *Why:* syntax checks
   can't catch a broken layout, a runtime exception, or an empty page — the agent must open what
   it built, read the console, look at it, and fix what it finds before declaring done. *Today:*
   `preview-service.ts` already serves the workspace and even injects console log/warn/error
   capture into the preview, `preview:capture-page` can grab screenshots, and the LivePreview
   panel exists — but the agent loop has **no tool** for any of it. *New work:* expose
   `preview_start / preview_console / preview_screenshot` as agent tools and make a clean
   console + screenshot check a required gate step after web builds.
3. **True parallel specialist subagents.** *Why:* big tasks pollute one context window; isolated
   subagents (own context, own worktree) returning only summaries let the lead orchestrate far
   bigger work — this is how Claude Code/Antigravity scale. *Today:* the 10 "specialists" are
   per-role model routing inside **one** session (recorded limitation), while a separate
   worktree service (`parallel-agent-service`, feature 30) and `parallel-runner` exist but are
   only reachable from a side panel, not from the lead agent's loop. *New work:* let the lead
   spawn/coordinate worktree subagents mid-run and merge their summaries + diffs.
4. **Cross-model self-review before completion.** *Why:* the model that wrote code is the worst
   reviewer of it; a different model catches different bugs. *Today:* per-role NVIDIA models and
   a Reviewer specialist already exist, and the parallel runner can invoke the reviewer — but
   nothing in the completion path ever does. *New work:* after the verify gate passes, the
   Reviewer role model reviews the run's actual diff; blocking findings reopen the run as
   incomplete with the findings as the next correction prompt.
5. **Project constitution + persistent learnings.** *Why:* Claude Code's edge is memory —
   project rules it always obeys and lessons it never has to be taught twice. *Today:*
   `MONOAGENT.md` hierarchy (user + project + nested, `CLAUDE.md` compatible, feature 36) is
   already auto-loaded into every prompt via `getWorkspaceRules`, and the Memory Vault
   (SQLite + FTS) exists. *Gap:* user corrections ("don't do X again") are not captured as
   learnings, and constitution rules are injected but never *checked*. *New work:* one-click
   "remember this correction" → Memory Vault + a gate lint that flags diff violations of
   constitution rules.
6. **Crash-safe resume + one-click rollback.** *Why:* long runs die (crash, power, closed
   laptop); recovery should be one click, not a restart from zero. *Today:* this fix makes
   failed/aborted runs return their remaining steps, live todos already persist to
   `.monoagent/todos.json`, sessions persist, and a git checkpoint is created before every turn
   with rollback UI. *Gap:* in-flight run state (current turn, messages, remaining steps as a
   resumable package) is not restored after an app crash. *New work:* persist run state per
   turn; on next launch offer "Resume interrupted run" alongside the existing checkpoint
   rollback.
7. **Automated eval benchmark as the release gate.** *Why:* "better than OpenCode / Claude
   Code / Antigravity" is only claimable with numbers. *Today:* no eval suite exists; this fix's
   scripted scenario harness (`tests/agent-false-done/`, mock-NVIDIA, 20 assertions on
   files-created / verify-pass / no-false-done) is a working seed. *New work:* a fixed suite of
   real tasks — build an app from scratch, fix a seeded bug, refactor without breaking tests,
   follow a plan end-to-end — scored automatically and run on every release; a release that
   regresses the score (or produces any false-done) does not ship.
8. **Long-task reliability: visible budgets, todo-preserving compaction, rate-limit awareness.**
   *Why:* 24-turn / 16k-token runs fail silently at limits; users should see the budget burning
   and never lose the plan to compaction. *Today:* a session token budget with a hard block
   exists (`usage-service`, feature 47), multi-key rotation/cooldown exists, and deterministic
   compaction exists (`plan-service.compactHistory`, `/compact`). *Gaps:* per-run turn/token
   budget is not shown live in the chat panel; compaction summarises history without an explicit
   guarantee that todo state survives (todos live in separate state today — the guarantee needs
   to be made structural and tested); NVIDIA 429s rotate keys but the run gives the user no
   visibility. *New work:* live budget meter per run, compaction that serialises the todo list
   verbatim into the compacted context, and a status-line indicator when a key rotation occurs.

---

## E. Full Everything-Check

Ordered by Boss (2026-12-06): *"সবকিছু চেক করো। Everything."* Read-only / smoke checks only —
nothing new was fixed in this section except where noted; everything else is logged as
findings. Runnable evidence: `tests/agent-false-done/run-extra.mjs` (32 service-level checks,
30 passed — the 2 failures are Finding E-1 below), `tests/agent-false-done/ui-smoke.mjs`
(CDP against the real app), `results/extra.json`, `results/ui-smoke.png`.

### E.1 Build & types — **PASS**
- `tsc` both configs 0 errors; `npm run build` OK (verified twice, §D.2).
- dist freshness: every changed `src/` file is older than its compiled `dist/` counterpart
  (mtime comparison on agent-runtime / nvidia-agent-service / main / agentStore vs. dist) —
  dist is current with src.

### E.2 Agent entry flows — **PASS (with one PARTIAL)**
- Normal run, `/plan`, Plan Mode wrapper, architect→editor split phases, parallel runner
  (2 roles return merged output), spec mode (requirements → design stage advance): all
  exercised live against the mock endpoint in `run-extra.mjs` and end in honest states
  (`completed` / `plan_ready` / per-role success) after the fix.
- Slash commands & skills (renderer prompt transforms in `agentStore` + `CLAUDE_AGENT_SKILLS`):
  **PARTIAL** — code-checked and type-checked; they all funnel into the runtime-tested
  `sendPrompt` path, but each individual slash command was not live-run in this pass.

### E.3 NVIDIA core — **PASS**
- Multi-key vault (mock-driven, per-key request counting): on **429** and on **401** the run
  fails over to the second key and succeeds; the failed key is hit **exactly once** per run
  (never retried). Rotation/cooldown/invalid marking all verified live.
- No plaintext keys: settings file on disk contains no key material (safeStorage-encrypted or
  memory-only); repo-wide + dist grep for `nvapi-…` key patterns (excluding the test folder's
  obvious mock strings) → **no matches**; `main_runtime.log` contains 0 key occurrences.
- Live model list: utility/embedding/rerank models are filtered from `getModels()` (verified
  with a rich mock list); per-role mapping resolves (orchestrator/reviewer = Nemotron Ultra,
  coder = Kimi, researcher = GLM Flash, matching Settings defaults).

### E.4 Tools — **PASS**
- Catalogue = 10 tools (`read_file, edit_file, write_file, delete_file, list_directory, glob,
  grep, bash, todowrite, verify_workspace`). Every one executed successfully in a temp
  workspace; bash output captured; unknown tool rejected cleanly.
- Rust-eligible batch path and TS fallback both execute correctly (see E.5); malformed-JSON
  repair works via the Rust `repairJson` (trailing-comma case) and the TS repair path used by
  the loop.
- **Exception:** path handling — see Finding E-1 (counted under Security, E.7).

### E.5 Rust core — **PASS (cargo unit tests NOT-TESTED)**
- Sidecar boots from `native/monoagent-core/target/release/monoagent-core`; live calls through
  `RustCoreService` all pass: vector top-k (indices/scores sane), diff hunks, scanDir,
  PageRank, repairJson, parallel `toolsBatch` (2 writes land on disk).
- Missing-binary fallback **proven at runtime**: with `binaryPath()` forced to null,
  `isAvailable()` is false and `executeToolBatchParallel` still completes tools via the TS
  path.
- `cargo test` **NOT-TESTED**: cargo/rustc are not installed in this environment (the release
  binary predates this pass; PERFORMANCE_ROUND2 recorded the engine E2E at 17/17).

### E.6 UI surfaces (real Electron/Xvfb, CDP) — **PASS (with NOT-TESTED items)**
- App boots; screenshot `results/ui-smoke.png` shows Explorer, hero, terminal, chat panel
  with live composer ("Ask the NVIDIA Agent…"), quick-action cards, status bar (Health 100%).
- CDP DOM checks PASS: window title, EXPLORER, MONOAGENT Studio hero, terminal tab, status
  bar, `window.monoagent` preload bridge, NVIDIA Core chip.
- Settings modal opens via Ctrl+, and **all 5 tabs render when clicked** (NVIDIA Command
  Center, Founder & Studio, Security & Sandbox, Appearance & Haptics, Keybindings &
  Shortcuts) with **0 renderer exceptions**.
- Command palette opens via Ctrl+P. Chat scroll/streaming behaviour is unchanged from the
  v1.2.0 CDP-verified fix and the streaming loop is covered by the §D scenarios.
- **NOT-TESTED in this pass:** Monaco editor with a real project open, Diff Review screen,
  MCP / Plugins / Schedules panels (present in code, not opened), preview panel with a running
  dev server. These were exercised in earlier release testing, not re-verified here.
- Minor observation: on **Linux**, the terminal's default PowerShell tab prints
  `execvp(3) failed` (PowerShell absent) — expected off-Windows; the product targets Windows.

### E.7 Security & permissions — **FAIL (Finding E-1) + PASS items**
- **Finding E-1 — HIGH — workspace path jailing does not exist in the tool engine.**
  `resolveInsideWorkspace` (`src/main/services/universal-tools.ts:58-63`) only normalises
  paths: absolute paths pass through unchanged and `../` is never rejected. Proven live in
  `run-extra.mjs`: the agent's `write_file` wrote a file **outside** the temp workspace via
  `../escape-….txt` and via an absolute `/tmp/abs-escape-….txt` path (both cleaned up after
  the test). This contradicts the README's "Workspace path jailing" claim and means a
  prompt-injected or errant agent can write/delete anywhere the user can. *Not fixed in this
  pass (outside the false-done scope, per instructions) — recommended as the next fix, before
  any new release: reject/resolve-and-check containment in `resolveInsideWorkspace` for all
  file tools, and audit `bash` separately (shell access is inherently unjailed and should be
  governed by the permission modes).*
- PASS: `webPreferences` — `contextIsolation: true`, `nodeIntegration: false`
  (`src/main/main.ts:192-193`). Note `sandbox: false` (line 194) — common for node-pty apps,
  logged as a LOW observation.
- PASS: permission modes gate correctly at service level (plan mode denies edits, allows
  reads; auto mode denies CRITICAL-risk commands). The live approval **modal** flow was
  **NOT-TESTED** in this pass.
- PASS: secret scanner detects and redacts NVIDIA key patterns (1 finding on a seeded sample,
  redaction verified).

### E.8 Data — **PASS (app-restart resume PARTIAL)**
- Settings persistence across reopen verified; PlanService todos + plan-mode persist across
  instances via `.monoagent/todos.json` (verified on disk); Memory Vault save + FTS search
  verified; chat-session save/load via MemoryService verified.
- **PARTIAL:** full app-restart session resume (UI restoring a prior session) was not
  re-verified end-to-end in this pass — service-level persistence underneath it passes.
  Crash-safe mid-run resume remains roadmap item D2-6.

### E.9 Packaging config — **PASS**
- `package.json`: author **Mono Software LGT**, copyright "Copyright © Mono Software LGT",
  NSIS x64 target, Rust sidecar in `extraResources`. `start.bat` is a valid launcher
  (`npm start`). `.github/workflows/windows-release.yml` parses as valid YAML.
- No push, no release, no version bump in this pass — local working tree only, per Boss's
  approval gate.

### E.10 Everything-check summary
| Area | Result |
|---|---|
| 1. Build & types | PASS |
| 2. Agent entry flows | PASS (skills/slash PARTIAL) |
| 3. NVIDIA core | PASS |
| 4. Tools | PASS |
| 5. Rust core | PASS (cargo unit tests NOT-TESTED — no toolchain) |
| 6. UI surfaces | PASS (Monaco/Diff/MCP/Plugins/Schedules/preview-server NOT-TESTED) |
| 7. Security & permissions | **FAIL — Finding E-1 (HIGH): no workspace path jailing**; rest PASS (approval modal NOT-TESTED) |
| 8. Data | PASS (app-restart resume PARTIAL) |
| 9. Packaging config | PASS |

---

## F. Fix-Everything Pass (Boss's order 2026-12-06)

Ordered by Boss (2026-12-06): *"যা যা ঠিক করার দরকার সব ঠিক করো"* — fix everything that
needs fixing from this report. Scope executed in priority order: Finding E-1 first, then
every NOT-TESTED / PARTIAL item from §E, then a full two-cycle re-verification. Local
working tree only — **no push, no release, no version bump** (Boss approves release
separately). New/extended evidence harnesses: `tests/agent-false-done/run-extra.mjs`
(46 checks, incl. new F.1–F.6 sections), `tests/agent-false-done/ui-smoke2.mjs` (34
real-Electron CDP checks, new), `tests/agent-false-done/run-cycle.sh` (the cycle gate,
new). Results: `results/extra-cycle{1,2}.json`, `results/after-cycle{1,2}.json`,
`results/ui-smoke2-cycle{1,2}.json`, `results/cycle{1,2}.log`, `results/ui-smoke2.png`.

### F.1 Finding E-1 — workspace path jailing: **FIXED**

**Design.** One shared containment primitive, `src/main/services/path-jail.ts`, used by
every layer that turns a path into disk access:

- Both the workspace root and the candidate are canonicalised **identically**: the
  deepest existing ancestor is resolved with `fs.realpathSync`, non-existent tail
  segments are re-attached unchanged. Containment is then a `path.relative` check on the
  two canonical forms (a result of `''`, or one not starting with `..` and not absolute,
  is inside). This blocks `../` traversal, absolute paths outside the root, and symlink
  escapes (a symlinked directory *or file* pointing outside), while never false-refusing
  a not-yet-existing workspace root or a root that is itself reached through a symlink.
- Exports: `resolveInsideWorkspace` (throws `Refusing path outside workspace: …`),
  `tryResolveInsideWorkspace` (boolean), `isPathInsideWorkspace`.

**Applied to (agent/model-influenced paths):**

| Path | Fix |
|---|---|
| `universal-tools.ts` (all file tools) | Local normalise-only helper deleted; read / write / edit / delete / list / glob / grep scope / `verify_workspace` all jailed. |
| `agent-runtime.ts` (Rust eligibility) | Path-bearing calls must pass the full TS jail before the Rust sidecar (whose containment is lexical only) may take them; failures fall back to the TS path, which returns the jail error as the tool result. |
| `code-artifact-writer.ts` | Extraction uses the jail in both the fenced-block and `cat`-EOF paths (replacing a buggy prefix `startsWith` check), plus a fence-tag guard: a fence tag containing a `..` segment is refused outright (the fence regex's `\b` anchor would otherwise launder `../../evil.txt` into an in-workspace `evil.txt`). |
| `preview-service.ts` | Served file must satisfy `isPathInsideWorkspace`, else HTTP 403 — the URL path is attacker-controlled. |
| `drive-service.ts` | Two-level jail in `syncFile` (tenants root → tenant/project dir → file); `syncProject` / `downloadProject` cloud dirs jailed. |
| `fs-service.ts` | Mutations hard-jailed to the active workspace root: `writeFile`, `deleteFile` (plus explicit refusal to delete the root itself), `renamePath` (source + destination), `saveAttachment` containment-checked. Reads (`readFile` / `readDirectory` / `readImage`) deliberately left permissive — they serve the user's own file picker/explorer in the trusted renderer; every renderer `fs.writeFile` call site was verified to target in-project files only. The old `verifyPathContainment` was a no-op and is now documented as such. |
| Rust sidecar (`native/monoagent-core/src/tools.rs`) | `resolve_inside` gained the same symlink containment (canonicalise workspace + deepest existing ancestor), plus a 5-test `jail_tests` module. |

**Audited and safe by construction** (fixed internal filenames, no model-influenced
paths): repo-map, hooks, mcp-client, parallel-agent, semantic-index, plan and
permission-mode services, the main-process bundle export, git-service (cwd only).

**`bash` is not jailed** — a shell cannot be path-jailed honestly. It is governed by the
permission/approval gate instead, which this pass found **broken and fixed** — see F.2.

**Regression results** (`run-extra.mjs` F.1–F.4, all passing in both cycles): `../`
escape, absolute escape, and read/edit/delete/list/grep escapes all refused with the
outside file intact; nested legitimate paths and in-workspace `..` still work; symlink
escape refused, in-workspace symlink works; `verify_workspace` escape refused; artifact
extractor drops traversal payloads; FsService mutation jail; PreviewService serves a
legit file (200) and refuses traversal and `/etc/passwd` (403); DriveService `syncFile`
jail. The 2 previously failing E-1 checks in `results/extra.json` now pass; the suite
grew from 44 to **46/46**.

### F.2 New critical finding of this pass — approval gate consulted twice, run hangs on denial: **FIXED**

Found by the new live approval-modal test (F.4), not by §E. Symptom in the real app:
approve/deny a shell command once, and if the answer was **deny**, the agent run hung
forever (`isRunning` never cleared; every later prompt queued behind it).

Root cause: a single `bash` call is a Rust-eligible "heavy single", so
`runRustRun` consulted the command gate; on a blocked verdict it aborted to the TS
fallback `runSingle`, which consulted the gate **again** — a second approval modal for
the same command. Service-level proof: a counting gate is consulted **2× on deny, 1× on
allow**. With a human in the loop, the second request was effectively invisible and the
run waited on it (until the 5-minute safety timeout added in this pass).

Fixes:

- `agent-runtime.ts`: gate verdicts are memoised per tool-call id for the duration of a
  batch (`gateCache`) — **one tool call = one gate consultation**, whichever path
  reaches it first. New regression checks `run-extra.mjs` F.6 count consultations in both
  the deny and allow cases: exactly 1, block/run behaviour unchanged.
- `agentStore.ts` (defense in depth): approvals are now a **queue** — a second request
  can never overwrite an unanswered one in the UI; `respondApproval` reveals the next
  queued request. (Previously the modal state was a single slot.)
- `main.ts`: the gate itself was wired for the first time in this pass — before it,
  `securityService.requestApproval` had **no caller** in the agent path, so the
  permission modes existed but never actually gated an agent command. Wiring:
  `classifyRisk` → `permissionModeService.decide` (deny ⇒ block with reason; ask ⇒
  approval modal; allow ⇒ run). `security-service.ts` `requestApproval` also gained the
  5-minute safety timeout (denies instead of hanging forever if no UI answers).

Live proof (ui-smoke2, both cycles): modal appears → **Reject** → command blocked, no
side-effect file, run completes; modal appears → **Authorize Execution** → command runs,
marker file created.

### F.3 Slash commands & skills (was PARTIAL): **VERIFIED LIVE**

Each command was live-run in the real app against the recording mock endpoint
(ui-smoke2), asserting what actually reached the model: `/fix` → `[SKILL: Bug
Investigator & Repair]`, `/review` → `Security & Hardening Audit`, `/test` →
`Test-Driven Autopilot`, `/architect` → `Architect & Scaffold`, `/ui` → `UI Virtuoso`,
`/refactor` → `Smart Refactor`, `/doc` → `Architect & Scaffold`, `/audit` → `Security &
Hardening Audit`; `/plan` → the plan-format `[PLAN ONLY REQUEST]` prompt (no skill
prefix, by design); `/compact` → purely local (zero model requests, "Context Compacted"
system message). An active skill selected without a slash command also injects its
`[SKILL: …]` prefix + system prompt. All pass in both cycles.

### F.4 Rust cargo unit tests (was NOT-TESTED): **PASS**

The toolchain existed at `~/.cargo/bin` (cargo/rustc 1.100.1) — it simply was not on
PATH in the previous pass; no installation was needed. `cargo test` in
`native/monoagent-core`: **5/5 pass**, including the new path-jail tests (nested path
allowed, `..` refused, absolute-outside refused, absolute-inside allowed, symlink escape
refused + in-workspace symlink allowed). `cargo build --release` re-run; the rebuilt
sidecar is what the cycles exercised.

### F.5 UI surfaces (were NOT-TESTED): **VERIFIED in real Electron/Xvfb via CDP** (`ui-smoke2.mjs`, 34 checks)

- **Monaco editor** — real temp project opened via the same store actions the UI uses;
  file opened, real mouse click into the editor, typed, **Ctrl+S, bytes verified on
  disk**. This exposed a real defect, fixed in this pass: the editor loaded Monaco from
  the **jsDelivr CDN at runtime** (`@monaco-editor/react` default loader), so the editor
  and Diff Review stayed blank offline. Monaco is now bundled locally: `monaco-editor`
  is a direct dependency (0.57.0), `loader.config({ monaco })` + all five language
  workers are wired in `src/renderer/src/main.tsx`, and the bundled worker files are in
  the build output. Also fixed: the ghost-text provider lacked
  `disposeInlineCompletions`, which threw a TypeError on editor unmount once Monaco
  actually loaded — a no-op implementation was added.
- **Diff Review** — a mock agent `write_file` run produced the Files Changed tray;
  "Review All" opened the Monaco **diff editor** (`.monaco-diff-editor` mounted,
  `layoutMode === 'diff'`, changed file listed).
- **MCP / Plugins / Schedules** — Command Center panel opened; MCP tab renders including
  the Plugins section; Agents tab renders the Schedules section. No renderer exceptions.
- **Live Preview** — the app's preview server serves the real project file; a real local
  dev server (fixture HTTP server on port 5173, one of the probed well-known ports) is
  detected as open by `preview.detectPorts()`; the Preview layout renders its view.
- **Approval modal** — see F.2 (deny + approve both exercised end-to-end).
- **App-restart session resume** — after a full quit and relaunch with the same
  userData, the project reopens automatically, the persisted session is listed, and
  `switchSession` restores its 9 messages with their real content (also visible in the
  DOM). Todos restore rides the same persisted-state path (`.monoagent/todos.json`
  hydration in `App.tsx`).
- The original `ui-smoke.mjs` also passes **11/11** in both cycles (its composer check
  was made order-insensitive: with Monaco working, the first `<textarea>` in DOM order
  is no longer the composer's).

### F.6 `sandbox: false` (LOW observation): **TESTED — reverted, with reason**

`sandbox: true` was built and booted in the real app. The window opens, but the
**preload bridge never registers** (`window.monoagent` is `undefined`; the renderer
throws `Cannot read properties of undefined (reading 'fs' / 'pty' / 'agent')`). Root
cause: the tsc-built preload performs `require("../shared/types")`, and Electron's
sandboxed preload loader only permits a small builtin module set — relative requires
are refused. Per the pass rule (keep only if boot + bridge + terminal all pass),
`sandbox: false` was **kept**, with an explanatory comment at the flag in `main.ts`.
The durable fix is to bundle the preload into a single file (no relative requires) and
then flip the flag — recommended as a follow-up, not attempted here because it changes
the build pipeline for the whole bridge.

### F.7 Terminal default shell on non-Windows (minor observation): **FIXED**

Three layers, Windows behaviour unchanged:

- `terminal-service.ts`: non-Windows shell list contains only shells that exist
  (`/bin/bash`, `/bin/zsh`, `/bin/sh` fallback); `createTerminal` has a platform sanity
  net — an `.exe` / Windows-path / missing shell requested off-Windows falls back to
  `/bin/bash` or `/bin/sh` (verified live: an explicit `powershell.exe` PTY request on
  Linux runs bash and echoes correctly, no `execvp`).
- `terminalStore.ts`: new tabs resolve their default shell from the reported
  available-shells list instead of a hardcoded `powershell.exe`.
- **Residual bug found by the new test and fixed:** the store's *seeded* first tab was
  still `{ title: 'PowerShell', shell: 'powershell.exe' }`. The seed is now
  platform-neutral (`title: 'Terminal', shell: ''` = platform default), and
  `loadShells()` adopts the real first available shell (name + path) into the untouched
  seed tab. Verified live: the default tab is titled **Bash** on Linux with no `execvp`
  error anywhere.

### F.8 Two consecutive clean cycles: **PASS**

Each cycle = `tsc` (both configs) + `npm run build` + `cargo test` + the 9 false-done
scenarios with `check-scenarios.mjs` + `run-extra.mjs` + `ui-smoke.mjs` +
`ui-smoke2.mjs`, run back-to-back via `run-cycle.sh`. (Two earlier attempts were
correctly discarded: one exposed the F.5 Monaco `disposeInlineCompletions` crash and an
order-sensitive ui-smoke check; one was interrupted by a service restart. The count
restarted after each, per the gate rule.)

| Check | Cycle 1 | Cycle 2 |
|---|---|---|
| `tsc` main + renderer | 0 errors | 0 errors |
| `npm run build` | OK | OK |
| `cargo test` | 5/5 | 5/5 |
| False-done scenarios | 9/9, assertions 20/20 | 9/9, assertions 20/20 |
| `run-extra.mjs` | **46/46** | **46/46** |
| `ui-smoke.mjs` | 11/11 | 11/11 |
| `ui-smoke2.mjs` | **34/34** | **34/34** |
| Renderer exceptions | 0 | 0 |

Cycle logs are line-identical in every check line (`results/cycle1.log`,
`results/cycle2.log`). §E.10 is superseded accordingly: E-1 is fixed (F.1), slash/skills
PARTIAL → verified (F.3), cargo tests NOT-TESTED → 5/5 (F.4), Monaco/Diff/MCP/Plugins/
Schedules/preview NOT-TESTED → verified (F.5), approval modal NOT-TESTED → verified
(F.2/F.5), app-restart resume PARTIAL → verified (F.5), terminal observation → fixed
(F.7). Remaining honest limitations: live agent paths are still mock-endpoint-tested
only (no real NVIDIA key is available to the agent, by design); the Windows NSIS build
was not re-cut — this pass is a **local verified fix only**, no push, no release, no
version bump, awaiting Boss's separate approval.

---

## G. Best-Agent Implementation Pass (Boss's order 2026-12-06)

Boss's order (verbatim): "তাহলে এটা totally সব implement করে দিও হ্যাঁ কোন যেন missing না থাকে কোন যেন bug না থাকে" — implement EVERYTHING from `GITHUB_BEST_AGENT_RESEARCH.md` (20 prioritised upgrades, P0 ×6 / P1 ×8 / P2 ×6), plus any D2 roadmap item the research confirms but the 20 do not cover. D2 mapping verified before starting: all 8 D2 items are covered by the 20 (D2-1→#1, D2-2→#4, D2-3→#7, D2-4→#8, D2-5→#14, D2-6→#13+#5, D2-7→#2, D2-8→#10), so no D2 remainder was left over. Licences respected: patterns/ideas only from proprietary Claude Code; MIT/Apache patterns adapted, no copyleft code copied.

Test harnesses added this pass: `tests/agent-false-done/run-best.mjs` (**73 checks**, mock NVIDIA endpoint only), `tests/agent-false-done/ui-smoke3.mjs` (**20 checks**, real Electron/Xvfb/CDP), `tests/evals/` (eval harness, Layers 1–3). All are wired into `tests/agent-false-done/run-cycle.sh`.

### G.1 Per-item status

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Blocking Stop hooks | ✅ Implemented | `HooksService.runGate` (any failure blocks; 120 s timeout); completion Gate 5 fires only when files changed; main's post-run Stop fires only for non-completed endings (no double test-suite runs). B1: failing hook reopens the run with its output as the correction; always-failing hook ⇒ `incomplete`, never completed. |
| 2 | Eval harness | ✅ Implemented | `tests/evals/run-evals.mjs`: Layer 1 = run-extra 46/46 + run-best 73/73 as the contract suite; Layer 2 = 9 scenarios + 20/20 assertions with a **false-done incident metric = 0**; Layer 3 = 12 real-task fixtures (`tests/evals/fixtures/`) with shell verifiers — runs only with `NVIDIA_API_KEY` in env, otherwise every fixture reports **SKIPPED** (verified: "0/12 (all skipped — no key)"). Seeded `tests/evals/monoagent-failures.yaml` (10 known failure patterns from this audit). `.github/workflows/evals.yml` runs Layers 1–2 (YAML parse-validated locally; Actions cannot execute from here). |
| 3 | Per-edit lint/test feedback | ✅ Implemented | `project-check.ts` discovers package.json lint/typecheck/check + test scripts; after any mutating batch the checks run ONCE and the result is appended to the tool output; failure feeds the completion gate's failed-command state. B3 incl. live fix-loop (failing lint → correction → pass → completed). |
| 4 | Preview console/screenshot tools | ✅ Implemented + UI-verified | `preview_console` captures page errors via an injected bridge POSTing to the preview server (`errors=N` marker feeds Gate 6); `preview_start`; `preview_screenshot` captures the served page offscreen to `<ws>/.monoagent/preview-screenshot.png`. B4 service-level + **ui-smoke3: real PNG on disk (7,587 bytes, PNG magic)** in the real app. |
| 5 | Shadow-git checkpoints + rewind | ✅ Implemented + UI-verified | Bare shadow repos under userData (`git --git-dir/--work-tree`); `createCheckpoint`/`rollbackCheckpoint`/`getFileAtCommit` fall back to shadow outside git repos (real-git behaviour unchanged). Two real bugs found & fixed: shadow repo must be `--bare`; an empty workspace needs an `--allow-empty` first commit. Renderer: **combined rewind** — Undo Changes rolls back code AND truncates the conversation turn (`rewindToCheckpoint`). B5 + ui-smoke3 (file restored, turn removed). |
| 6 | .monoagentignore | ✅ Implemented | `agent-ignore.ts` (gitignore subset, mtime-cached, negation last-match-wins) enforced in all file tools, artifact extraction, search service, and the semantic indexer. B6: 14/14. |
| 7 | spawn_agent worktree subagents | ✅ Implemented | Sub-runs execute the full agent loop in an isolated worktree (git worktree for repos, filtered copy otherwise), merge new/changed files back, return summary-only; deletions reported, not applied. Depth cap 1 (catalogue filter + provider refusal). **Real bug found & fixed:** `runPrompt` aborted the "current" run on entry, so spawning killed the lead run — abort controllers are now a set, sub-runs skip the entry abort, user Stop aborts all. B7 (merge-back, cleanup, nested-spawn refusal). |
| 8 | Cross-model review gate | ✅ Implemented | Gate 7: when files changed since the last passed review, `NvidiaAgentService.reviewDiff` sends the real diff (git diff or file contents) to the **Reviewer role model** with a strict VERDICT contract; BLOCKING reopens the run with the findings; no verdict (error/unparseable) is treated as no-verdict, never as approval. B8 (BLOCKING → fix → APPROVE → completed; review calls ≥2). |
| 9 | Trajectories / replay | ✅ Implemented + UI-verified | `trajectory-service.ts` records every run (tool steps with args/results, gate interventions, earned status) as JSONL under userData; Command Center section lists runs, replays steps, exports a run as an eval case. Wired via a `trajectoryHook` on the brain state + gate recording in runPrompt. B9 round-trip + ui-smoke3 (list shows completed runs, replay opens). |
| 10 | Compaction + budgets + rotation | ✅ Implemented + UI-verified | plan-service `compactHistory` serialises the todo list **verbatim** into summaries; mid-run proactive compaction in the agent loop (token-estimate trigger, tool-pair-safe cut window, todos verbatim); `budget` stream events (turn/maxTurns/est. context/compacted) and `key_rotation` events (reason included) drive the chat telemetry strip (turn chip + "key rotated" chip). B10 (verbatim survival through compaction, 429 rotation completes the run) + ui-smoke3 (budget/rotation wiring renders in the strip code path; rotation verified at service level). |
| 11 | Step snapshots + undo_last_step | ✅ Implemented | Runtime snapshots the workspace (shadow git) before every mutating batch (cap 50/run-workspace); `undo_last_step` tool pops and reverts one step. B11 (write A, write B, undo → B gone, undo → A gone; empty-stack undo fails cleanly). |
| 12 | Auto-format on write | ✅ Implemented | `formatter-service.ts`: settings command template wins; else the project's own local prettier (only when the project declares/configures it); formattable-extension allowlist; never fails the tool; reports only when bytes changed. B12 (stub formatter proves invocation + note; disabled ⇒ untouched). |
| 13 | Crash-safe resume | ✅ Implemented + UI-verified | In-flight run record in localStorage (prompt/project/session/startedAt) written at run start; clean finishes settle it; a record left at `running` by a dead process triggers the **Resume banner** at next launch; Resume restores the session context and sends a continue prompt carrying the remaining task steps. ui-smoke3: seeded crashed record → banner → click Resume → continue prompt sent, run completes, banner clears. (Honest scope: the main-process model context of the dead run is not resurrected; resume = session + remaining steps + state inspection, by design.) |
| 14 | MONOAGENT.md constitution + /remember | ✅ Implemented + UI-verified | `constitution.ts` extracts never/must-not rules from MONOAGENT.md/CLAUDE.md; Gate 4 lints files written this run and reopens on violations (epoch-keyed). `/remember <text>` captures a correction with NO agent run: appends to MONOAGENT.md `## Learnings` + saves to the Memory Vault + confirms in chat. B14 (banned `eval(` blocked → corrected → completed) + ui-smoke3 (note lands in MONOAGENT.md, confirmation message shown; the learnings were then visibly injected as workspace rules into the next run's prompt). |
| 15 | Recipes | ✅ Implemented + UI-verified | `recipes-service.ts`: validated parameterised workflows in `.monoagent/recipes/*.recipe.yaml` — a constrained YAML-subset parser with line-numbered validation errors (no YAML dependency exists); Command Center panel with param inputs and Run (renders steps → agent prompt). B15 (parse/validate/render/service) + ui-smoke3 (fixture recipe listed; Run sends the rendered prompt with `{{thing}}` substituted). |
| 16 | Hub blocks import/export | ✅ Implemented + UI-verified | `.monoagent-block.json` (kind/version/blockType skill\|rule\|prompt, validated, 20 KB cap): skills/prompts install as plugins carrying `block-content.md`; rules append to MONOAGENT.md Learnings. Command Center Blocks section (paste-to-import, form-to-export). B16 round-trip + ui-smoke3 (import installs the plugin on disk + confirmation). |
| 17 | Agent config export/import | ✅ Implemented + UI-verified | One JSON (`monoagent-config` v1): role models, default model, formatter settings, permission mode (applied via PermissionModeService). **API keys are never exported** (asserted in tests). Settings → NVIDIA Command Center gains Export/Import. B17 + ui-smoke3 (Export fills the textarea with the config JSON). |
| 18 | ACP client | ✅ Implemented (client only) | `acp-client-service.ts`: real JSON-RPC over stdio — initialize → session/new → session/prompt, consuming `session/update` notifications, with timeouts and process cleanup. Command Center ACP section (command/args/prompt, persisted locally). B18 against a fixture ACP agent: full round-trip (agentInfo, sessionId, streamed update, `end_turn`) + a dying agent fails cleanly. Honest scope: client only, no ACP hosting. |
| 19 | Tool-call inspector | ✅ Implemented | `tool-inspector.ts`: independent deterministic rules — deny (fork bomb, mkfs/raw disk writes, reverse shells, credential exfiltration), ask (rm -rf, sudo, download-and-execute, force-push, publish, credential reads), path rules for credential/system paths. Layered into the main command gate (deny blocks; ask forces the approval modal even in permissive modes) and into `SandboxService.checkCommand`/`checkPath`. B19 verdict table (13 shell cases + path cases + sandbox integration). |
| 20 | Agent modes | ✅ Implemented + UI-verified | Orchestrator (all tools) / Architect (read-only) / Debug (read + shell, no file mutation): mode → role-model mapping (architect/debugger), advertised catalogue filtered AND the runtime refuses denied calls outright (incl. the Rust path). Composer mode switcher chips. B20 (architect write refused, nothing on disk; debug shell works, write refused) + ui-smoke3 (switcher renders, clicking Architect sets the store mode). |

### G.2 Final verification — two consecutive clean cycles

Full suite per cycle (`tests/agent-false-done/run-cycle.sh`): tsc (both configs), `npm run build`, Rust `cargo test`, 9 false-done scenarios + 20 assertions, run-extra, run-best, ui-smoke, ui-smoke2, ui-smoke3, eval harness Layers 1+2.

- **Cycle 4 — CLEAN** (`results/cycle4.log`): tsc ×2 = 0 errors; build OK; cargo 5/5; scenarios 20/20 assertions; run-extra **46/46**; run-best **73/73**; ui-smoke **11/11**; ui-smoke2 **34/34**; ui-smoke3 **20/20**; evals GREEN, **false-done incidents 0**; 0 renderer exceptions.
- **Cycle 5 — CLEAN** (`results/cycle5.log`): identical results in every line (diff of PASS/FAIL lines between cycle4.log and cycle5.log is empty).

One earlier attempt (cycle 3) was discarded and the count restarted: a renderer tsc error (`TS2367` in the new resume filter comparing against a non-existent `'done'` task-step status) failed the cycle even though every runtime suite passed; the filter was corrected to the real `TaskStep` statuses (`pending`/`active`) and two fresh consecutive cycles were run.

### G.3 Honest limitations

- All live agent paths remain **mock-endpoint-tested only** — no real NVIDIA key is available to the build agent, by design; Layer 3 of the eval harness exists for exactly this and reports SKIPPED without a key.
- The ACP client is verified against a fixture agent speaking the protocol, not against a third-party production ACP agent.
- The GitHub Actions eval workflow is parse-validated but cannot be executed from this environment.
- Subagent merge-back applies file creations/modifications; subagent **deletions are reported, not applied** (deliberate safety choice).
- Crash-safe resume restores the session + remaining steps; it does not resurrect the dead process's in-flight model context.
- No GitHub push, no release, no version bump in this pass — local verified implementation only, awaiting Boss's separate approval. HEAD remains `22ddae5`.
