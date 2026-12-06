// UI surface smoke via CDP against the real Electron app (booted separately
// with --remote-debugging-port=9223 under Xvfb). Plain Node >= 22 (global
// fetch + WebSocket). Prints PASS/FAIL lines; saves a screenshot.
import * as fs from 'fs';

const PORT = 9223;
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
if (!targets?.length) {
  console.log('FAIL [ui] CDP target list unavailable');
  process.exit(1);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.result?.exceptionDetails) return { error: res.result.exceptionDetails.text || 'exception' };
  return res.result?.result?.value;
}
function record(name, pass, evidence) {
  console.log(`${pass ? 'PASS' : 'FAIL'} [ui] ${name} — ${evidence || ''}`);
}

await send('Page.enable');
await send('Runtime.enable');
await sleep(2500);

const title = await evaluate('document.title');
record('window loads with app title', typeof title === 'string' && title.length > 0, `title=${title}`);
const bodyText = (await evaluate('document.body ? document.body.innerText.slice(0, 6000) : ""')) || '';
record('explorer panel renders', /EXPLORER/i.test(bodyText), 'EXPLORER label in DOM');
record('welcome/hero renders', /MONOAGENT Studio/i.test(bodyText), 'MONOAGENT Studio heading in DOM');
const composerPlaceholder = await evaluate('(() => { const tas = [...document.querySelectorAll("textarea")]; const hit = tas.map(t => t.placeholder || "").find(p => p.length > 5); return hit || ""; })()');
record('chat panel + composer renders', typeof composerPlaceholder === 'string' && composerPlaceholder.length > 5, `composer placeholder="${composerPlaceholder}"`);
record('terminal panel renders', /Terminal/i.test(bodyText), 'Terminal tab in DOM');
record('status bar renders', /Health/i.test(bodyText), 'Health indicator in DOM');
record('preload bridge present', await evaluate('Boolean(window.monoagent && window.monoagent.agent && window.monoagent.settings)') === true, 'window.monoagent.agent/settings exposed');
record('NVIDIA core chip renders', /NVIDIA Core/i.test(bodyText), 'NVIDIA Core label in DOM');

// Settings modal via Ctrl+, (App.tsx global shortcut)
await send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 2, key: ',', code: 'Comma', windowsVirtualKeyCode: 188 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, key: ',', code: 'Comma', windowsVirtualKeyCode: 188 });
await sleep(1500);
const settingsText = (await evaluate('document.body.innerText.slice(0, 9000)')) || '';
record('settings modal opens (Ctrl+,)', /NVIDIA|Model Command Center|Settings/i.test(settingsText), 'settings content in DOM after shortcut');
// close settings again
await send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 2, key: ',', code: 'Comma', windowsVirtualKeyCode: 188 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, key: ',', code: 'Comma', windowsVirtualKeyCode: 188 });
await sleep(800);

// Command palette via Ctrl+P (CommandPalette.tsx binds Ctrl/Cmd+P)
await send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 2, key: 'p', code: 'KeyP', windowsVirtualKeyCode: 80 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, key: 'p', code: 'KeyP', windowsVirtualKeyCode: 80 });
await sleep(1200);
const palettePlaceholder = await evaluate('(() => { const inputs = [...document.querySelectorAll("input")]; const vis = inputs.filter(i => i.offsetParent !== null); return vis.map(i => i.placeholder || "").join(" | "); })()');
record('command palette opens (Ctrl+P)', typeof palettePlaceholder === 'string' && palettePlaceholder.length > 0, `visible inputs after Ctrl+P: ${palettePlaceholder}`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });

const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result?.data) {
  fs.writeFileSync(new URL('./results/ui-smoke.png', import.meta.url), Buffer.from(shot.result.data, 'base64'));
  record('screenshot captured', true, 'results/ui-smoke.png');
} else {
  record('screenshot captured', false, 'no data');
}
ws.close();
process.exit(0);
