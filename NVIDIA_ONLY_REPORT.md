# MonoAgent — NVIDIA-Only Rebuild Report

Date: 2026-12-05 · Scope: Phase 1+2 (remove all non-NVIDIA engines, NVIDIA Core with multi-key vault, multi-model roles, NVIDIA Model Command Center UI)

## Result

MonoAgent is now **NVIDIA-only**. OpenCode and Gemini are completely removed from source and from the built `dist/` output (verified by grep: zero matches). Typecheck, build and real-Electron boot passed in **two consecutive clean cycles** (details below).

## Files deleted

| File | What it was |
|---|---|
| `src/main/services/opencode-engine.ts` | OpenCode CLI engine (spawned `opencode.exe serve`, hardcoded internal password, free-model pool, cooldown router) |
| `src/main/services/gemini-agent-service.ts` | Google Gemini agent engine |
| `main_runtime.log`, `omniroute_runtime.log`, `electron_error.log`, `electron_out.log` | Shipped runtime logs in the project root |
| `scratch_test.js`, `oc_json_test.txt`, `opencode_api.json` | Scratch/test leftovers in the project root |

## Files changed (highlights)

**Core / main process**
- `src/shared/types.ts` — `AgentProvider` is now `'nvidia'` only; `ModelConfig.provider` is `'nvidia'` only (Ollama/OpenRouter/Groq/Google/Custom types removed); OpenCode IPC channels replaced by `agent:*` channels; Gemini IPC channels, `OpenCodeStatus` and `OpenCodeProviderAuth` removed; new `NvidiaKeyInfo`, `RoleModelMap`, `DEFAULT_ROLE_MODELS`, `DEFAULT_NVIDIA_MODEL`; `AppSettings` reshaped (no provider/opencode/gemini fields; adds `roleModels`, `nvidiaKeys`, `encryptionAvailable`); `GoogleAccountProfile.hasAiScope` removed.
- `src/main/services/settings-store.ts` — rewritten as the NVIDIA multi-key vault (see below). Default model fixed to `nvidia/nemotron-3-ultra-550b-a55b` everywhere (previously settings defaulted to `moonshotai/kimi-k3.1-pro` while the service defaulted to Nemotron Ultra). Deprecated-model sanitization retained.
- `src/main/services/nvidia-agent-service.ts` — kept and strengthened: streaming SSE, tool-call JSON repair, inline `<tool_call>` recovery, parallel tool batch (`executeToolBatchParallel`), completion gate, auto-verify. Added: multi-key rotation (`fetchChatCompletion`), stored-key test by id, disk-cached live model list, utility-model filtering in the live list, role→model resolution from run options, default-model flag fixed to Nemotron 3 Ultra.
- `src/main/services/google-auth-service.ts` — kept **only** for Google Drive sync: generative-language (AI) scope, `hasAiScope`, and `getValidAiAccessToken()` removed. Drive scope untouched.
- `src/main/main.ts` — all OpenCode/Gemini IPC handlers, daemon warm-up, AI-provider auth handlers removed; prompt dispatch is NVIDIA-only and passes `specialistRole`; Settings test handler supports `{ candidateKey }` or `{ keyId }`.
- `src/main/entry.ts` — OpenCode permission env removed.
- `src/preload/index.ts` — `window.monoagent.opencode` replaced by `window.monoagent.agent` (NVIDIA); settings API exposes add/remove key + role models; Gemini/AI-provider auth APIs removed.
- `src/main/services/agent-runtime.ts` — `AgentRunOptions.specialistRole` added.

**Renderer**
- `src/renderer/src/store/agentStore.ts` — all provider/gemini/opencode state removed; adds `roleModels`, `nvidiaKeys`, `encryptionAvailable`, `setRoleModel()`; `sendPrompt` resolves the model from the active specialist's role and calls `agent.runPrompt(..., specialistRole)`.
- `src/renderer/src/components/modals/FloatingSettingsModal.tsx` — rewritten: tabs are now **NVIDIA Command Center** / Founder / Security / Appearance / Shortcuts (Gemini + OpenCode tabs deleted).
- `src/renderer/src/components/sidebar/SettingsPanel.tsx` — rewritten as a compact NVIDIA panel (engine card, key-vault status, link to Command Center).
- `ChatHeader.tsx` — provider switcher dock removed; NVIDIA Core badge + per-role model selector for the active specialist.
- `ModelSelectorPopover.tsx` — NVIDIA-only categories (All / Fast / Coding / NVIDIA); free/Gemini categories removed.
- `App.tsx`, `ActivityBar.tsx` — OpenCode daemon status replaced by NVIDIA key-configured indicator; stream listener moved to `agent.onStreamEvent`.
- `ChatComposer.tsx`, `ChatEmptyState.tsx`, `ChatPanel.tsx`, `MessageBubble.tsx`, `SessionSwitcherPopover.tsx`, `TokenUsageMeter.tsx`, `StatusBar.tsx`, `CommandPalette.tsx`, `InlineAIPrompt.tsx`, `AboutModal.tsx`, `AccountCenterModal.tsx`, `authStore.ts`, `workspaceStore.ts` — provider ternaries, Gemini/OpenCode cards, AI-scope UI and AI-provider auth removed; Account Center is now "Accounts & Drive Sync" with a single NVIDIA engine card.
- `README.md` — rewritten NVIDIA-only (no OpenCode prerequisite; NVIDIA key setup documented).
- `package.json` — `opencode` keyword replaced with `nvidia`. `start.bat` — hardcoded developer-machine PATH removed.

## Multi-key vault & rotation design

