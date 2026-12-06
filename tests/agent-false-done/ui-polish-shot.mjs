// UI polish proof (best-working pass): boots against the real Electron app
// (CDP port from argv, default 9224), seeds a live run-view state into the
// real zustand stores via window.__mono — a thinking block, a running bash
// tool with a LONG command, tool-name chips in prose, the two-line turn
// header, an 8/8 ALL VERIFIED todo row — then measures horizontal overflow
// inside the chat panel and screenshots the panel for visual inspection.
//   node tests/agent-false-done/ui-polish-shot.mjs [port] [out.png]
import * as fs from 'fs';

const PORT = Number(process.argv[2] || 9224);
const OUT = process.argv[3] || '/home/hatch/workspace/your_files/monoagent-chat-run-view-polished.png';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets = null;
for (let i = 0; i < 30; i++) {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
    targets = await res.json();
    if (targets?.length) break;
  } catch {}
  await sleep(1000);
}
if (!targets?.length) { console.log('FAIL [ui-polish] CDP target list unavailable'); process.exit(1); }
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve) => { pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.result?.exceptionDetails) return { error: res.result.exceptionDetails.text || 'exception' };
  return res.result?.result?.value;
}
function record(name, pass, evidence) { console.log(`${pass ? 'PASS' : 'FAIL'} [ui-polish] ${name} — ${evidence || ''}`); }

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(2500);

let ready = false;
for (let i = 0; i < 20; i++) {
  ready = (await evaluate('Boolean(window.__mono && window.__mono.useAgentStore)')) === true;
  if (ready) break;
  await sleep(1000);
}
record('store bridge available', ready, '__mono exposed');

const now = Date.now();
const longCmd = 'npm run build 2>&1 | tee build-output.log && npm test -- --watchAll=false 2>&1 | tail -40 && echo "BUILD_AND_TESTS_DONE" && ls -la dist/assets | head -50';
const seedState = {
  messages: [
    { id: 'seed_user_1', sessionId: 'seed', role: 'user', content: 'Run the project build / tests and fix any errors.', timestamp: now - 250000 },
    {
      id: 'seed_asst_1', sessionId: 'seed', role: 'assistant', modelId: 'nvidia/nemotron-3.5-super-120b', specialistRole: 'orchestrator', skillId: 'bug-investigator',
      content: 'I used `preview_start` / `preview_console` / `preview_screenshot` for runtime verification instead. All checks passed.\n\nThe app is ready for production deployment.',
      timestamp: now - 240000,
    },
  ],
  isRunning: true,
  currentThought: 'The build command returned no output. Let me check if it actually produced output files and run lint as well. Checking the dist folder and the generated assets now.',
  currentToolCalls: [
    { id: 'seed_tc_1', name: 'bash', status: 'running', input: { command: longCmd, _streamingBytes: 102 }, output: '' },
  ],
  currentTaskSteps: [],
  liveTodos: Array.from({ length: 8 }, (_, i) => ({
    id: 'seed_todo_' + (i + 1), title: 'Step ' + (i + 1) + ' of the run', specialist: 'orchestrator',
    status: 'verified', startedAt: now - 60000, createdAt: now - 60000, updatedAt: now - 1000, detail: '', verifyFailures: 0,
  })),
  runBudget: { turn: 3, maxTurns: 24, estContextTokens: 1200, compacted: false },
};
const seedResult = await evaluate(`window.__mono.useAgentStore.setState(${JSON.stringify(seedState)}); 'seeded'`);
record('run view seeded', seedResult === 'seeded', String(seedResult));
await sleep(2000);

const metrics = await evaluate(`(() => {
  const scroller = document.querySelector('[data-chat-scroller]');
  if (!scroller) return { error: 'no scroller' };
  const panel = scroller.parentElement;
  const pr = panel.getBoundingClientRect();
  const offenders = [];
  for (const el of scroller.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > pr.right + 1 || r.left < pr.left - 1) {
      offenders.push((el.tagName || '?') + '.' + String(el.className || '').slice(0, 60) + ' :: ' + String(el.textContent || '').slice(0, 50));
      if (offenders.length >= 8) break;
    }
  }
  return {
    panelWidth: Math.round(pr.width),
    scrollerScrollWidth: scroller.scrollWidth,
    scrollerClientWidth: scroller.clientWidth,
    offenders,
  };
})()`);
console.log('metrics:', JSON.stringify(metrics));
record('chat panel has no horizontal overflow', Boolean(metrics && !metrics.error && metrics.scrollerScrollWidth <= metrics.scrollerClientWidth + 1), `scrollWidth=${metrics?.scrollerScrollWidth} clientWidth=${metrics?.scrollerClientWidth} panelWidth=${metrics?.panelWidth}`);
record('no element escapes the panel horizontally', Boolean(metrics && Array.isArray(metrics.offenders) && metrics.offenders.length === 0), metrics?.offenders?.join(' | ') || 'none');

const panelRect = await evaluate(`(() => { const s = document.querySelector('[data-chat-scroller]'); const r = s.parentElement.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
const shot = await send('Page.captureScreenshot', {
  format: 'png',
  clip: { x: panelRect.x, y: panelRect.y, width: panelRect.width, height: panelRect.height, scale: 1 },
  captureBeyondViewport: false,
});
if (shot.result?.data) {
  fs.writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'));
  record('panel screenshot captured', true, OUT);
} else {
  record('panel screenshot captured', false, 'no data');
}
ws.close();
process.exit(0);
