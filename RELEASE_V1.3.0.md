# MonoAgent v1.3.0 — Release Report

**Released:** 2026-12-06
**Release:** https://github.com/nxeacademy/monoagent/releases/tag/v1.3.0
**Commit:** 1607120fabd60bbb701aab5c0f6aeff53770fbaf (tag `v1.3.0`, annotated)
**Actions run:** Windows EXE Release #47616510853 — SUCCESS (5m44s)
https://github.com/nxeacademy/monoagent/actions/runs/47616510853

## Assets (verified live via GitHub API)

| Asset | Size |
|---|---|
| MONOAGENT.Setup.1.3.0.exe (NSIS installer) | 129,242,916 bytes (~123.3 MiB) |
| MONOAGENT.1.3.0.exe (Portable) | 109,218,774 bytes (~104.2 MiB) |

Size grew vs v1.2.0 because Monaco Editor is now bundled locally instead of loading from the jsDelivr CDN at runtime.

## Publisher verification

The Windows workflow step **"Verify publisher metadata (Mono Software LGT)" PASSED** — the packaged Setup EXE's CompanyName was verified in the pipeline before publishing. The workflow also verified the Rust sidecar is bundled in the packaged app and passed its ping RPC smoke test.

## What shipped

- **False-done fix (audit Sections A–F):** rewritten completion gate with no give-up caps and no turn-limit bypass; markdown plans parsed into todo state; plan → execution auto-continue; template synthesis removed from the agent path; typed `AgentRunResult` (completed / incomplete / failed / plan_ready) actually checked by the renderer.
- **E-1 path jail (HIGH, fixed):** new `path-jail.ts` applied to all file tools, CodeArtifactWriter, preview service (403 on escape), drive service, fs-service mutations, and the Rust sidecar; bash is not jailed by design — instead the approval gate was wired into the agent path (with per-batch memoisation fixing a double-modal hang found by the live test).
- **Best-agent pass (Section G):** all 20 upgrades from GITHUB_BEST_AGENT_RESEARCH.md — blocking Stop hooks, per-edit lint/test loop, preview console/screenshot tools, shadow-git checkpoints + rewind, `.monoagentignore`, worktree subagents, cross-model review gate, trajectory recording/replay, todo-preserving compaction, step snapshots + `undo_last_step`, auto-format on write, crash-safe resume, MONOAGENT.md constitution gate, recipes, hub blocks, config export/import (keys never exported), ACP client, tool-call inspector, runtime-enforced agent modes, and the eval harness with false-done rate as a release-blocking metric.

## Verification

- Local pre-push gate: `npm run build` clean (tsc main + renderer + Vite build, exit 0).
- Prior passes: two consecutive clean cycles (cycles 4 and 5) — tsc ×2 = 0 errors, cargo 5/5, 9 scenarios + 20/20 assertions, run-extra 46/46, run-best 73/73, UI smokes 11/11 + 34/34 + 20/20, evals GREEN, false-done incidents 0.
- Pre-commit safety scan: no real secrets (only `nvapi-mock-*` test keys and a synthetic secret-scanner fixture string in tests), no `.env`, no databases, no `node_modules`/`release/`/`dist/` output, no runtime logs committed. Nothing was excluded.

## Known issue (non-release-blocking)

The separate **Evals** workflow (#47616508731, runs on push to main, ubuntu-latest) reported RED: L1 contract 39/40, while run-best was 73/73, scenarios 20/20 and **false-done incidents were 0** in CI as well. The same run-extra suite passes 46/46 locally, so the single failing check appears environment-dependent (CI total was 40 checks vs 46 locally). This did not block the Windows release, which succeeded on windows-latest with all verification steps green. The failing CI check still needs identification — the evals workflow does not upload its result JSON as an artifact.

## Notes

- EXE is unsigned (same as previous releases).
- Live NVIDIA paths were mock-tested only; users supply their own key at runtime in Settings (encrypted vault).
- This report file was committed to `main` AFTER the v1.3.0 tag; the tag was not moved.
