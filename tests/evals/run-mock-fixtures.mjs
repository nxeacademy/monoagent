// Mock-fixture runner (best-working pass, eval scope 5).
// Runs the realistic task fixtures in tests/evals/fixtures-mock/*.json
// against the deterministic mock NVIDIA endpoint (mock-nvidia.mjs): each
// fixture seeds a temp workspace with its `files`, plays its scripted
// `script` through the REAL NvidiaAgentService, and then runs the fixture's
// `verify` shell command in the workspace. A fixture passes only when the
// run status is "completed" AND verify exits 0 — the same bar Layer 3 sets
// for real-model runs, but deterministic and key-free.
//   ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/evals/run-mock-fixtures.mjs [out.json]
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { spawnSync } from 'child_process';
import { createMockNvidia } from '../agent-false-done/mock-nvidia.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const FIXTURES_DIR = path.join(ROOT, 'tests', 'evals', 'fixtures-mock');

const mock = await createMockNvidia();
process.env.NVIDIA_NIM_BASE_URL = mock.baseUrl;
process.env.APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'monoagent-fx-appdata-'));

const { SettingsStore } = await import(path.join(ROOT, 'dist', 'main', 'services', 'settings-store.js'));
const { NvidiaAgentService } = await import(path.join(ROOT, 'dist', 'main', 'services', 'nvidia-agent-service.js'));

const fixtures = fs
  .readdirSync(FIXTURES_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, f), 'utf8')));

const results = [];
for (const fx of fixtures) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `evalfx-${fx.id}-`));
  for (const [rel, content] of Object.entries(fx.files || {})) {
    const dest = path.join(ws, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
  }
  mock.state.script = fx.script;
  mock.state.chatRequests = 0;
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evalfx-cfg-'));
  const store = new SettingsStore(path.join(cfgDir, 'settings.json'));
  store.addNvidiaApiKey('nvapi-mock-test-key-not-real');
  const service = new NvidiaAgentService(store);
  let status = 'failed';
  let error = '';
  try {
    const result = await service.runPrompt(ws, fx.prompt, 'mock/model-1', undefined, 0, {});
    status = result.status;
  } catch (err) {
    error = String(err?.message || err);
  }
  const verify = spawnSync('bash', ['-lc', fx.verify], { cwd: ws, encoding: 'utf8', timeout: 120_000 });
  const pass = status === 'completed' && verify.status === 0;
  results.push({ id: fx.id, title: fx.title, status, verifyExit: verify.status, pass, error });
  console.log(`${pass ? 'PASS' : 'FAIL'} [fixture] ${fx.id} — status=${status} verifyExit=${verify.status}${error ? ` error=${error}` : ''}`);
}

const outFile = process.argv[2];
if (outFile) fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
const passed = results.filter((r) => r.pass).length;
console.log(`\nMOCK FIXTURES: ${passed}/${results.length} passed`);
mock.server.close();
process.exit(passed === results.length ? 0 : 1);
