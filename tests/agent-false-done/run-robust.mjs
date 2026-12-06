// Robustness suite (best-working pass): real compiled NvidiaAgentService
// against a custom mock NVIDIA endpoint that can emit the failure modes a
// real NIM backend produces — malformed/truncated tool-call JSON, HTTP
// 429/5xx across a key pool, mid-stream socket drops, mid-stream stalls,
// and hung connections. Every mode must recover or end honestly
// (failed/incomplete) — never hang forever, never false-complete.
//   ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/agent-false-done/run-robust.mjs [out.json]
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

const results = [];
function record(name, pass, evidence) {
  results.push({ name, pass: Boolean(pass), evidence: String(evidence || '').slice(0, 400) });
  console.log(`${pass ? 'PASS' : 'FAIL'} [robust] ${name} — ${evidence || ''}`);
}

// ---------------- custom mock ----------------
const state = { script: [], chatRequests: 0, perKey: {} };
function chunk(delta, fr = null) {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: fr }] })}\n\n`;
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'GET' && url.pathname.endsWith('/models')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock/model-1' }] }));
    return;
  }
  if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      state.chatRequests++;
      const key = (req.headers.authorization || '').replace('Bearer ', '');
      state.perKey[key] = (state.perKey[key] || 0) + 1;
      const step = state.script[Math.min(state.chatRequests - 1, state.script.length - 1)] || { content: 'ok' };
      if (step.failKey && key === step.failKey) {
        res.writeHead(step.status || 500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: `mock ${step.status || 500} for ${key}` } }));
        return;
      }
      if (step.status) {
        res.writeHead(step.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: `mock HTTP ${step.status}` } }));
        return;
      }
      if (step.hang) return; // accept and never respond (fetch timeout must fire)
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (step.stall) {
        res.write(chunk({ role: 'assistant', content: step.content || 'partial…' }));
        return; // never end the stream (idle timeout must fire)
      }
      if (step.abort) {
        res.write(chunk({ role: 'assistant', content: step.content || 'partial…' }));
        setTimeout(() => { try { res.socket.destroy(); } catch {} }, 25);
        return;
      }
      if (step.content) res.write(chunk({ role: 'assistant', content: step.content }));
      if (Array.isArray(step.tool_calls)) {
        step.tool_calls.forEach((tc, i) => {
          const argsText = tc.arguments_raw !== undefined ? tc.arguments_raw : JSON.stringify(tc.args || {});
          res.write(chunk({ tool_calls: [{ index: i, id: `rob_${state.chatRequests}_${i}`, type: 'function', function: { name: tc.name, arguments: argsText } }] }));
        });
      }
      res.write(chunk({}, step.tool_calls ? 'tool_calls' : 'stop'));
      res.write('data: [DONE]\n\n');
      res.end();
    });
    return;
  }
  res.writeHead(404); res.end('{}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.NVIDIA_NIM_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
process.env.APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'monoagent-robust-appdata-'));

const { SettingsStore } = await import('../../dist/main/services/settings-store.js');
const { NvidiaAgentService } = await import('../../dist/main/services/nvidia-agent-service.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'monoagent-robust-'));
function makeService(keys) {
  const dir = tmp();
  const store = new SettingsStore(path.join(dir, 'settings.json'));
  for (const k of keys) store.addNvidiaApiKey(k);
  return new NvidiaAgentService(store);
}
async function runCase(script, keys, prompt, timeoutMs = 60_000) {
  state.script = script;
  state.chatRequests = 0;
  state.perKey = {};
  const ws = tmp();
  const svc = makeService(keys);
  const started = Date.now();
  const res = await Promise.race([
    svc.runPrompt(ws, prompt, 'mock/model-1', undefined, 0, {}),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`runCase timed out after ${timeoutMs}ms — RUN HUNG`)), timeoutMs)),
  ]);
  return { res, ws, elapsedMs: Date.now() - started };
}

// R1: malformed tool-call JSON -> error fed back, model retries, run completes
{
  const { res, ws } = await runCase(
    [
      { tool_calls: [{ name: 'write_file', arguments_raw: '{"path":"a.txt","content":"hi",,}' }] },
      { tool_calls: [{ name: 'write_file', args: { path: 'a.txt', content: 'recovered' } }] },
      { content: 'Done — file written.' },
    ],
    ['key-one'],
    'create a.txt'
  );
  const onDisk = fs.existsSync(path.join(ws, 'a.txt')) ? fs.readFileSync(path.join(ws, 'a.txt'), 'utf8') : '';
  record('malformed tool JSON recovers (retry or repair), no false hang', res.status === 'completed' && onDisk.length > 0, `status=${res.status} file=${JSON.stringify(onDisk.slice(0, 30))} requests=${state.chatRequests}`);
}

// R2: truncated tool-call JSON (stream cut mid-arguments) -> repair extracts path+content
{
  const { res, ws } = await runCase(
    [
      { tool_calls: [{ name: 'write_file', arguments_raw: '{"path":"b.txt","content":"hello truncated world' }] },
      { content: 'Done.' },
    ],
    ['key-one'],
    'create b.txt'
  );
  const onDisk = fs.existsSync(path.join(ws, 'b.txt')) ? fs.readFileSync(path.join(ws, 'b.txt'), 'utf8') : '';
  record('truncated tool JSON repaired, file content recovered', onDisk.includes('hello truncated'), `status=${res.status} file=${JSON.stringify(onDisk.slice(0, 40))}`);
}

// R3: tool timeout — bash sleep exceeds MONOAGENT_TOOL_TIMEOUT_MS, result is a
// timeout failure (not a hang), and the run ends honestly (not completed-clean
// without addressing it: the mock then fixes by writing the file directly)
{
  process.env.MONOAGENT_TOOL_TIMEOUT_MS = '800';
  const { res, ws, elapsedMs } = await runCase(
    [
      { tool_calls: [{ name: 'bash', args: { command: 'sleep 5' } }] },
      { tool_calls: [{ name: 'write_file', args: { path: 'c.txt', content: 'after timeout' } }] },
      { content: 'The sleep timed out; wrote the file directly instead. Done.' },
    ],
    ['key-one'],
    'create c.txt, you may try a sleep first'
  );
  delete process.env.MONOAGENT_TOOL_TIMEOUT_MS;
  record('bash tool timeout fires, run recovers and completes', res.status === 'completed' && elapsedMs < 30_000 && fs.existsSync(path.join(ws, 'c.txt')), `status=${res.status} elapsed=${elapsedMs}ms`);
}

// R4: single-key 429 -> whole-run retry with backoff succeeds
{
  const { res } = await runCase(
    [
      { status: 429 },
      { tool_calls: [{ name: 'write_file', args: { path: 'd.txt', content: 'after 429' } }] },
      { content: 'Done after rate limit.' },
    ],
    ['key-one'],
    'create d.txt'
  );
  record('single-key HTTP 429 retries with backoff and completes', res.status === 'completed', `status=${res.status} requests=${state.chatRequests}`);
}

// R5: 5xx on first key of a pool -> in-attempt rotation to second key
{
  const { res } = await runCase(
    [{ failKey: 'key-one', status: 500, content: 'rotated fine' }, { content: 'rotated fine' }],
    ['key-one', 'key-two'],
    'what is this project?'
  );
  record('HTTP 500 on key 1 rotates to key 2 within the attempt', res.success === true && res.output.includes('rotated'), `status=${res.status} perKey=${JSON.stringify(state.perKey)}`);
}

// R6: mid-stream socket drop -> honest failed/incomplete, never completed, no hang
{
  const { res, elapsedMs } = await runCase(
    [
      { tool_calls: [{ name: 'todowrite', args: { todos: [{ content: 'Step one', status: 'pending' }] } }] },
      { abort: true, content: 'Starting…' },
    ],
    ['key-one'],
    'build a landing page'
  );
  record('mid-stream disconnect ends honestly (not completed, no hang)', res.status !== 'completed' && elapsedMs < 30_000, `status=${res.status} elapsed=${elapsedMs}ms`);
}

// R7: mid-stream stall (chunk then silence) -> idle timeout ends the run
{
  process.env.MONOAGENT_STREAM_IDLE_TIMEOUT_MS = '1500';
  const { res, elapsedMs } = await runCase(
    [{ stall: true, content: 'thinking…' }],
    ['key-one'],
    'build a landing page',
    30_000
  );
  delete process.env.MONOAGENT_STREAM_IDLE_TIMEOUT_MS;
  record('mid-stream stall ends via idle timeout (failed, not hung, not completed)', res.status === 'failed' && elapsedMs < 25_000, `status=${res.status} elapsed=${elapsedMs}ms`);
}

// R8: hung connection (accept, never respond) -> per-attempt fetch timeout
{
  process.env.MONOAGENT_FETCH_TIMEOUT_MS = '1500';
  const { res, elapsedMs } = await runCase([{ hang: true }], ['key-one'], 'build a landing page', 30_000);
  delete process.env.MONOAGENT_FETCH_TIMEOUT_MS;
  record('hung connection ends via fetch timeout (failed, not hung)', res.status === 'failed' && elapsedMs < 25_000, `status=${res.status} elapsed=${elapsedMs}ms`);
}

// R9 (scope 4): long task — 18 scripted steps, compaction fires mid-run,
// todos stay accurate, completion gate holds at the end.
{
  process.env.MONOAGENT_COMPACT_TRIGGER_CHARS = '60000';
  const todos = Array.from({ length: 8 }, (_, i) => ({ content: `Create file f${i + 1}.txt`, status: 'pending' }));
  const script = [{ tool_calls: [{ name: 'todowrite', args: { todos } }] }];
  for (let i = 1; i <= 8; i++) {
    // Large-ish content so total context crosses the (lowered) compact trigger
    script.push({ tool_calls: [{ name: 'write_file', args: { path: `f${i}.txt`, content: `file ${i}\n` + 'x'.repeat(9000) } }] });
    const done = todos.map((t, j) => ({ ...t, status: j < i ? 'completed' : 'pending' }));
    script.push({ tool_calls: [{ name: 'todowrite', args: { todos: done } }] });
  }
  script.push({ content: 'All 8 files created and every step is complete.' });
  state.script = script;
  state.chatRequests = 0;
  state.perKey = {};
  const ws = tmp();
  const svc = makeService(['key-one']);
  const events = [];
  const res = await svc.runPrompt(ws, 'create 8 files f1.txt through f8.txt', 'mock/model-1', (e) => events.push(e), 0, {});
  delete process.env.MONOAGENT_COMPACT_TRIGGER_CHARS;
  const files = Array.from({ length: 8 }, (_, i) => `f${i + 1}.txt`).filter((f) => fs.existsSync(path.join(ws, f)));
  const compacted = events.some((e) => e.type === 'budget' && e.compacted);
  const remaining = res.remainingTodos || [];
  record('long task (18 steps): completes, all files on disk', res.status === 'completed' && files.length === 8, `status=${res.status} files=${files.length}/8 requests=${state.chatRequests}`);
  record('long task: compaction fired and preserved the todo plan', compacted === true, `compactedEvent=${compacted}`);
  record('long task: no remaining todos at completion (gate held)', remaining.length === 0, `remaining=${JSON.stringify(remaining)}`);
}

// R10 (scope 2): final project-level verification is mandatory — a project
// whose own test suite fails can never complete, even if the model stops.
{
  // R10a: pre-seeded workspace with a failing npm test.
  state.script = [
    { tool_calls: [{ name: 'write_file', args: { path: 'math.js', content: 'export const add=(a,b)=>a-b;\n' } }] },
    { content: 'Done, all finished.' },
    { content: 'Done, all finished.' },
    { content: 'Done, all finished.' },
    { content: 'Done, all finished.' },
    { content: 'Done, all finished.' },
    { content: 'Done, all finished.' },
  ];
  state.chatRequests = 0;
  const ws = tmp();
  fs.writeFileSync(path.join(ws, 'package.json'), JSON.stringify({ name: 'r10', scripts: { test: 'node --test math.test.mjs' } }));
  fs.writeFileSync(path.join(ws, 'math.test.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { add } from './math.js';\ntest('add', () => assert.equal(add(2,3), 5));\n");
  const svc = makeService(['key-one']);
  const res = await svc.runPrompt(ws, 'create math.js with an add function', 'mock/model-1', undefined, 0, {});
  record('failing project test suite can never complete (ends incomplete)', res.status === 'incomplete', `status=${res.status} requests=${state.chatRequests}`);
}
{
  // R10c: same project, model fixes the bug after gate feedback -> completes
  // only after the project suite passes at the final epoch.
  state.script = [
    { tool_calls: [{ name: 'write_file', args: { path: 'math.js', content: 'export const add=(a,b)=>a-b;\n' } }] },
    { content: 'Done.' },
    { tool_calls: [{ name: 'write_file', args: { path: 'math.js', content: 'export const add=(a,b)=>a+b;\n' } }] },
    { content: 'Fixed and done.' },
  ];
  state.chatRequests = 0;
  const ws = tmp();
  fs.writeFileSync(path.join(ws, 'package.json'), JSON.stringify({ name: 'r10c', scripts: { test: 'node --test math.test.mjs' } }));
  fs.writeFileSync(path.join(ws, 'math.test.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { add } from './math.js';\ntest('add', () => assert.equal(add(2,3), 5));\n");
  const svc = makeService(['key-one']);
  const res = await svc.runPrompt(ws, 'create math.js with an add function', 'mock/model-1', undefined, 0, {});
  record('project suite green after repair -> completes (gate satisfied)', res.status === 'completed', `status=${res.status} requests=${state.chatRequests}`);
}

const outFile = process.argv[2];
if (outFile) fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
const passed = results.filter((r) => r.pass).length;
console.log(`\nROBUST CHECKS: ${passed}/${results.length} passed`);
server.close();
process.exit(passed === results.length ? 0 : 1);
