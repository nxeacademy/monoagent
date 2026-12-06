# MonoAgent v1.3.1 — Release Report

**Released:** 2026-12-06
**Release:** https://github.com/nxeacademy/monoagent/releases/tag/v1.3.1
**Commit:** d799e8b (release commit, version bump 1.3.0 → 1.3.1; tag `v1.3.1`, annotated, on this commit)
**Actions run:** Windows EXE Release #47639392496 — SUCCESS (6m6s)
https://github.com/nxeacademy/monoagent/actions/runs/47639392496

## Assets (verified live via GitHub API)

| Asset | Size |
|---|---|
| MONOAGENT.Setup.1.3.1.exe (NSIS installer) | 129,243,511 bytes (~123.3 MiB) |
| MONOAGENT.1.3.1.exe (Portable) | 109,219,304 bytes (~104.2 MiB) |

## Publisher verification

The Windows workflow step **"Verify publisher metadata (Mono Software LGT)" PASSED** — the packaged Setup EXE's CompanyName was verified in the pipeline before publishing. The workflow also verified the Rust sidecar is bundled in the packaged app and passed its ping RPC smoke test.

## What shipped

- **Token Usage Meter UI removed (Boss request):** `TokenUsageMeter.tsx` deleted, the "High session tokens (…)" banner with its Compact button removed from ChatComposer, and the status-bar token pill removed. Internal token/context/compaction logic untouched; the `/compact` slash command and Command Center compact action remain as deliberate user actions.
- **Best-working agent pass (`AGENT_BEST_WORKING_PASS.md`):**
  - **Mandatory final self-verification (Gate 2b):** a code-writing run can only complete after the target project's own build/test commands have passed at the final edit epoch; a `[project checks]` failure can no longer be cleared by an unrelated successful bash command; files written after the loop now re-enter the full verification gate. Plan-only/read-only runs are exempt.
  - **Robustness (run-robust 13/13, all mock-tested):** malformed/truncated tool-call JSON recovery, bash timeouts, single-key 429 backoff, 500 key rotation, mid-stream disconnect handling. Two hang-forever bugs fixed: per-attempt fetch timeout + network-error key rotation, and a per-read idle timeout on streams.
  - **Long-task compaction fix:** the context estimator ignored `tool_calls` arguments, so compaction never fired on tool-heavy runs; it now fires mid-run and preserves the todo list verbatim (18-step endurance task verified).
  - **Eval fixtures:** 4 new deterministic mock fixtures (frontend-landing, backend-health-api, fullstack-todo, bugfix-cart-total) — 4/4 passing.
- **Chat run view UI polish (Boss screenshot):** no horizontal clipping at 420 px panel width, two-line turn header (summary + Stop, then turn/ctx/elapsed chips), wrapping inline tool chips, BASH command in a proper mono block under a name+badge row, Thinking header alignment fix. Layout/spacing only — no colour or style changes, no other screens touched.
- **Evals CI fix:** root cause of the v1.3.0-era CI failure proven — the gitignored Rust sidecar binary is absent from a CI checkout and `evals.yml` never built it, so the `rust sidecar available` check failed and 6 sub-checks were silently skipped (46 → 40 checks, CI 39/40). `evals.yml` now builds the sidecar (mirroring the Windows workflow) and uploads result JSONs + the eval scorecard as artifacts on every run.

## Verification

- Local pre-push gate: `npm run build` clean (exit 0).
- Prior pass gate: two consecutive clean cycles (cycles 6 and 7, identical lines) — tsc ×2 = 0 errors, build OK, cargo 5/5, scenarios 20/20, run-extra 46/46, run-best 73/73, run-robust 13/13, UI smokes 11/11 + 34/34 + 20/20, evals GREEN, **false-done incidents: 0**.
- **Evals workflow on this release's push to main: SUCCESS** — run #47639386425 (1m24s), https://github.com/nxeacademy/monoagent/actions/runs/47639386425 — the first real CI proof that the Evals fix works (the previous run on the v1.3.0 report push had failed 39/40 for the sidecar reason above).
- Pre-commit safety scan of the 5 shipped commits: no real secrets (the only `nvapi-` hit in the diff is the mock string `nvapi-mock-test-key-not-real` in tests), no secret-like assignments, no `.env`, no databases, no `node_modules`/`dist`/`release` output, no runtime logs. Nothing was excluded.

## Known limitations (honest)

- Eval Layer 3 (live-model real tasks) still SKIPPED — it needs a real NVIDIA key entered in the app's Settings vault; it has never been faked.
- EXE is unsigned (same as previous releases).
- UI polish proof was a seeded-state screenshot at 420 px under Xvfb — not a substitute for a live Windows run.

## Notes

- This report was committed to `main` after the `v1.3.1` tag was created; the tag was not moved or re-created.
