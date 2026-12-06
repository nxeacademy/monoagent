// Best-agent UI verification (Section G): drives the REAL app in Xvfb over
// CDP against a mock NVIDIA endpoint and a real temp project. Covers the
// UI-touching best-agent items:
//   - agent mode switcher (#20) in the composer
//   - /remember capture into MONOAGENT.md (#14)
//   - combined code+conversation rewind via the Undo Changes button (#5)
//   - crash-safe Resume banner: seed, click, run resumes (#13)
//   - preview_screenshot produces a real PNG in the workspace (#4)
//   - Command Center: Recipes render + run (#15), Trajectories list +
//     replay (#9), ACP section (#18), Hub Blocks import (#16)
//   - Settings: agent config export (#17)
// Run with plain Node >= 22:
//   node tests/agent-false-done/ui-smoke3.mjs [results.json]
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
const mockLog = [];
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
      tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: 'function', function: { name, arguments: '' } }],
    }) +
    deltaChunk({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] }) +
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
      let parsed = {};
      let messages = [];
      try {
        parsed = JSON.parse(body);
        messages = parsed.messages || [];
      } catch {}
      if (parsed.stream === false) {
        // Cross-model reviewer (#8): always approve in this UI pass.
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'VERDICT: APPROVE' } }] }));
        return;
      }
      const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
      const userText = lastUserIdx >= 0 ? String(messages[lastUserIdx].content || '') : '';
      const toolsDone = messages.filter((m) => m.role === 'tool').length;
      const toolAfter = messages.slice(lastUserIdx + 1).some((m) => m.role === 'tool');
      mockLog.push({ userText, toolAfter });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      if (userText.includes('PREVIEW-TEST')) {
        if (toolsDone === 0) return res.end(toolCallTurn('preview_start', {}));
        if (toolsDone === 1) return res.end(toolCallTurn('preview_screenshot', {}));
        return res.end(textTurn('Preview checked.'));
      }
      if (userText.includes('WRITE-FILE-TEST')) {
        if (toolAfter) return res.end(textTurn('File written.'));
        return res.end(
          toolCallTurn('write_file', { path: 'src/agent-made.ts', content: 'export const madeByAgent = true;\n' })
        );
      }
      if (userText.includes('Continue the interrupted task')) {
        return res.end(textTurn('Resumed and finished the remaining work.'));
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
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-ui3-'));
const projDir = path.join(tmpRoot, 'proj');
fs.mkdirSync(path.join(projDir, 'src'), { recursive: true });
fs.mkdirSync(path.join(projDir, '.monoagent', 'recipes'), { recursive: true });
fs.writeFileSync(path.join(projDir, 'package.json'), JSON.stringify({ name: 'ui3-fixture', version: '1.0.0' }, null, 2));
fs.writeFileSync(
  path.join(projDir, 'index.html'),
  '<!doctype html>\n<html><body><h1>UI3 Fixture</h1><script>console.log("ui3 preview ok");</script></body></html>\n'
);
fs.writeFileSync(path.join(projDir, 'src', 'app.ts'), 'export const hello = "world";\n');
fs.writeFileSync(
  path.join(projDir, '.monoagent', 'recipes', 'ui3.recipe.yaml'),
  ['name: UI3 Recipe', 'description: Fixture recipe for the UI pass', 'params:', '  thing: widgets', 'steps:', '  - Count the {{thing}} carefully', '  - Report the count'].join('\n') + '\n'
);
const xdgDir = path.join(tmpRoot, 'xdg');
fs.mkdirSync(xdgDir, { recursive: true });

// ---------------------------------------------------------------- app launch
const CDP_PORT = 9225;
let appProc = null;
function launchApp() {
  appProc = spawn(
    'xvfb-run',
    ['-a', path.join(REPO, 'node_modules', '.bin', 'electron'), '.', `--remote-debugging-port=${CDP_PORT}`, '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    {
      cwd: REPO,
      detached: true,
      env: { ...process.env, XDG_CONFIG_HOME: xdgDir, NVIDIA_NIM_BASE_URL: `http://127.0.0.1:${MOCK_PORT}/v1` },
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
async function connectCdp() {
  const target = await poll(
    async () => {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await r.json();
      return list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || null;
    },
    60000,
    'CDP page target'
  );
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
  const evaluate = async (expression, { awaitPromise = false } = {}) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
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
const projJson = JSON.stringify({ id: 'ui3proj', name: 'ui3-fixture', path: projDir, lastOpenedAt: Date.now(), createdAt: Date.now() });
let cdp;
try {
  launchApp();
  cdp = await connectCdp();
  const { evaluate, key, exceptions } = cdp;

  await poll(() => evaluate(`!!(window.monoagent && window.__mono)`), 30000, 'bridge + __mono');
  record('boot.bridge-and-test-hook', true);

  await evaluate(`window.monoagent.memory.saveProject(${projJson})`, { awaitPromise: true });
  await evaluate(`window.monoagent.fs.setWorkspaceRoot(${JSON.stringify(projDir)})`, { awaitPromise: true });
  await evaluate(
    `window.__mono.useWorkspaceStore.getState().setActiveProject(${projJson});
     window.__mono.useWorkspaceStore.getState().refreshFileTree();
     window.__mono.useAgentStore.getState().loadSessionsForProject(${JSON.stringify(projDir)});`,
    { awaitPromise: true }
  );
  await evaluate(
    `window.monoagent.settings.save({ nvidiaApiKey: 'mock-key-ui3' }).then(() => true)`,
    { awaitPromise: true }
  );
  record('project.opened', true, projDir);

  const sendAndWait = async (text) => {
    await evaluate(
      `window.__mono.useAgentStore.getState().sendPrompt(${JSON.stringify(projDir)}, ${JSON.stringify(text)})`,
      { awaitPromise: true }
    );
    await poll(() => evaluate(`!window.__mono.useAgentStore.getState().isRunning`), 60000, 'run settles');
  };

  // --- #20 mode switcher
  const modeFound = await poll(
    () =>
      evaluate(
        `(() => { const form = document.querySelector('form'); if (!form) return false; const labels = [...form.querySelectorAll('button')].map(b => b.textContent.trim()); return labels.includes('Orchestrator') && labels.includes('Architect') && labels.includes('Debug'); })()`
      ),
    20000,
    'mode switcher renders'
  ).catch(() => false);
  record('modes.switcher-renders', modeFound);
  if (modeFound) {
    await evaluate(
      `(() => { const b = [...document.querySelectorAll('form button')].find(x => x.textContent.trim() === 'Architect'); b.click(); return true; })()`
    );
    await sleep(300);
    const modeNow = await evaluate(`window.__mono.useAgentStore.getState().agentMode`);
    await evaluate(
      `(() => { const b = [...document.querySelectorAll('form button')].find(x => x.textContent.trim() === 'Orchestrator'); b.click(); return true; })()`
    );
    record('modes.switcher-sets-store-mode', modeNow === 'architect', `agentMode=${modeNow}`);
  }

  // --- #5 write run + combined rewind (do this before other chat turns)
  await sendAndWait('WRITE-FILE-TEST please create the file');
  const madePath = path.join(projDir, 'src', 'agent-made.ts');
  record('rewind.write-run-created-file', fs.existsSync(madePath));
  const undoClicked = await evaluate(
    `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Undo Changes')); if (b) { b.click(); return true; } return false; })()`
  );
  await sleep(1500);
  const msgsAfterRewind = await evaluate(
    `window.__mono.useAgentStore.getState().messages.map(m => m.content).join('\\n')`
  );
  record(
    'rewind.code-and-conversation-rewound',
    undoClicked && !fs.existsSync(madePath) && !String(msgsAfterRewind).includes('WRITE-FILE-TEST'),
    `clicked=${undoClicked} fileGone=${!fs.existsSync(madePath)} turnRemoved=${!String(msgsAfterRewind).includes('WRITE-FILE-TEST')}`
  );

  // --- #14 /remember
  await sendAndWait('/remember Always prefer tabs over spaces in this project');
  const mdPath = path.join(projDir, 'MONOAGENT.md');
  const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : '';
  const rememberMsg = await evaluate(
    `window.__mono.useAgentStore.getState().messages.some(m => m.content.includes('Remembered'))`
  );
  record(
    'remember.captured-to-monoagent-md',
    md.includes('## Learnings') && md.includes('Always prefer tabs over spaces') && rememberMsg,
    md.slice(0, 140).replace(/\n/g, ' ')
  );

  // --- #13 crash-safe resume banner
  await evaluate(
    `localStorage.setItem('monoagent.inflight-run', ${JSON.stringify(
      JSON.stringify({ prompt: 'UI3 interrupted task', projectPath: projDir, sessionId: 'ui3', startedAt: Date.now(), status: 'running' })
    )});
     window.__mono.useAgentStore.getState().checkInterruptedRun();`
  );
  const bannerShown = await poll(
    () => evaluate(`document.body.innerText.includes('previous run was interrupted')`),
    15000,
    'resume banner renders'
  ).catch(() => false);
  record('resume.banner-renders-for-crashed-run', bannerShown);
  if (bannerShown) {
    mockLog.length = 0;
    await evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Resume'); if (b) { b.click(); return true; } return false; })()`
    );
    const resumed = await poll(
      () => evaluate(`window.__mono.useAgentStore.getState().messages.some(m => m.role === 'user' && m.content.includes('Continue the interrupted task'))`),
      30000,
      'resume sends the continue prompt'
    ).catch(() => false);
    await poll(() => evaluate(`!window.__mono.useAgentStore.getState().isRunning`), 60000, 'resumed run settles').catch(() => {});
    const bannerGone = await evaluate(`!document.body.innerText.includes('previous run was interrupted')`);
    record('resume.click-resumes-the-run', resumed && bannerGone, `resumed=${resumed} bannerGone=${bannerGone}`);
  }

  // --- #4 preview screenshot produces a real PNG
  await sendAndWait('PREVIEW-TEST check the preview');
  const shotPath = path.join(projDir, '.monoagent', 'preview-screenshot.png');
  let pngOk = false;
  let pngSize = 0;
  if (fs.existsSync(shotPath)) {
    const buf = fs.readFileSync(shotPath);
    pngSize = buf.length;
    pngOk = buf.length > 1000 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  record('preview.screenshot-png-on-disk', pngOk, `${shotPath} size=${pngSize}`);

  // --- Command Center sections
  await evaluate(`window.__mono.useWorkspaceStore.getState().setActiveSidebarTab('command')`);
  await sleep(1000);
  const clickTab = async (label) =>
    evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim().toLowerCase() === ${JSON.stringify(label)}); if (b) { b.click(); return true; } return false; })()`
    );

  // Recipes/ACP/Trajectories live in the panel's "agents" tab.
  await clickTab('agents');
  await sleep(1000);

  // #15 Recipes
  const recipesVisible = await poll(
    () => evaluate(`document.body.innerText.includes('UI3 Recipe')`),
    20000,
    'recipes section lists the fixture recipe'
  ).catch(() => false);
  record('recipes.panel-lists-fixture', recipesVisible);
  if (recipesVisible) {
    mockLog.length = 0;
    await evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Run recipe'); if (b) { b.click(); return true; } return false; })()`
    );
    const recipeRan = await poll(
      () => mockLog.some((r) => r.userText.includes('Run the recipe "UI3 Recipe"') && r.userText.includes('Count the widgets carefully')),
      30000,
      'rendered recipe prompt reaches the mock'
    ).catch(() => false);
    await poll(() => evaluate(`!window.__mono.useAgentStore.getState().isRunning`), 60000, 'recipe run settles').catch(() => {});
    record('recipes.run-sends-rendered-prompt', recipeRan);
  }

  // #18 ACP section renders
  const acpVisible = await evaluate(`document.body.textContent.includes('External Agent (ACP client)')`);
  record('acp.section-renders', acpVisible);

  // #9 Trajectories: list + replay
  const trajVisible = await poll(
    () => evaluate(`document.body.textContent.includes('Run Trajectories')`),
    15000,
    'trajectories section renders'
  ).catch(() => false);
  let trajListed = false;
  let trajReplay = false;
  if (trajVisible) {
    trajListed = await poll(
      () =>
        evaluate(
          `window.monoagent.trajectories.list().then(l => Array.isArray(l) && l.length >= 1 && l.some(t => t.status === 'completed'))`
        , { awaitPromise: true }),
      20000,
      'trajectory list has the completed runs'
    ).catch(() => false);
    await evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Refresh'); return true; })()`
    );
    await sleep(1200);
    await evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Replay'); if (b) { b.click(); return true; } return false; })()`
    );
    trajReplay = await poll(
      () => evaluate(`document.body.textContent.includes('Replay —')`),
      15000,
      'replay view opens'
    ).catch(() => false);
  }
  record('trajectories.listed-with-status', trajListed);
  record('trajectories.replay-opens', trajReplay);

  // #16 Hub Blocks import (the Plugins card lives in the "mcp" tab)
  const pluginsTab = await clickTab('mcp');
  await sleep(1000);
  const blocksVisible = await poll(
    () => evaluate(`document.body.textContent.includes('Hub Blocks')`),
    15000,
    'blocks section renders'
  ).catch(() => false);
  record('blocks.section-renders', blocksVisible, `pluginsTab=${pluginsTab}`);
  if (blocksVisible) {
    const blockJson = JSON.stringify({
      kind: 'monoagent-block',
      version: 1,
      blockType: 'skill',
      name: 'UI3 Block Skill',
      description: 'imported in ui-smoke3',
      content: 'UI3 block content: always verify twice.',
    });
    await evaluate(
      `(() => {
         const el = [...document.querySelectorAll('textarea')].find(t => t.placeholder && t.placeholder.includes('.monoagent-block.json'));
         if (!el) return false;
         const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
         setter.call(el, ${JSON.stringify(blockJson)});
         el.dispatchEvent(new Event('input', { bubbles: true }));
         return true;
       })()`
    );
    await sleep(400);
    await evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Import block'); if (b) { b.click(); return true; } return false; })()`
    );
    const imported = await poll(
      () => evaluate(`document.body.textContent.includes('Imported as plugin')`),
      15000,
      'block import confirms'
    ).catch(() => false);
    const pluginOnDisk = fs.existsSync(path.join(projDir, '.monoagent', 'plugins', 'ui3-block-skill', 'plugin.json'));
    record('blocks.import-installs-plugin', imported && pluginOnDisk, `confirmed=${imported} onDisk=${pluginOnDisk}`);
  }

  // --- #17 Settings config export (Ctrl+,)
  await key('keyDown', ',', 'Comma', 2, 188);
  await key('keyUp', ',', 'Comma', 2, 188);
  const settingsOpen = await poll(
    () => evaluate(`document.body.innerText.includes('NVIDIA Model Command Center')`),
    20000,
    'settings modal opens'
  ).catch(() => false);
  record('config.settings-opens', settingsOpen);
  if (settingsOpen) {
    await evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Export config'); if (b) { b.click(); return true; } return false; })()`
    );
    const exported = await poll(
      () =>
        evaluate(
          `[...document.querySelectorAll('textarea')].some(t => t.value.includes('monoagent-config'))`
        ),
      15000,
      'export fills the config JSON'
    ).catch(() => false);
    record('config.export-produces-json', exported);
    await key('keyDown', ',', 'Comma', 2, 188);
    await key('keyUp', ',', 'Comma', 2, 188);
  }

  record('ui.no-renderer-exceptions', exceptions.length === 0, exceptions.slice(0, 3).join(' || '));
} catch (err) {
  record('ui-smoke3.completed', false, err?.message || String(err));
} finally {
  killApp();
  mockServer.close();
  const passed = results.filter((r) => r.pass).length;
  console.log(`\nUI-SMOKE3: ${passed}/${results.length} passed`);
  if (OUT) {
    fs.writeFileSync(OUT, JSON.stringify({ passed, total: results.length, results }, null, 2));
  }
  process.exit(passed === results.length ? 0 : 1);
}
