# MONOAGENT — Autonomous AI Software Engineer Desktop Studio

![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20x64-blue)
![Engine](https://img.shields.io/badge/AI%20Engine-NVIDIA%20only-76b900)
![Architecture](https://img.shields.io/badge/Core-Electron%20%2B%20React%2019%20%2B%20TypeScript-purple)
![License](https://img.shields.io/badge/License-MIT-green)

**MONOAGENT** is a production-grade autonomous software engineering desktop workbench. It unites **one lead orchestrator**, **10 internal specialist agents**, and a single AI core — **NVIDIA** — inside a dark-mode developer IDE shell.

---

## Key Features

1. **NVIDIA-Only Autonomous Coding Engine**
   - Direct integration with the NVIDIA API (`https://integrate.api.nvidia.com/v1`, OpenAI-compatible): streaming chat completions + native workspace tool execution (write/edit files, bash, search, tests).
   - **Live model discovery**: the full accessible model list is fetched from `GET /v1/models`, utility/embedding/guard models are filtered out, and the list is cached on disk for offline use. Deprecated models are auto-migrated.
   - **Multi-key vault**: add as many NVIDIA API keys as you need. Keys are stored only as Electron `safeStorage` ciphertext (never plaintext; if OS encryption is unavailable they stay in memory only). Requests rotate across keys — 429/5xx puts a key on cooldown and fails over, a 401 marks the key invalid and is never retried on that key.
   - **Multi-model specialists**: 2–3 NVIDIA models work together per task. Defaults — Orchestrator/Architect/Reviewer: `nvidia/nemotron-3-ultra-550b-a55b`; Coder/Frontend/Backend/Database: `moonshotai/kimi-k3.1-pro`; Researcher/Tester/Debugger/Documentation fast passes: `z-ai/glm-5.3-flash`. Every role's model is changeable in Settings → NVIDIA Model Command Center.

2. **11 Internal Specialist Agents**
   - **Lead Orchestrator**: Supervises tasks and delegates across specialists.
   - **Architect**: System design, contract definition, and dependency mapping.
   - **Researcher**: Investigates libraries, dependencies, and external docs.
   - **Frontend Specialist**: Builds React, Tailwind, and UI components.
   - **Backend Specialist**: Implements REST/GraphQL APIs, services, and middleware.
   - **Database Specialist**: Schema modeling, SQL migrations, and query tuning.
   - **Coding Specialist**: Feature implementation and multi-file editing.
   - **Debugger Specialist**: Error diagnosis, stack trace resolution, and auto-repair.
   - **Testing Specialist**: Unit, integration, and E2E suites.
   - **Reviewer Specialist**: Code quality, security, and architecture audits.
   - **Documentation Specialist**: READMEs, technical specs, and inline docs.

3. **Integrated Monaco Code Editor**
   - Multi-tab file management with dirty indicators (`●`) and syntax highlighting.
   - Shortcut support (`Ctrl+S` auto-save) and language detection across 15+ formats.
   - Visual Git diff inspection.

4. **Multi-Tab Terminal & Dev Server Preview**
   - Native `node-pty` terminal tabs running PowerShell, CMD, or WSL with `xterm.js`.
   - Embedded Chromium Live Preview browser with address bar, responsive device toggles, and live dev server inspection.

5. **Project Memory Vault**
   - Persistent, project-isolated knowledge base storing architecture decisions, coding conventions, dependency notes, and bug fix history.
   - Instant search across memories.

6. **Source Control & Rollback Checkpoints**
   - Branch badge, visual stage/unstage file list, and one-click commit.
   - **Automated Checkpoints**: Creates instant safety git snapshots prior to multi-file autonomous AI code modifications.

7. **Zero-Trust Security & Permission Sandbox**
   - Electron context isolation (`contextIsolation: true`, `nodeIntegration: false`).
   - Workspace path jailing strictly constraining agent edits within the active project.
   - 4-Tier command risk classification (Low, Medium, High, Critical) with modal approval gates for destructive operations.

---

## Quickstart

### Prerequisites
- Windows 10 or Windows 11 (64-bit)
- Node.js v20+ (tested on Node.js v24)
- npm v10+
- Git CLI
- An NVIDIA API key (`nvapi-...`) from [build.nvidia.com](https://build.nvidia.com) — add it in the app under **Settings (`Ctrl+,`) → NVIDIA Model Command Center**. Multiple keys are supported.

### Running the Application

```powershell
# 1. Install dependencies
npm install

# 2. Build TypeScript main and Vite renderer bundles
npm run build

# 3. Launch MONOAGENT desktop GUI
npm start
```

For live development mode with Vite hot-reloading:
```powershell
npm run dev
```

### Building the Windows Installer
```powershell
npm run dist
```
Generates a standalone Windows NSIS x64 installer in the `release/` folder.
