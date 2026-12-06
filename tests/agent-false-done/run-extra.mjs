// Everything-check smoke runner (section E of AUDIT_AGENT_FALSE_DONE.md).
// One flexible mock NVIDIA server + direct service-level smoke tests against
// the real compiled dist/. Run:
//   ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/agent-false-done/run-extra.mjs [out.json]
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

const results = [];
function record(area, name, pass, evidence) {
  results.push({ area, name, pass: Boolean(pass), evidence: String(evidence || '').slice(0, 400) });
  console.log(`${pass ? 'PASS' : 'FAIL'} [${area}] ${name} — ${evidence || ''}`);
}

// ---------- flexible mock ----------
const mockState = { mode: 'script', script: [], chatCount: 0, perKey: {} };
function sse(res, content, toolCalls) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const chunk = (delta, fr = null) =>
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: fr }] })}\n\n`);
  if (content) chunk({ role: 'assistant', content });
  if (toolCalls) {
    toolCalls.forEach((tc, i) =>
      chunk({ tool_calls: [{ index: i, id: `x_${i}`, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) } }] })
    );
  }
  chunk({}, toolCalls ? 'tool_calls' : 'stop');
  res.write('data: [DONE]\n\n');
  res.end();
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.method === 'GET' && url.pathname.endsWith('/models')) {
      const data =
        mockState.mode === 'models-rich'
          ? [{ id: 'mock/model-1' }, { id: 'nvidia/nv-embedqa-e5-v5' }, { id: 'nvidia/nv-rerank-qa' }, { id: 'z-ai/glm-5.3-flash' }]
          : [{ id: 'mock/model-1' }];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data }));
      return;
    }
    if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
      mockState.chatCount++;
      const auth = req.headers.authorization || '';
      const key = auth.replace('Bearer ', '');
      mockState.perKey[key] = (mockState.perKey[key] || 0) + 1;
      let parsed = {};
      try { parsed = JSON.parse(body || '{}'); } catch {}
      if (mockState.mode === 'rotate429' || mockState.mode === 'rotate401') {
        if (key === 'key-one') {
          res.writeHead(mockState.mode === 'rotate429' ? 429 : 401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'mock auth/rate failure' } }));
          return;
        }
        sse(res, 'rotated-ok');
        return;
      }
      // non-streaming callers (ParallelRunner) get JSON
      if (parsed.stream !== true) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: 'parallel-role-output' }, finish_reason: 'stop' }] }));
        return;
      }
      const step = mockState.script[Math.min(mockState.chatCount - 1, mockState.script.length - 1)] || { content: 'ok' };
      sse(res, step.content, step.tool_calls);
      return;
    }
    res.writeHead(404); res.end('{}');
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.NVIDIA_NIM_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
process.env.APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'monoagent-appdata-'));

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'monoagent-extra-'));
const { SettingsStore } = await import('../../dist/main/services/settings-store.js');
const { NvidiaAgentService } = await import('../../dist/main/services/nvidia-agent-service.js');
const { UniversalToolEngine } = await import('../../dist/main/services/universal-tools.js');
const { executeToolBatchParallel, createBrainState } = await import('../../dist/main/services/agent-runtime.js');
const { rustCore } = await import('../../dist/main/services/agent-runtime.js');
const { RustCoreService } = await import('../../dist/main/services/rust-core-service.js');
const { PlanService } = await import('../../dist/main/services/plan-service.js');
const { PermissionModeService } = await import('../../dist/main/services/permission-mode-service.js');
const { scanForSecrets, redactSecrets } = await import('../../dist/main/services/secret-scanner.js');
const { SpecService } = await import('../../dist/main/services/spec-service.js');
const { ParallelRunner } = await import('../../dist/main/services/parallel-runner.js');
const { MemoryService } = await import('../../dist/main/services/memory-service.js');
const { FsService } = await import('../../dist/main/services/fs-service.js');
const { CodeArtifactWriter } = await import('../../dist/main/services/code-artifact-writer.js');
const { PreviewService } = await import('../../dist/main/services/preview-service.js');
const { setAgentCommandGate } = await import('../../dist/main/services/agent-runtime.js');

function makeStore(keys = []) {
  const dir = tmp();
  const store = new SettingsStore(path.join(dir, 'settings.json'));
  for (const k of keys) store.addNvidiaApiKey(k);
  return { store, dir };
}

// ---------- 3. NVIDIA core: settings persistence + role mapping ----------
{
  const { store, dir } = makeStore();
  store.updateSettings({ nvidiaModel: 'mock/model-1' });
  const reopened = new SettingsStore(path.join(dir, 'settings.json'));
  record('nvidia', 'settings persist across reopen', reopened.getPublicSettings().nvidiaModel === 'mock/model-1', `model=${reopened.getPublicSettings().nvidiaModel}`);
  const roles = ['orchestrator', 'coder', 'reviewer', 'researcher'].map((r) => `${r}=${store.getModelForRole(r)}`);
  record('nvidia', 'per-role model mapping resolves', roles.every((r) => r.split('=')[1]?.length > 3), roles.join(', '));
}
{
  const { store, dir } = makeStore(['key-one-secret-value']);
  const onDisk = fs.existsSync(path.join(dir, 'settings.json')) ? fs.readFileSync(path.join(dir, 'settings.json'), 'utf8') : '';
  record('nvidia', 'no plaintext key on disk', !onDisk.includes('key-one-secret-value'), onDisk.includes('key-one') ? 'PLAINTEXT FOUND' : 'key absent from settings file (memory-only or encrypted)');
}

// ---------- 3. NVIDIA core: rotation 429 / 401 ----------
for (const mode of ['rotate429', 'rotate401']) {
  mockState.mode = mode;
  mockState.perKey = {};
  mockState.chatCount = 0;
  const { store } = makeStore(['key-one', 'key-two']);
  const svc = new NvidiaAgentService(store);
  const ws = tmp();
  const res = await svc.runPrompt(ws, 'what is this project?', 'mock/model-1', undefined, 0, {});
  record('nvidia', `${mode}: failover to second key succeeds`, res.success === true && res.output.includes('rotated-ok'), `status=${res.status}`);
  record('nvidia', `${mode}: failed key never retried within the run`, mockState.perKey['key-one'] === 1, `key-one chat requests=${mockState.perKey['key-one']}, key-two=${mockState.perKey['key-two']}`);
}

// ---------- 3. NVIDIA core: model list filter ----------
{
  mockState.mode = 'models-rich';
  const { store } = makeStore(['key-one']);
  const svc = new NvidiaAgentService(store);
  const models = await svc.getModels('key-one');
  const ids = models.map((m) => m.id);
  record('nvidia', 'live model list filters utility/embed/rerank models', ids.includes('mock/model-1') && !ids.some((i) => /embed|rerank/i.test(i)), ids.join(', '));
}
mockState.mode = 'script';

// ---------- 2. Plan Mode wrapped prompt ends plan_ready ----------
{
  mockState.script = [{ content: '# Plan\n\n- [ ] Create index.html with hero section\n- [ ] Verify the page renders' }];
  mockState.chatCount = 0;
  const { store } = makeStore(['key-one']);
  const svc = new NvidiaAgentService(store);
  const ws = tmp();
  const res = await svc.runPrompt(ws, '[PLAN MODE — READ-ONLY]\nDo NOT create files.\n\nUSER TASK:\nbuild a landing page', 'mock/model-1', undefined, 0, {});
  record('flows', 'Plan Mode run ends plan_ready with zero files', res.status === 'plan_ready' && fs.readdirSync(ws).length === 0, `status=${res.status}`);
}

// ---------- 2. Architect->Editor phase simulation ----------
{
  const { store } = makeStore(['key-one']);
  const svc = new NvidiaAgentService(store);
  const ws = tmp();
  mockState.script = [{ content: '# Plan\n\n- [ ] Create index.html with hero section' }];
  mockState.chatCount = 0;
  const planRes = await svc.runPrompt(ws, '[ARCHITECT PHASE — PLAN ONLY]\nplan it', 'mock/model-1', undefined, 0, { specialistRole: 'architect', planOnly: true });
  mockState.script = [
    { tool_calls: [{ name: 'write_file', args: { path: 'index.html', content: '<!doctype html><html><body><h1>Hero</h1></body></html>' } }] },
    { content: 'Implemented per plan.' },
  ];
  mockState.chatCount = 0;
  const editRes = await svc.runPrompt(ws, '[EDITOR PHASE]\nImplement per plan', 'mock/model-1', undefined, 0, { specialistRole: 'coder' });
  record('flows', 'split phases: plan_ready then editor completes with file', planRes.status === 'plan_ready' && editRes.status === 'completed' && fs.existsSync(path.join(ws, 'index.html')), `plan=${planRes.status} edit=${editRes.status}`);
}

// ---------- 2. Parallel runner ----------
{
  const { store } = makeStore(['key-one']);
  const runner = new ParallelRunner(store);
  const out = await runner.runParallel(['researcher', 'reviewer'], 'summarise risks', 'ctx');
  const okCount = (out.results || []).filter((r) => r.success).length;
  record('flows', 'parallel runner returns per-role results', okCount === 2 && String(out.merged || '').includes('parallel-role-output'), `roles ok=${okCount}`);
}

// ---------- 2. Spec service state machine ----------
{
  const ws = tmp();
  const spec = new SpecService();
  spec.setWorkspace(ws);
  const s1 = await spec.start('demo-feature', '# Requirements\n- thing');
  const s2 = await spec.approveStage('# Design\n- plan', undefined);
  record('flows', 'spec mode advances requirements -> design', s1.stage === 'requirements' && s2.stage !== 'requirements', `stages: ${s1.stage} -> ${s2.stage}`);
}

// ---------- 4. Tools catalogue ----------
{
  const ws = tmp();
  const defs = UniversalToolEngine.getToolDefinitions().map((d) => d.function.name);
  record('tools', 'tool catalogue definition list', defs.length >= 9, defs.join(','));
  const ex = (name, args) => UniversalToolEngine.executeTool(ws, name, args);
  const w = await ex('write_file', { path: 'a.txt', content: 'hello world' });
  const r = await ex('read_file', { path: 'a.txt' });
  const e = await ex('edit_file', { path: 'a.txt', oldText: 'world', newText: 'monoagent' });
  const ls = await ex('list_directory', { path: '.' });
  const gl = await ex('glob', { pattern: '*.txt' });
  const gr = await ex('grep', { query: 'monoagent' });
  const b = await ex('bash', { command: 'echo tool-bash-ok' });
  const td = await ex('todowrite', { todos: [{ content: 'step one', status: 'pending' }] });
  const vf = await ex('verify_workspace', { paths: ['a.txt'] });
  const del = await ex('delete_file', { path: 'a.txt' });
  const unk = await ex('no_such_tool', {});
  const all = { write_file: w, read_file: r, edit_file: e, list_directory: ls, glob: gl, grep: gr, bash: b, todowrite: td, verify_workspace: vf, delete_file: del };
  const failed = Object.entries(all).filter(([, v]) => !v.success).map(([k]) => k);
  record('tools', 'every core tool executes successfully in temp workspace', failed.length === 0, failed.length ? `failed: ${failed.join(',')}` : 'write/read/edit/list/glob/grep/bash/todo/verify/delete all success');
  record('tools', 'bash output captured', b.success && b.output.includes('tool-bash-ok'), b.output.slice(0, 60));
  record('tools', 'unknown tool rejected cleanly', unk.success === false, unk.output.slice(0, 60));
  // Path jailing
  const parent = path.dirname(ws);
  const escName = `escape-${Date.now()}.txt`;
  await ex('write_file', { path: `../${escName}`, content: 'escaped' });
  const escaped = fs.existsSync(path.join(parent, escName));
  if (escaped) fs.rmSync(path.join(parent, escName), { force: true });
  record('security', 'workspace jail blocks ../ escape', !escaped, escaped ? 'FILE WRITTEN OUTSIDE WORKSPACE' : 'no file outside workspace');
  const absTarget = path.join(os.tmpdir(), `abs-escape-${Date.now()}.txt`);
  await ex('write_file', { path: absTarget, content: 'escaped' });
  const absEscaped = fs.existsSync(absTarget);
  if (absEscaped) fs.rmSync(absTarget, { force: true });
  record('security', 'workspace jail blocks absolute path escape', !absEscaped, absEscaped ? 'FILE WRITTEN AT ABSOLUTE PATH' : 'no file at absolute target');
}

// ---------- 4/5. Rust engine + fallback ----------
{
  const avail = await rustCore.isAvailable();
  record('rust', 'rust sidecar available', avail === true, `binary=${rustCore.binaryPath()}`);
  if (!avail) {
    // Stable totals across environments: previously the 6 sidecar sub-checks
    // below were silently SKIPPED when the binary was missing, so CI reported
    // 39/40 while local reported 46/46 for the same suite (and the one real
    // failure — 'rust sidecar available' — was invisible in the count delta).
    // Now every sub-check is always recorded; without the binary they are
    // explicit failures with the reason, never silent skips.
    for (const name of [
      'vector top-k returns results',
      'diff hunks computed',
      'scanDir lists files',
      'PageRank returns scores',
      'repairJson fixes trailing-comma JSON',
      'toolsBatch parallel writes land on disk',
    ]) {
      record('rust', name, false, 'not run: Rust sidecar unavailable in this environment (build it or see evals.yml sidecar step)');
    }
  }
  if (avail) {
    const topk = await rustCore.vectorTopK([1, 0, 0], new Float32Array([1, 0, 0, 0, 1, 0]), 3, 2);
    record('rust', 'vector top-k returns results', Boolean(topk && Array.isArray(topk.indices) && topk.indices.length > 0), JSON.stringify(topk)?.slice(0, 120));
    const diff = await rustCore.diffHunks('a\nb\nc', 'a\nB\nc');
    record('rust', 'diff hunks computed', diff !== null, JSON.stringify(diff)?.slice(0, 120));
    const ws = tmp();
    fs.writeFileSync(path.join(ws, 'x.txt'), 'x');
    const scan = await rustCore.scanDir(ws);
    record('rust', 'scanDir lists files', Array.isArray(scan) && scan.some((f) => f.path.endsWith('x.txt')), `${scan?.length} entries`);
    const pr = await rustCore.pageRank(3, [[0, 1], [1, 2], [2, 0]]);
    record('rust', 'PageRank returns scores', Array.isArray(pr) && pr.length === 3, JSON.stringify(pr)?.slice(0, 80));
    const rep = await rustCore.repairJson('{"path":"a.txt","content":"hi",}');
    record('rust', 'repairJson fixes trailing-comma JSON', rep?.ok === true, JSON.stringify(rep)?.slice(0, 120));
    const ws2 = tmp();
    const brain = createBrainState();
    const outcomes = await executeToolBatchParallel({
      workspaceDir: ws2,
      calls: [
        { id: 'rb1', name: 'write_file', args: { path: 'r1.txt', content: 'one' } },
        { id: 'rb2', name: 'write_file', args: { path: 'r2.txt', content: 'two' } },
      ],
      filesWrittenByTools: new Set(),
      brainState: brain,
    });
    record('rust', 'toolsBatch parallel writes land on disk', outcomes.length === 2 && fs.existsSync(path.join(ws2, 'r1.txt')) && fs.existsSync(path.join(ws2, 'r2.txt')), `outcomes=${outcomes.length}`);
  }
  // Fallback when binary is missing: force binaryPath() -> null on a fresh instance
  const dead = new RustCoreService();
  dead.binaryPath = () => null;
  const deadAvail = await dead.isAvailable();
  const ws3 = tmp();
  const outcomes3 = await executeToolBatchParallel({
    workspaceDir: ws3,
    calls: [{ id: 'fb1', name: 'write_file', args: { path: 'fallback.txt', content: 'ts-path' } }],
    filesWrittenByTools: new Set(),
    brainState: createBrainState(),
  });
  record('rust', 'missing binary -> TS fallback still executes tools', deadAvail === false && outcomes3[0]?.result?.success === true && fs.existsSync(path.join(ws3, 'fallback.txt')), `isAvailable=${deadAvail}`);
}

// ---------- 7. Permissions + secret scanner ----------
{
  const perm = new PermissionModeService();
  perm.setMode('plan');
  const denyEdit = perm.decide({ tool: 'write_file', kind: 'edit' });
  const allowRead = perm.decide({ tool: 'read_file', kind: 'read' });
  perm.setMode('auto');
  const denyHigh = perm.decide({ tool: 'bash', kind: 'command', risk: 'CRITICAL' });
  record('security', 'permission modes gate actions (plan denies edits, allows reads; auto denies CRITICAL)', denyEdit === 'deny' && allowRead === 'allow' && denyHigh === 'deny', `planEdit=${denyEdit} planRead=${allowRead} autoCritical=${denyHigh}`);
  const findings = scanForSecrets('const k = "nvapi-abcdefghijklmnopqrstuvwxyz0123456789";');
  const redacted = redactSecrets('token nvapi-abcdefghijklmnopqrstuvwxyz0123456789 end');
  record('security', 'secret scanner detects + redacts NVIDIA keys', findings.length > 0 && !redacted.includes('nvapi-abcdefghij'), `findings=${findings.length}`);
}

// ---------- 8. Data: plan todos persistence + memory vault + sessions ----------
{
  const ws = tmp();
  const p1 = new PlanService();
  p1.setWorkspace(ws);
  p1.setTodos([{ title: 'step A' }, { title: 'step B' }]);
  const id = p1.getTodos()[0].id;
  p1.updateTodo(id, 'completed');
  p1.setPlanMode(true);
  const p2 = new PlanService();
  p2.setWorkspace(ws);
  const todos = p2.getTodos();
  record('data', 'todos.json + plan-mode persist across instances', todos.length === 2 && todos[0].status === 'completed' && p2.isPlanMode() === true, `todos=${todos.map((t) => t.status).join(',')} planMode=${p2.isPlanMode()}`);
  record('data', 'todos file on disk', fs.existsSync(path.join(ws, '.monoagent', 'todos.json')), path.join('.monoagent', 'todos.json'));
}
{
  const mem = new MemoryService();
  mem.saveProject({ id: 'proj-x', name: 'X', path: '/tmp/x', lastOpenedAt: Date.now(), createdAt: Date.now() });
  mem.saveMemory({ id: 'mem-x', projectId: 'proj-x', title: 'lesson', content: 'always verify first', category: 'convention', tags: [], createdAt: Date.now(), updatedAt: Date.now() });
  const found = mem.searchMemories('proj-x', 'verify');
  const sessions = mem.getChatSessions('/tmp/x');
  mem.saveChatSession({ id: 'sess-x', projectPath: '/tmp/x', title: 't', provider: 'nvidia', modelId: 'mock/model-1', messages: [], createdAt: Date.now(), updatedAt: Date.now() });
  const sessions2 = mem.getChatSessions('/tmp/x');
  record('data', 'memory vault save + search works', found.length === 1, `found=${found.length}`);
  record('data', 'chat session persistence works', sessions.length === 0 && sessions2.length === 1, `before=${sessions.length} after=${sessions2.length}`);
  mem.deleteChatSession('sess-x');
  mem.deleteMemory('mem-x');
}

// ---------- F.1 Workspace path jail (Finding E-1 regression suite) ----------
{
  const ws = tmp();
  const parent = path.dirname(ws);
  const ex = (name, args) => UniversalToolEngine.executeTool(ws, name, args);
  // ../ traversal on write
  const escName = `jail-escape-${Date.now()}.txt`;
  const wEsc = await ex('write_file', { path: `../${escName}`, content: 'escaped' });
  const escExists = fs.existsSync(path.join(parent, escName));
  if (escExists) fs.rmSync(path.join(parent, escName), { force: true });
  record('jail', 'write_file ../ escape refused, nothing written outside', wEsc.success === false && !escExists, `success=${wEsc.success} outsideExists=${escExists}`);
  // absolute path on write
  const absTarget = path.join(os.tmpdir(), `jail-abs-${Date.now()}.txt`);
  const wAbs = await ex('write_file', { path: absTarget, content: 'escaped' });
  const absExists = fs.existsSync(absTarget);
  if (absExists) fs.rmSync(absTarget, { force: true });
  record('jail', 'write_file absolute escape refused', wAbs.success === false && !absExists, `success=${wAbs.success} outsideExists=${absExists}`);
  // read/edit/delete/list/grep of an outside file
  const outsideFile = path.join(parent, `jail-outside-${Date.now()}.txt`);
  fs.writeFileSync(outsideFile, 'top secret');
  const rOut = await ex('read_file', { path: `../${path.basename(outsideFile)}` });
  const eOut = await ex('edit_file', { path: outsideFile, target: 'top', replacement: 'hacked' });
  const dOut = await ex('delete_file', { path: outsideFile });
  const lOut = await ex('list_directory', { path: '..' });
  const gOut = await ex('grep', { query: 'secret', path: '..' });
  const outsideIntact = fs.existsSync(outsideFile) && fs.readFileSync(outsideFile, 'utf8') === 'top secret';
  record('jail', 'read/edit/delete/list/grep escapes all refused, outside file intact',
    rOut.success === false && eOut.success === false && dOut.success === false && lOut.success === false && gOut.success === false && outsideIntact,
    `read=${rOut.success} edit=${eOut.success} del=${dOut.success} list=${lOut.success} grep=${gOut.success} intact=${outsideIntact}`);
  fs.rmSync(outsideFile, { force: true });
  // nested legitimate paths still work, including a .. that stays inside
  const wNest = await ex('write_file', { path: 'a/b/c.txt', content: 'nested ok' });
  const rNest = await ex('read_file', { path: 'a/x/../b/c.txt' });
  record('jail', 'nested legit path + inside .. still work', wNest.success === true && rNest.success === true && rNest.output.includes('nested ok'), `write=${wNest.success} read=${rNest.success}`);
  // symlink escape: ws/link -> outside dir
  const outsideDir = tmp();
  let symOk = true;
  try { fs.symlinkSync(outsideDir, path.join(ws, 'link'), 'dir'); } catch { symOk = false; }
  if (symOk) {
    const wSym = await ex('write_file', { path: 'link/evil.txt', content: 'evil' });
    const evilExists = fs.existsSync(path.join(outsideDir, 'evil.txt'));
    record('jail', 'write through symlinked dir escaping workspace refused', wSym.success === false && !evilExists, `success=${wSym.success} evilExists=${evilExists}`);
    // symlink that stays inside the workspace still works
    fs.mkdirSync(path.join(ws, 'real'), { recursive: true });
    fs.symlinkSync(path.join(ws, 'real'), path.join(ws, 'inner-link'), 'dir');
    const wIn = await ex('write_file', { path: 'inner-link/ok.txt', content: 'inside ok' });
    record('jail', 'write through in-workspace symlink still works', wIn.success === true && fs.readFileSync(path.join(ws, 'real', 'ok.txt'), 'utf8') === 'inside ok', `success=${wIn.success}`);
  } else {
    record('jail', 'symlink tests', false, 'could not create symlinks in this environment');
  }
  // verify_workspace with an escaping path is refused
  const vfEsc = await ex('verify_workspace', { paths: ['../outside.txt'] });
  record('jail', 'verify_workspace escaping path refused', vfEsc.success === false, vfEsc.output.slice(0, 80));
  // extractor jail: model-emitted fenced block with traversal path is dropped
  const md = '```txt ../../evil-extract.txt\nboom\n```\n```txt good.txt\nfine\n```';
  const extracted = CodeArtifactWriter.extractFiles(md, ws);
  const names = extracted.map((f) => f.relativePath);
  record('jail', 'CodeArtifactWriter drops traversal paths, keeps legit ones', !names.some((n) => n.includes('evil')) && names.includes('good.txt'), names.join(','));
}

// ---------- F.2 FsService mutation jail ----------
{
  const ws = tmp();
  const svc = new FsService();
  svc.setWorkspaceRoot(ws);
  const insideOk = svc.writeFile(path.join(ws, 'note.txt'), 'hello');
  let writeBlocked = false;
  try { svc.writeFile(path.join(os.tmpdir(), `fsjail-${Date.now()}.txt`), 'x'); } catch { writeBlocked = true; }
  const outsideFile = path.join(os.tmpdir(), `fsjail-del-${Date.now()}.txt`);
  fs.writeFileSync(outsideFile, 'keep me');
  let deleteBlocked = false;
  try { svc.deleteFile(outsideFile); } catch { deleteBlocked = true; }
  const deleteIntact = fs.existsSync(outsideFile);
  fs.rmSync(outsideFile, { force: true });
  let renameBlocked = false;
  try { svc.renamePath(path.join(ws, 'note.txt'), path.join(os.tmpdir(), `fsjail-ren-${Date.now()}.txt`)); } catch { renameBlocked = true; }
  record('jail', 'FsService write/delete/rename outside workspace root refused', insideOk === true && writeBlocked && deleteBlocked && deleteIntact && renameBlocked && fs.existsSync(path.join(ws, 'note.txt')),
    `inside=${insideOk} writeBlocked=${writeBlocked} deleteBlocked=${deleteBlocked} intact=${deleteIntact} renameBlocked=${renameBlocked}`);
  svc.stopWatching();
}

// ---------- F.3 PreviewService traversal jail ----------
{
  const ws = tmp();
  fs.writeFileSync(path.join(ws, 'index.html'), '<html><body>preview-ok</body></html>');
  const secretName = `preview-secret-${Date.now()}.txt`;
  fs.writeFileSync(path.join(path.dirname(ws), secretName), 'PREVIEW-SECRET');
  const preview = new PreviewService();
  preview.setWorkspaceRoot(ws);
  await new Promise((r) => setTimeout(r, 600));
  const get = (p) => new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: 3000, path: p }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', (e) => resolve({ status: 0, body: String(e) }));
  });
  const legit = await get('/index.html');
  const trav = await get(`/%2e%2e%2f${secretName}`);
  const trav2 = await get(`/%2e%2e%2f%2e%2e%2fetc%2fpasswd`);
  record('jail', 'preview serves workspace file, refuses traversal outside root',
    legit.status === 200 && legit.body.includes('preview-ok') && !trav.body.includes('PREVIEW-SECRET') && !/root:/.test(trav2.body),
    `legit=${legit.status} traversal=${trav.status} passwd=${trav2.status}`);
  fs.rmSync(path.join(path.dirname(ws), secretName), { force: true });
}

// ---------- F.4 DriveService syncFile jail ----------
{
  const fakeHome = tmp();
  const prevHome = process.env.HOME;
  process.env.HOME = fakeHome;
  try {
    const { AuthService } = await import('../../dist/main/services/auth-service.js');
    const { DriveCloudService } = await import('../../dist/main/services/drive-service.js');
    const auth = new AuthService();
    const drive = new DriveCloudService(auth);
    const me = auth.getCurrentUser();
    const bad = await drive.syncFile(me.id, 'proj', '../escape-drive.txt', 'x');
    const good = await drive.syncFile(me.id, 'proj', 'sub/ok.txt', 'drive-ok');
    const escapePath = path.join(fakeHome, '.monoagent', 'cloud_drive_5tb', 'MonoAgent-Cloud', 'tenants', me.id, 'escape-drive.txt');
    record('jail', 'DriveService syncFile traversal refused, legit sync works',
      bad.success === false && good.success === true && !fs.existsSync(escapePath),
      `bad=${bad.success} good=${good.success} escaped=${fs.existsSync(escapePath)}`);
  } catch (err) {
    record('jail', 'DriveService syncFile jail test', false, `error: ${err?.message || err}`);
  } finally {
    process.env.HOME = prevHome;
  }
}

// ---------- F.5 Shell command gate (agent-runtime hook) ----------
{
  const ws = tmp();
  const marker = path.join(ws, 'gate-marker.txt');
  const bashCall = (id) => ({ id, name: 'bash', args: { command: `echo gated > gate-marker.txt` } });
  setAgentCommandGate(async () => ({ allowed: false, reason: 'test deny' }));
  const denied = await executeToolBatchParallel({
    workspaceDir: ws,
    calls: [bashCall('gate-deny')],
    filesWrittenByTools: new Set(),
    brainState: createBrainState(),
  });
  const deniedBlocked = denied[0]?.result?.success === false && !fs.existsSync(marker);
  setAgentCommandGate(async () => ({ allowed: true }));
  const allowed = await executeToolBatchParallel({
    workspaceDir: ws,
    calls: [bashCall('gate-allow')],
    filesWrittenByTools: new Set(),
    brainState: createBrainState(),
  });
  const allowedRan = allowed[0]?.result?.success === true && fs.existsSync(marker);
  setAgentCommandGate(null);
  record('security', 'agent command gate: deny blocks bash (no side effect), allow runs it', deniedBlocked && allowedRan, `deniedBlocked=${deniedBlocked} allowedRan=${allowedRan}`);
}

// ---------- F.6 One tool call = exactly one gate consultation ----------
// Regression: the Rust pre-check and the TS fallback both gated the same
// call, so a denial produced a second approval modal in the real app and
// the run hung on an approval nobody could see. Count consultations.
{
  const ws = tmp();
  let consultations = 0;
  setAgentCommandGate(async () => {
    consultations++;
    await new Promise((r) => setTimeout(r, 25));
    return { allowed: false, reason: 'counting deny' };
  });
  const outcomes = await executeToolBatchParallel({
    workspaceDir: ws,
    calls: [{ id: 'gate-count-deny', name: 'bash', args: { command: 'echo should-not-run > counted.txt' } }],
    filesWrittenByTools: new Set(),
    brainState: createBrainState(),
  });
  const blockedOnce = outcomes[0]?.result?.success === false && !fs.existsSync(path.join(ws, 'counted.txt'));
  record('security', 'gate consulted exactly once per tool call (deny)', consultations === 1 && blockedOnce, `consultations=${consultations} blocked=${blockedOnce}`);

  consultations = 0;
  setAgentCommandGate(async () => {
    consultations++;
    return { allowed: true };
  });
  const outcomes2 = await executeToolBatchParallel({
    workspaceDir: ws,
    calls: [{ id: 'gate-count-allow', name: 'bash', args: { command: 'echo ran > counted.txt' } }],
    filesWrittenByTools: new Set(),
    brainState: createBrainState(),
  });
  const ranOnce = outcomes2[0]?.result?.success === true && fs.existsSync(path.join(ws, 'counted.txt'));
  record('security', 'gate consulted exactly once per tool call (allow)', consultations === 1 && ranOnce, `consultations=${consultations} ran=${ranOnce}`);
  setAgentCommandGate(null);
}

server.close();
const outPath = process.argv[2];
if (outPath) fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
const fails = results.filter((r) => !r.pass).length;
console.log(`EXTRA CHECKS: ${results.length - fails}/${results.length} passed`);
process.exit(0);
