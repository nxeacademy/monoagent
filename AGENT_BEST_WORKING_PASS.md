# MonoAgent — "Best Working" Agent Pass + Chat Run View UI Polish

Date: 2026-12-06 · Base: v1.3.0 (563dfb9) + Token Usage Meter removal (1ca5f01)
Status: **LOCAL ONLY** — committed locally, NOT pushed, NOT tagged, NOT released.
All agent tests use the mock NVIDIA endpoint only. No real key was used or requested.

Local commits:
- `4b4f85f` — Best-working agent pass (scopes 1–5)
- `b18e5a6` — Chat run view UI polish (Boss screenshot)
- `7853bcb` — Thinking header: drop the squeezed active-tool chip
- (this report committed on top)

---

## Scope 1 — Evals CI failure: FIXED (root cause proven)

**Before:** Evals workflow #47616508731 went RED on push to main: **39/40** L1 checks in CI vs **46/46** locally for the same run-extra suite; the exact failing check was unknown because no results were uploaded.

**Root cause (reproduced exactly):** `resources/bin/monoagent-core` and `native/monoagent-core/target/release/monoagent-core` are gitignored build artifacts. `evals.yml` never built the Rust sidecar, so in CI `rustCore.isAvailable()` was false: the `rust sidecar available` check FAILED and the 6 dependent sub-checks were silently skipped by an `if (avail)` block — 46 − 6 skipped = 40 total, 39 passed.

**Local reproduction:** with both binaries temporarily moved away, the old harness shape gives 39 passed; with the harness fix (below) the same no-binary run reports **39/46 with every failing check named** (`rust: rust sidecar available`, `vector top-k`, `diff hunks`, `scanDir`, `PageRank`, `repairJson`, `toolsBatch`). Binaries restored afterwards; suite back to 46/46.

**Changes:**
- `.github/workflows/evals.yml`: added Rust toolchain + `cargo build --release` sidecar step copied into `resources/bin/` (mirrors the Windows release workflow), and an `actions/upload-artifact` step (`if: always()`) uploading `eval-*.json`, `eval-scorecard.json`, `extra.json`, `best.json`.
- `tests/agent-false-done/run-extra.mjs`: stable totals — when the sidecar is unavailable, the 6 sub-checks are now recorded as explicit failures with the reason instead of being silently skipped. Total is 46 in every environment.
- `tests/evals/run-evals.mjs`: writes `results/eval-scorecard.json` so the scorecard itself is in the artifact.

