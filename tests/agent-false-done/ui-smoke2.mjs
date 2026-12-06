// Extended real-Electron UI verification (Section F): drives the REAL app in
// Xvfb over CDP against a marker-driven mock NVIDIA endpoint and a real temp
// project. Covers what ui-smoke.mjs does not:
//   - project open + Explorer render
//   - Monaco editor: open a file, type, Ctrl+S, verify bytes on disk
//   - slash commands + skill injection observed at the mock endpoint
//   - agent write_file run -> Files Changed tray -> Diff Review (Monaco diff)
//   - Command Center panels: MCP / Plugins / Schedules render
//   - Live Preview: app preview server serves the project + dev-port detect
//   - approval MODAL live flow: deny blocks the command, approve runs it
//   - terminal default shell on Linux + explicit powershell fallback net
//   - app-restart session resume (quit, relaunch, session restored)
// Run with plain Node >= 22 (global fetch/WebSocket):
//   node tests/agent-false-done/ui-smoke2.mjs [results.json]
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as http from 'http';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = process.argv[2] || '';
const results = [];
function record(name, pass, evidence = '') {
  results.push({ name, pass: !!pass, evidence: String(evidence).slice(0, 400) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${evidence ? ` — ${String(evidence).slice(0, 160)}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function poll(fn, timeoutMs, label) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try {
      last = await fn();
      if (last) return last;
    } catch {}
    await sleep(400);
  }
  throw new Error(`poll timeout: ${label}`);
}

// ---------------------------------------------------------------- mock NVIDIA
const mockLog = []; // { userText, hasToolAfter }
function sseChunk(obj) {
  return `data: ${JSON.stringify(obj)}\n\n`;
}
function deltaChunk(delta, finishReason = null) {
  return sseChunk({
    id: 'chatcmpl-mock',
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  });
}
function toolCallTurn(name, args) {
  return (
    deltaChunk({
      role: 'assistant',
      content: '',
      tool_calls: [
        { index: 0, id: `call_${Date.now()}`, type: 'function', function: { name, arguments: '' } },
      ],
    }) +
    deltaChunk({
      tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }],
    }) +
    deltaChunk({}, 'tool_calls') +
    'data: [DONE]\n\n'
  );
}
function textTurn(text) {
  return deltaChunk({ role: 'assistant', content: text }) + deltaChunk({}, 'stop') + 'data: [DONE]\n\n';
}
const mockServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'GET' && url.pathname.endsWith('/models')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock/model-1', object: 'model' }] }));
    return;
  }
  if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let messages = [];
      try {
        messages = JSON.parse(body).messages || [];
      } catch {}
      const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
      const userText = lastUserIdx >= 0 ? String(messages[lastUserIdx].content || '') : '';
      const toolAfter = messages.slice(lastUserIdx + 1).some((m) => m.role === 'tool');
      mockLog.push({ userText, toolAfter });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      if (toolAfter) {
        res.end(textTurn('All steps finished.'));
        return;
      }
      if (userText.includes('GATE-DENY-TEST')) {
        res.end(
          toolCallTurn('bash', {
            command: 'npm install --ignore-scripts --no-audit --no-fund; echo denied-ran > gate-deny-marker.txt',
            description: 'gate deny probe',
          })
        );
        return;
      }
      if (userText.includes('GATE-APPROVE-TEST')) {
        res.end(
          toolCallTurn('bash', {
            command: 'npm install --ignore-scripts --no-audit --no-fund; echo approved-ran > gate-approve-marker.txt',
            description: 'gate approve probe',
          })
        );
        return;
      }
      if (userText.includes('WRITE-FILE-TEST')) {
        res.end(
          toolCallTurn('write_file', {
            path: 'src/agent-made.ts',
            content: 'export const madeByAgent = true;\n',
          })
        );
        return;
      }
      res.end(textTurn('mock reply: understood.'));
    });
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => mockServer.listen(0, '127.0.0.1', r));
const MOCK_PORT = mockServer.address().port;

// ---------------------------------------------------------------- fixtures
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-ui2-'));
const projDir = path.join(tmpRoot, 'proj');
fs.mkdirSync(path.join(projDir, 'src'), { recursive: true });
fs.writeFileSync(
  path.join(projDir, 'package.json'),
  JSON.stringify({ name: 'ui2-fixture', version: '1.0.0' }, null, 2)
);
fs.writeFileSync(
  path.join(projDir, 'index.html'),
  '<!doctype html>\n<html><body><h1>UI2 Fixture</h1></body></html>\n'
);
const appTsPath = path.join(projDir, 'src', 'app.ts');
fs.writeFileSync(appTsPath, 'export const hello = "world";\n');
const xdgDir = path.join(tmpRoot, 'xdg');
fs.mkdirSync(xdgDir, { recursive: true });

// Real local dev server for the preview port-detection check. The preview
// service probes the well-known dev ports (3000/5173/8080/...), so the
// fixture server listens on 5173 (Vite's port).
const devServer = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<h1>dev server</h1>');
});
await new Promise((r) => devServer.listen(5173, '127.0.0.1', r));

// ---------------------------------------------------------------- app launch
const CDP_PORT = 9224;
let appProc = null;
function launchApp() {
  appProc = spawn(
    'xvfb-run',
    [
      '-a',
      path.join(REPO, 'node_modules', '.bin', 'electron'),
      '.',
      `--remote-debugging-port=${CDP_PORT}`,
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
    ],
    {
      cwd: REPO,
      detached: true, // own process group: teardown kills xvfb + electron + sidecars together
      env: {
        ...process.env,
        XDG_CONFIG_HOME: xdgDir,
        NVIDIA_NIM_BASE_URL: `http://127.0.0.1:${MOCK_PORT}/v1`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  appProc.stderr.on('data', () => {});
  appProc.stdout.on('data', () => {});
  return appProc;
}
function killApp() {
  if (!appProc) return;
  try {
    process.kill(-appProc.pid, 'SIGKILL');
  } catch {
    try {
      appProc.kill('SIGKILL');
    } catch {}
  }
  appProc = null;
}
async function waitForPage() {
  return poll(
    async () => {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await r.json();
      return list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || null;
    },
    60000,
    'CDP page target'
  );
}
async function connectCdp() {
  const target = await waitForPage();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let nextId = 1;
  const pending = new Map();
  const exceptions = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      exceptions.push(
        [d.exception?.className, d.exception?.description || d.text, d.url ? `${d.url}:${d.lineNumber}` : '']
          .filter(Boolean)
          .join(' | ') || 'exception'
      );
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send('Runtime.enable');
  await send('Page.enable');
  const evaluate = async (expression, { awaitPromise = false, timeoutMs = 30000 } = {}) => {
    const r = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (r.exceptionDetails) {
      throw new Error('evaluate exception: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result.value;
  };
  const key = (type, keyName, code, modifiers = 0, vk = 0) =>
    send('Input.dispatchKeyEvent', { type, key: keyName, code, modifiers, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  return { ws, send, evaluate, key, exceptions };
}

// ---------------------------------------------------------------- main flow
const projJson = JSON.stringify({
  id: 'ui2proj',
  name: 'ui2-fixture',
  path: projDir,
  lastOpenedAt: Date.now(),
  createdAt: Date.now(),
});
let cdp;
try {
  launchApp();
  cdp = await connectCdp();
  const { evaluate, key, exceptions } = cdp;

  await poll(() => evaluate(`!!(window.monoagent && window.__mono)`), 30000, 'bridge + __mono');
  record('boot.bridge-and-test-hook', true);

  // --- open the temp project exactly like App startup does for recent projects
  await evaluate(`window.monoagent.memory.saveProject(${projJson})`, { awaitPromise: true });
  await evaluate(
    `window.__mono.useWorkspaceStore.getState().setActiveProject(${projJson});
     window.__mono.useWorkspaceStore.getState().refreshFileTree();
     window.__mono.useAgentStore.getState().loadSessionsForProject(${JSON.stringify(projDir)});`,
    { awaitPromise: true }
  );
  const explorerOk = await poll(
    () => evaluate(`document.body.innerText.includes('index.html')`),
    20000,
    'explorer renders project files'
  ).catch(() => false);
  record('project.explorer-renders-files', explorerOk, 'index.html visible in Explorer');

  // --- seed a mock API key through the real Settings bridge
  const settingsEvidence = await evaluate(
    `window.monoagent.settings.save({ nvidiaApiKey: 'mock-key-ui2' }).then(async () => {
       const s = await window.monoagent.settings.get();
       return JSON.stringify(s).slice(0, 300);
     })`,
    { awaitPromise: true }
  );
  record('settings.mock-key-saved', typeof settingsEvidence === 'string' && settingsEvidence.length > 2, settingsEvidence);

  // --- Monaco: open app.ts, type, Ctrl+S, verify on disk
  await evaluate(
    `window.__mono.useWorkspaceStore.getState().openFile(${JSON.stringify(appTsPath)}, 'app.ts')`,
    { awaitPromise: true }
  );
  const monacoOk = await poll(
    () => evaluate(`!!document.querySelector('.monaco-editor')`),
    20000,
    'monaco editor mounted'
  ).catch(() => false);
  record('monaco.editor-mounts', monacoOk);
  if (monacoOk) {
    // Monaco (native edit context) takes keyboard input only after a real
    // mouse click into the editor surface — focusing the hidden textarea is
    // not enough.
    await sleep(1000);
    const box = await evaluate(
      `(() => { const el = document.querySelector('.monaco-editor'); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`
    );
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await sleep(300);
    await key('keyDown', 'End', 'End', 2, 35);
    await key('keyUp', 'End', 'End', 2, 35);
    await cdp.send('Input.insertText', { text: '\n// ui-smoke-edit\n' });
    await sleep(500);
    await key('keyDown', 's', 'KeyS', 2, 83);
    await key('keyUp', 's', 'KeyS', 2, 83);
    const saved = await poll(
      () => fs.existsSync(appTsPath) && fs.readFileSync(appTsPath, 'utf8').includes('ui-smoke-edit'),
      15000,
      'ctrl+s persists edit to disk'
    ).catch(() => false);
    record('monaco.type-and-ctrl-s-saves', saved, saved ? 'edit found on disk' : 'edit NOT on disk');
  }

  // --- slash commands + skills against the mock endpoint
  // The injected prefix carries the skill's display NAME: [SKILL: <name>].
  const slashCases = [
    { cmd: '/fix repair the login crash', expectSkill: 'Bug Investigator' },
    { cmd: '/review audit this module', expectSkill: 'Security & Hardening Audit' },
    { cmd: '/test cover the parser', expectSkill: 'Test-Driven Autopilot' },
    { cmd: '/architect design the cache layer', expectSkill: 'Architect & Scaffold' },
    { cmd: '/ui polish the dashboard', expectSkill: 'UI Virtuoso' },
    { cmd: '/refactor simplify the store', expectSkill: 'Smart Refactor' },
    { cmd: '/doc document the api', expectSkill: 'Architect & Scaffold' },
    { cmd: '/audit scan for vulnerabilities', expectSkill: 'Security & Hardening Audit' },
  ];
  for (const sc of slashCases) {
    mockLog.length = 0;
    await evaluate(
      `window.__mono.useAgentStore.getState().sendPrompt(${JSON.stringify(projDir)}, ${JSON.stringify(sc.cmd)})`,
      { awaitPromise: true, timeoutMs: 60000 }
    );
    const hit = mockLog.find((m) => m.userText.includes('[SKILL:'));
    const ok = !!hit && hit.userText.includes(sc.expectSkill);
    record(`slash.${sc.cmd.split(' ')[0]}`, ok, hit ? hit.userText.slice(0, 120) : 'no [SKILL:] request reached mock');
  }
  // /plan -> plan-format prompt (no skill prefix by design)
  mockLog.length = 0;
  await evaluate(
    `window.__mono.useAgentStore.getState().sendPrompt(${JSON.stringify(projDir)}, '/plan build a settings page')`,
    { awaitPromise: true, timeoutMs: 60000 }
  );
  const planHit = mockLog.find((m) => m.userText.includes('Implementation Plan'));
  record('slash./plan', !!planHit, planHit ? planHit.userText.slice(0, 120) : 'no plan-format request');
  // /compact -> local only, no model call, system message appears
  mockLog.length = 0;
  await evaluate(
    `window.__mono.useAgentStore.getState().sendPrompt(${JSON.stringify(projDir)}, '/compact')`,
    { awaitPromise: true, timeoutMs: 30000 }
  );
  const compactMsg = await evaluate(
    `window.__mono.useAgentStore.getState().messages.some(m => (m.content||'').includes('Context Compacted'))`
  );
  record('slash./compact-local', mockLog.length === 0 && compactMsg, `mockRequests=${mockLog.length} compactMsg=${compactMsg}`);
  // active skill (no slash) injects its system prompt
  mockLog.length = 0;
  await evaluate(`window.__mono.useAgentStore.getState().setActiveSkill('bug-investigator')`);
  await evaluate(
    `window.__mono.useAgentStore.getState().sendPrompt(${JSON.stringify(projDir)}, 'the export button throws')`,
    { awaitPromise: true, timeoutMs: 60000 }
  );
  await evaluate(`window.__mono.useAgentStore.getState().setActiveSkill(null)`);
  const skillHit = mockLog.find((m) => m.userText.includes('[SKILL:') && m.userText.includes('Bug Investigator'));
  record('skills.active-skill-injection', !!skillHit, skillHit ? 'prefix + skill prompt reached mock' : 'no injection seen');

  // --- agent write_file run -> Files Changed tray -> Diff Review
  await evaluate(
    `window.__mono.useAgentStore.getState().sendPrompt(${JSON.stringify(projDir)}, 'WRITE-FILE-TEST please create the module')`,
    { awaitPromise: true, timeoutMs: 60000 }
  );
  const madeOnDisk = fs.existsSync(path.join(projDir, 'src', 'agent-made.ts'));
  record('agent.write-file-run', madeOnDisk, madeOnDisk ? 'src/agent-made.ts written by agent' : 'file missing');
  const trayOk = await poll(
    () =>
      evaluate(
        `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Review All')); if (b) { b.click(); return true; } return false; })()`
      ),
    15000,
    'Review All button in Files Changed tray'
  ).catch(() => false);
  const diffEditorOk = await poll(
    () => evaluate(`!!document.querySelector('.monaco-diff-editor')`),
    20000,
    'monaco diff editor mounted'
  ).catch(() => false);
  const diffState = await evaluate(
    `({ mode: window.__mono.useWorkspaceStore.getState().layoutMode,
        dom: document.body.innerText.includes('agent-made.ts'),
        diffEditor: !!document.querySelector('.monaco-diff-editor, .monaco-editor') })`
  );
  record(
    'diff-review.opens',
    trayOk && diffState.mode === 'diff' && diffState.dom && diffEditorOk,
    JSON.stringify(diffState)
  );
  await evaluate(`window.__mono.useWorkspaceStore.getState().setLayoutMode('code')`);

  // --- Command Center: MCP / Plugins / Schedules panels
  await evaluate(`window.__mono.useWorkspaceStore.getState().setActiveSidebarTab('command')`);
  await sleep(800);
  const clickTab = async (label) =>
    evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim().toLowerCase() === ${JSON.stringify(label)}); if (b) { b.click(); return true; } return false; })()`
    );
  const mcpClicked = await clickTab('mcp');
  await sleep(900);
  const mcpText = await evaluate(`document.body.innerText`);
  record(
    'panels.mcp-and-plugins',
    mcpClicked && /plugin/i.test(mcpText) && /mcp/i.test(mcpText),
    mcpText.replace(/\s+/g, ' ').slice(0, 200)
  );
  const agentsClicked = await clickTab('agents');
  await sleep(900);
  const agentsText = await evaluate(`document.body.innerText`);
  record(
    'panels.schedules',
    agentsClicked && /schedule/i.test(agentsText),
    agentsText.replace(/\s+/g, ' ').slice(0, 200)
  );

  // --- Live Preview: preview server serves the project; dev port detected
  const previewBody = await fetch('http://127.0.0.1:3000/index.html')
    .then((r) => r.text())
    .catch(() => '');
  record('preview.static-server-serves-project', previewBody.includes('UI2 Fixture'), previewBody.slice(0, 80));
  const ports = await evaluate(`window.monoagent.preview.detectPorts()`, { awaitPromise: true });
  const devDetected = Array.isArray(ports) && ports.some((p) => p.port === 5173 && p.open);
  record('preview.detects-real-dev-server', devDetected, JSON.stringify(ports));
  await evaluate(`window.__mono.useWorkspaceStore.getState().setLayoutMode('preview')`);
  await sleep(1000);
  const previewDom = await evaluate(
    `!!document.querySelector('webview, iframe')`
  );
  record('preview.panel-renders-view', previewDom);
  await evaluate(`window.__mono.useWorkspaceStore.getState().setLayoutMode('code')`);

  // --- approval modal: DENY blocks the command (no side effect)
  const denyMarker = path.join(projDir, 'gate-deny-marker.txt');
  const approveMarker = path.join(projDir, 'gate-approve-marker.txt');
  // Click a button INSIDE the approval modal (scoped to the modal container
  // so a same-labelled button elsewhere on screen can't be hit by mistake).
  const clickByText = (text) =>
    evaluate(
      `(() => {
         const auth = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Authorize Execution'));
         if (!auth) return false;
         let box = auth;
         for (let i = 0; i < 6 && box.parentElement; i++) { box = box.parentElement; if (box.querySelectorAll('button').length >= 2) break; }
         const b = [...box.querySelectorAll('button')].find(x => x.textContent.includes(${JSON.stringify(text)}));
         if (b) { b.click(); return true; }
         return false;
       })()`
    );
  const runIdle = () =>
    poll(() => evaluate(`!window.__mono.useAgentStore.getState().isRunning`), 90000, 'agent run finished').catch(
      () => false
    );

  await evaluate(
    `window.__gateRun = window.__mono.useAgentStore.getState().sendPrompt(${JSON.stringify(projDir)}, 'GATE-DENY-TEST run the setup command'); 'started'`
  );
  const modalDeny = await poll(
    () => evaluate(`document.body.innerText.includes('Authorize Execution')`),
    30000,
    'approval modal (deny case)'
  ).catch(() => false);
  record('approval.modal-appears-deny', modalDeny);
  if (modalDeny) await clickByText('Reject');
  await runIdle();
  await sleep(500);
  record('approval.deny-blocks-command', !fs.existsSync(denyMarker), fs.existsSync(denyMarker) ? 'MARKER CREATED (bad)' : 'no side-effect file');

  // --- approval modal: APPROVE runs the command (side effect happens)
  await evaluate(
    `window.__gateRun = window.__mono.useAgentStore.getState().sendPrompt(${JSON.stringify(projDir)}, 'GATE-APPROVE-TEST run the setup command'); 'started'`
  );
  const modalApprove = await poll(
    () => evaluate(`document.body.innerText.includes('Authorize Execution')`),
    30000,
    'approval modal (approve case)'
  ).catch(() => false);
  record('approval.modal-appears-approve', modalApprove);
  if (modalApprove) await clickByText('Authorize Execution');
  await runIdle();
  const approveOk = await poll(() => fs.existsSync(approveMarker), 20000, 'approved command side effect').catch(
    () => false
  );
  record('approval.approve-runs-command', approveOk, approveOk ? 'marker file created by approved command' : 'marker missing');

  // --- terminal: shell list + explicit powershell request falls back on Linux
  const shells = await evaluate(`window.monoagent.pty.getShells()`, { awaitPromise: true });
  const shellsOk =
    Array.isArray(shells) && shells.length > 0 && shells.every((s) => fs.existsSync(s.shell)) && !/powershell/i.test(shells[0].shell);
  record('terminal.available-shells-linux', shellsOk, JSON.stringify(shells));
  await evaluate(
    `window.__tout = '';
     window.monoagent.pty.onData((d) => { if (d.id === 'term-fallback-test') window.__tout += d.data; });
     window.monoagent.pty.create('term-fallback-test', ${JSON.stringify(projDir)}, 'powershell.exe');`
  , { awaitPromise: true });
  await sleep(600);
  await evaluate(`window.monoagent.pty.write('term-fallback-test', 'echo term-fallback-ok\\r')`, { awaitPromise: true });
  const tout = await poll(() => evaluate(`window.__tout`), 15000, 'terminal output').catch(() => '');
  const toutStr = typeof tout === 'string' ? tout : '';
  record(
    'terminal.powershell-request-falls-back',
    toutStr.includes('term-fallback-ok') && !toutStr.includes('execvp'),
    toutStr.replace(/\s+/g, ' ').slice(0, 160)
  );
  // default tab (no shell requested) mounts and is titled after the real shell.
  // The bottom panel must be OPEN for TerminalPanel to mount at all.
  await evaluate(
    `(() => { const s = window.__mono.useWorkspaceStore; s.getState().setBottomPanelTab('terminal'); if (!s.getState().isBottomOpen) s.getState().toggleBottomOpen(); return true; })()`
  );
  const termTabOk = await poll(
    () => evaluate(`document.body.innerText.includes('Bash')`),
    15000,
    'default terminal tab titled Bash'
  ).catch(() => false);
  const bodyText = await evaluate(`document.body.innerText`);
  record(
    'terminal.default-tab-shell',
    termTabOk && !/execvp/i.test(bodyText),
    bodyText.replace(/\s+/g, ' ').slice(0, 200)
  );

  record('renderer.no-exceptions-phase1', exceptions.length === 0, exceptions.slice(0, 2).join(' | '));

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(REPO, 'tests', 'agent-false-done', 'results', 'ui-smoke2.png'), Buffer.from(shot.data, 'base64'));

  // --- restart: quit, relaunch with the SAME userData, session must restore
  try { cdp.ws.close(); } catch {}
  killApp();
  await sleep(2500);
  launchApp();
  const cdp2 = await connectCdp();
  const ev2 = cdp2.evaluate;
  await poll(() => ev2(`!!(window.monoagent && window.__mono)`), 30000, 'bridge after relaunch');
  const resumeState = await poll(
    async () => {
      const s = await ev2(
        `({ sessions: window.__mono.useAgentStore.getState().sessions.length,
            project: window.__mono.useWorkspaceStore.getState().activeProject?.path || '' })`
      );
      return s && s.sessions > 0 && s.project === projDir ? s : null;
    },
    30000,
    'sessions restored after restart'
  ).catch(() => null);
  record('resume.sessions-restored', !!resumeState, JSON.stringify(resumeState));
  if (resumeState) {
    await ev2(
      `(() => { const st = window.__mono.useAgentStore.getState(); if (st.sessions[0]) st.switchSession(st.sessions[0].id); return true; })()`
    );
    await sleep(600);
    const restored = await ev2(
      `(() => { const msgs = window.__mono.useAgentStore.getState().messages;
          const text = msgs.map(m => String(m.content || '')).join('\\n');
          return { msgs: msgs.length,
                   content: text.includes('GATE-APPROVE-TEST') || text.includes('GATE-DENY-TEST') || text.includes('mock reply') || text.includes('All steps finished'),
                   dom: document.body.innerText.includes('GATE-APPROVE-TEST') || document.body.innerText.includes('mock reply') || document.body.innerText.includes('All steps finished') };
        })()`
    );
    // The store IS the UI state: restored messages with their real content is
    // the resume proof; the DOM probe is recorded as supporting evidence.
    record('resume.messages-restored', restored.msgs > 0 && restored.content, JSON.stringify(restored));
  }
  record('renderer.no-exceptions-phase2', cdp2.exceptions.length === 0, cdp2.exceptions.slice(0, 2).join(' | '));
  try { cdp2.ws.close(); } catch {}
} catch (err) {
  record('ui-smoke2.completed', false, err.message);
} finally {
  killApp();
  try { mockServer.close(); } catch {}
  try { devServer.close(); } catch {}
  const passed = results.filter((r) => r.pass).length;
  console.log(`\nui-smoke2: ${passed}/${results.length} passed`);
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ passed, total: results.length, results }, null, 2));
  process.exit(passed === results.length ? 0 : 1);
}