- **Storage**: keys live in `monoagent-settings.json` only as Electron `safeStorage` ciphertext (base64). The legacy plaintext fallback is **removed**: if `safeStorage` is unavailable, keys are kept in process memory only, never written to disk, and `encryptionAvailable: false` is surfaced in the UI with a warning banner. Legacy single-key settings migrate into the vault on load; a legacy *plaintext* key is deliberately dropped.
- **Renderer exposure**: only masked keys (`nvapi-…••••••last4`), health and cooldown metadata — raw keys never leave the main process. Stored keys are tested by id (`testConnectionForKeyId`).
- **Rotation** (`fetchChatCompletion`, per request): keys are tried in health order (healthy → unhealthy → cooling-down). On **401/403** the key is marked invalid with a 30-minute cooldown and is **never retried within that request** — the next key is tried. On **429/5xx** the key gets a 60-second cooldown and the request fails over to the next key while keys remain; with a single key the existing backoff retry in `runPrompt` still applies. On success the key is marked healthy. The 410/404 dead-model auto-switch to a live model is retained.

## Live model picker

`GET https://integrate.api.nvidia.com/v1/models` → utility models filtered out with the regex `embed|rerank|nvclip|guard|safety|detector|pii|translate|topic-control` → ranked with flagship/coding models first → cached in memory **and** on disk (`nvidia-models-cache.json` in userData) for offline use → falls back to the built-in coding-model list. Deprecated stored models are auto-migrated by the settings sanitizer, and `runPrompt` re-validates the requested model against the live list before sending.

## Role → model map (defaults, all changeable in the Command Center)

| Role | Model |
|---|---|
| Orchestrator | `nvidia/nemotron-3-ultra-550b-a55b` |
| Architect | `nvidia/nemotron-3-ultra-550b-a55b` |
| Reviewer | `nvidia/nemotron-3-ultra-550b-a55b` |
| Coder | `moonshotai/kimi-k3.1-pro` |
| Frontend | `moonshotai/kimi-k3.1-pro` |
| Backend | `moonshotai/kimi-k3.1-pro` |
| Database | `moonshotai/kimi-k3.1-pro` |
| Researcher | `z-ai/glm-5.3-flash` |
| Tester | `z-ai/glm-5.3-flash` |
| Debugger | `z-ai/glm-5.3-flash` |
| Documentation | `z-ai/glm-5.3-flash` |

## NVIDIA Model Command Center (Settings, `Ctrl+,`)

- Multi-key manager: list of masked keys with health/cooldown status, per-key **Test** button, remove button; add-key field with **Add Key** and **Test & Add**.
- Encryption status + memory-only warning when safeStorage is unavailable.
- Live model picker with refresh (default model).
- Per-role model assignment rows for all 11 specialists.

## Live NVIDIA verification (done earlier on 2026-12-05 with Boss's key, used transiently — no key is stored in this report or in the project)

- `GET https://integrate.api.nvidia.com/v1/models` → **HTTP 200, 31 models**.
- All three default role models present exactly: `nvidia/nemotron-3-ultra-550b-a55b`, `moonshotai/kimi-k3.1-pro`, `z-ai/glm-5.3-flash`.
- Minimal chat-completions test on `nvidia/nemotron-3-ultra-550b-a55b` → **HTTP 200**.
- Other usable live models confirmed: `mistralai/mistral-large-4-1t-a52b`, `poolside/laguna-xs-2.1`, `minimaxai/minimax-m3.1-flash`, `nvidia/nemotron-3.5-lightning-30b-a3b`, `nvidia/nemotron-3.5-bolt-e4b`, `stepfun-ai/step-5-preview`, `bigcode/starcoder2-15b`.

## Quality gate — two consecutive clean cycles

Environment: Node v24.22.1, npm 10.9.4, Electron 40 under Xvfb on Linux.

**Cycle 1**
- `npm install` — 361 packages, OK.
- `npx tsc -p tsconfig.main.json --noEmit` — 0 errors. `npx tsc -p tsconfig.json --noEmit` (renderer) — 0 errors.
- `npm run build` — main + renderer built OK (only the standard >500 kB chunk-size advisory).
- Electron boot (Xvfb, `/tmp/boot1`): "Window content finished loading", renderer loaded from `dist/renderer/index.html`, no uncaught exceptions, no removed-engine errors (only the standard Electron CSP warning and headless dbus noise).

**Cycle 2** (from a deleted `dist/`)
- Typecheck (both configs) — 0 errors. `npm run build` — OK.
- Electron boot (Xvfb, `/tmp/boot2`): window finished loading; grep of both boot logs for `opencode|gemini` → **0 matches**; grep of the whole `dist/` tree for `opencode|gemini` → **0 matches**.

## Honest limitations

- Live API calls from the rebuilt app were not re-run in this pass (no key available to the build agent); the live endpoint/model verification above was done separately on 2026-12-05 with Boss's key. First real use: add the key in the Command Center and press **Test** on it.
- Multi-model work is role-based: the active specialist's assigned model runs the turn, and independent tool batches execute in parallel. Specialists do not yet run as simultaneous separate chat sessions — that is a Phase 3 design item, not claimed here.
- Boot verification was headless Electron under Xvfb on Linux; the Windows NSIS installer (`npm run dist`) was not built in this environment.
- Google Drive sync auth is retained (Drive scope only). The Drive service itself was not end-to-end tested with a real Google account.
- `MONOAGENT_PROMOTIONAL_FEATURES_AND_MUSE_AI_VIDEO_SCRIPT.txt` (a marketing script in the project root) was left untouched — it is not code or provider wiring.