**Honest limitation:** CI can only be fully proven on the next push (this pass is local-only by Boss's order). Locally the failure mode, the fix, and the deterministic totals are all proven; the workflow change is a direct mirror of the already-green Windows release workflow's sidecar build.

## Scope 2 — End-of-run self-verification: STRENGTHENED (3 real holes closed)

Audit of `agent-runtime.ts` / `nvidia-agent-service.ts` found completion could happen without the target project's own build/test ever passing:

1. **No mandatory final project check.** The gate verified per-file syntax (Gate 1) and per-edit project checks ran as feedback, but nothing required the project's own commands to pass at the final state. **Fix:** new Gate 2b in `evaluateBrainCompletionGate` — if the project defines check commands (`package.json` lint/typecheck/check/test via `discoverProjectCheckCommands`), they must have passed at the current `editEpoch` (`brainState.projectCheckPassedAtEpoch`); failure returns a correction prompt while turns remain, or `incomplete` at budget end. No commands defined ⇒ exempt (recorded). Plan-only/read-only runs write no files, so the gate never triggers for them. A verdict safety net in `runPrompt` also ends a run `incomplete` if files changed but the project-check epoch was never covered.
2. **Project-check failure could be waved away.** Any successful bash command cleared `brainState.lastFailedCommand`, including a `[project checks]` failure — `echo ok` literally cleared a failing test suite. **Fix:** a `[project checks]` failure is now cleared only by a check-like command (tsc/test/vitest/jest/pytest/lint/build/check) actually passing, or by the project checks themselves passing.
3. **Extra fenced files bypassed all verification.** Fenced blocks written after the loop (files not already written by tools) were saved with no gate at all. **Fix:** that path now resets `verifiedAfterLastEdit`, bumps `editEpoch`, and runs the full completion gate; a gate failure sets `incompleteReason`.

**Proof (run-robust R10):** pre-seeded workspace with a failing `npm test` — model writes buggy `math.js` and repeatedly claims "Done" → run ends **incomplete** (24 requests, never completed). Same project, model repairs after gate feedback → **completed**, only after the suite passes at the final epoch.

## Scope 3 — Tool-call robustness under real NVIDIA conditions: HARDENED

New suite `tests/agent-false-done/run-robust.mjs` (13 checks, all mock):

| Case | Before | After |
|---|---|---|
| Malformed tool JSON (`{...,,}`) | parse-error feedback existed | Recovered (repair or retry) → completed, file written |
| Truncated tool JSON (stream cut mid-args) | TS repair fallback existed | Path+content recovered, file content verified on disk |
| Bash tool timeout | Fixed 90 s timeout existed | Same, now env-configurable (`MONOAGENT_TOOL_TIMEOUT_MS`); test at 800 ms: timeout surfaces as a failed tool result, run recovers and completes (~5 s) |
| Single-key HTTP 429 | Whole-run retry existed | Verified: backoff retry → completed (3 requests) |
| HTTP 500 on key 1 of a pool | Rotation existed | Verified: in-attempt rotation, per-key counts `{key-one:1, key-two:1}` |
| Mid-stream socket drop | Ended failed | Verified: failed in 32 ms, no hang, no false-complete |
| **Mid-stream stall (chunk, then silence)** | **Hung forever on `reader.read()`** | **Fixed:** per-read idle timeout (`MONOAGENT_STREAM_IDLE_TIMEOUT_MS`, default 90 s) → failed in 1.5 s in test. (First implementation cancelled the reader before rejecting, which resolved the read as `{done:true}` and let the turn end "naturally" — caught by this test, fixed to reject-first.) |
| **Hung connection (accept, never respond)** | **Hung forever — fetch had no timeout except user Stop** | **Fixed:** per-attempt timeout in `fetchChatCompletion` (`MONOAGENT_FETCH_TIMEOUT_MS`, default 120 s) combined with the user abort signal; network errors/timeouts cool the key down and rotate to the next key; all-keys failure throws the real error → run ends failed in 1.5 s in test |

## Scope 4 — Long-task endurance: ONE REAL BUG FOUND + FIXED

18-step scripted task (todowrite with 8 steps, 8 large `write_file`s with per-step todo updates):
- Completes with all 8 files on disk, zero remaining todos, gate holds. ✓
- **Bug:** compaction never fired. `compactMessagesIfNeeded` estimated context from message `content` only, but a tool-heavy run's context lives in assistant `tool_calls` arguments (large file contents), which were counted as 0. **Fix:** the estimator now counts `tool_calls` name+arguments lengths. After the fix, the compaction event fires mid-run and the summary preserves the todo list verbatim (asserted via the run's budget events + final todo state).

## Scope 5 — Eval fixtures: +4 realistic mock fixtures

New `tests/evals/fixtures-mock/` + deterministic runner `tests/evals/run-mock-fixtures.mjs` (same bar as Layer 3 — status `completed` AND verify command exit 0 — but key-free against the mock endpoint), wired into `run-evals.mjs` as Layer 2c and into `run-cycle.sh`:

| Fixture | Kind | Verify |
|---|---|---|
| `frontend-landing` | Frontend-only landing page | files exist, hero markup + CSS present |
| `backend-health-api` | Backend-only Node HTTP API | `node --test` (health + 404) |
| `fullstack-todo` | Full-stack todo (API + page + client) | files, API wiring both sides, `node --check` |
| `bugfix-cart-total` | Bug-fix in existing code (double discount) | `node --test` (3 tests) |

**Pass rates:** before this pass the mock-fixture layer did not exist (0 fixtures). After: **4/4**, and the eval scorecard grew from 3 layers to 4 (see below).

## Chat Run View UI Polish (separate commit `b18e5a6` + `7853bcb`)

Boss's screenshot of a live run at ~420–480 px panel width showed clipping and cramped rows. Layout/spacing/overflow only — no colour or redesign changes, no other screens touched.

