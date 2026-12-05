# MonoAgent — Phase C Report (moat) — 2026-12-05

Phase C features: 21, 33–34, 39, 50.

## Implemented & wired
- **21 Self-hosted NIM path**: the NVIDIA core honours `NVIDIA_NIM_BASE_URL` (and headless mode too) — the same client can be pointed at a local/partner NIM endpoint instead of `integrate.api.nvidia.com`. Verified by running the headless smoke test against a local endpoint.
- **33 Scheduled/loop agents**: `schedules-service.ts` — jobs persisted in `.monoagent/schedules.json` (name, task, interval, enabled, last run + last result); main-process ticker every 30 s runs due jobs through the researcher specialist pass and records results. UI in Command Center → Agents tab (add/remove/run-due-now, last result shown).
- **34 Issue→PR mode**: Agents tab GitHub card — load an issue via gh (title/body/URL shown), implement with the agent, then "Create Draft PR" via gh. The fetch + PR-create halves are real gh calls; the middle implementation step is the normal agent run (no fake automation claimed).
- **39 Team-shared config bundles**: export writes `.monoagent/monoagent-bundle.json` (role models, hooks, MCP servers, permission state — **never API keys**); import applies the same four groups back. Buttons in System tab with explicit status.
- **50 Self-healing CI (watch-once)**: `ci:watch-once` — lists recent GitHub Actions runs via gh, finds a failed run, and runs a debugger-specialist diagnosis pass with repo-map context; result shown in the Agents tab. Honest scope: one watch cycle per click (diagnose + propose), not an unattended push-until-green loop.

## Verification
Covered by the Phase A/B close-out cycles (tsc 0 errors ×2 configs, build OK, E2E ALL PASS, Electron/Xvfb boot OK). GitHub-dependent paths (34, 50) require `gh` auth + a real repo at runtime — they surface gh errors verbatim in the UI rather than failing silently; they were not exercised against a live repo during this build (no repo existed yet at build time — the release repo `nxeacademy/monoagent` is created as part of delivery).