| # | Defect | Fix |
|---|---|---|
| 1 | Horizontal clipping at panel left edge | `min-w-0` + `overflow-hidden`/`overflow-x-hidden` guards on the ChatPanel root, scroller, MessageBubble root/bubble, Markdown root, LiveTodoPanel; prose wraps (`break-words`/`overflow-wrap:anywhere`) |
| 2 | Crammed one-line run header | ChatPanel telemetry strip rebuilt as two lines: row 1 = spinner + NVIDIA + tool summary (truncates safely) + Stop; row 2 = `turn 3/24`, `~1.2k ctx`, elapsed, compacted/key-rotated/queued as small muted chips that wrap |
| 3 | Tool-name chips row messy/overflowing | Inline code chips in MarkdownMessage are now `inline-block`, `max-w-full`, `break-all` — chip sequences (`preview_start` / `preview_console` / `preview_screenshot`) wrap cleanly |
| 4 | Thinking header cramped/misaligned | Aligned spinner + label + elapsed, header wraps instead of squeezing, collapsible chevron pinned far right; the squeezed 1-char active-tool chip was removed (running tool is shown in the trace + live strip) |
| 5 | BASH card command truncated mid-string, badge colliding | Live tool strip (MessageBubble) and ToolCallCard restructured: name + status badge on their own row, command in a wrapping mono block below (`whitespace-pre-wrap break-all`, scrollable); ThinkingBlock command rows do the same |
| 6 | Progress row / user bubble / identity row spacing | LiveTodoPanel progress row min-width/overflow guards; agent identity row keeps model chip truncation with tooltip + flex-wrap; user bubble text wraps anywhere |

Note: `ToolCallCard` is currently not referenced by any other component (the run view renders tool activity via ThinkingBlock + the live strip); its layout was fixed anyway so it is safe when used.

**Proof:** `tests/agent-false-done/ui-polish-shot.mjs` boots the real Electron app under Xvfb, seeds a live run view (thinking block, running bash with a 150-char command, tool chips in prose, two-line header, 8/8 ALL VERIFIED todos) via `window.__mono` at a **420 px** chat panel:
- `scroller.scrollWidth (414) == clientWidth (414)` — no horizontal overflow
- **Zero** elements in the panel extend past its left/right edges
- Screenshots (visually inspected — header rows clean, chips wrap, BASH command fully visible inside its mono block, badge aligned):
  - [monoagent-chat-run-view-polished.png](sandbox://workspace/your_files/monoagent-chat-run-view-polished.png)
  - [monoagent-chat-run-view-polished-top.png](sandbox://workspace/your_files/monoagent-chat-run-view-polished-top.png)

## Full-suite gate — TWO CONSECUTIVE CLEAN CYCLES

`tests/agent-false-done/run-cycle.sh` (extended this pass with run-robust) — **Cycle 6: CLEAN** and **Cycle 7: CLEAN**, identical check lines:

- tsc (main + renderer): 0 errors · `npm run build`: OK · cargo test: 5/5
- False-done scenarios: 9 scenarios, 20/20 assertions
- run-extra: 46/46 · run-best: 73/73 · run-robust: **13/13** (new)
- ui-smoke: 11/11 · ui-smoke2: 34/34 · ui-smoke3: 20/20 · 0 renderer exceptions
- Eval scorecard: L1 contract 46/46 · L1/L2 best-agent 73/73 · L2 scenarios 20/20 · **L2 mock fixtures 4/4 (new)** · **false-done incidents: 0** · EVAL RESULT: GREEN

Logs: `tests/agent-false-done/results/cycle6.log`, `cycle7.log`.

## Remaining honest limitations

- Evals CI green can only be proven on the next push (local-only pass); the failure mode and fix are proven locally and the workflow mirrors the green Windows release build.
- Eval Layer 3 (real-model tasks) still requires a real NVIDIA key and remains SKIPPED — never faked, and no key was requested.
- Bash tool timeout kills the shell process; a detached grandchild process can briefly outlive it (the run itself no longer waits on it once stdio closes — observed ~5 s in the timeout test where the orphaned `sleep` held the pipe).
- The seeded-state UI screenshots prove layout/overflow at 420 px; they are not a substitute for Boss's own live-run check on Windows.
