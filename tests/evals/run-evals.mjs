// MonoAgent eval harness (best-agent #2).
//
// Layer 1 — contract suites: the existing service/tool contract checks
//   (run-extra) and the best-agent feature checks (run-best) must all pass.
// Layer 2 — scripted scenarios: the 9 false-done scenarios (run-all +
//   check-scenarios assertions) plus the best-agent scenario checks in
//   run-best. The scorecard reports a FALSE-DONE RATE: scenarios that
//   ended "completed" while any of their assertions failed. Release gate:
//   false-done incidents must be 0 and every suite green.
// Layer 3 — real-task fixtures (tests/evals/fixtures/*.json) against the
//   REAL NVIDIA endpoint. Runs ONLY when NVIDIA_API_KEY is present in the
//   environment; otherwise every fixture reports SKIPPED (never faked).
//
// Usage:
//   node tests/evals/run-evals.mjs             # Layers 1 + 2
//   node tests/evals/run-evals.mjs --layer3    # Layer 3 only
// Exit code: 0 = all executed layers green (skips allowed), 1 = failures.
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HARNESS = path.join(ROOT, 'tests', 'agent-false-done');
const RESULTS = path.join(HARNESS, 'results');
const ELECTRON = path.join(ROOT, 'node_modules', '.bin', 'electron');
const layer3Only = process.argv.includes('--layer3');

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: opts.timeoutMs || 600_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: res.status ?? 1, out: `${res.stdout || ''}\n${res.stderr || ''}` };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const scorecard = { layers: {}, falseDoneIncidents: 0, failures: 0 };

function layer12() {
  fs.mkdirSync(RESULTS, { recursive: true });

  // --- Layer 1a: contract checks (run-extra)
  const extraFile = path.join(RESULTS, 'eval-extra.json');
  run(ELECTRON, [path.join(HARNESS, 'run-extra.mjs'), extraFile]);
  const extra = readJson(extraFile) || [];
  const extraPass = extra.filter((c) => c.pass).length;
  scorecard.layers['L1 contract (run-extra)'] = `${extraPass}/${extra.length}`;
  scorecard.failures += extra.length - extraPass;

  // --- Layer 1b + Layer 2b: best-agent checks (run-best)
  const bestFile = path.join(RESULTS, 'eval-best.json');
  const bestRun = run(ELECTRON, [path.join(HARNESS, 'run-best.mjs'), bestFile]);
  const bestMatch = /BEST CHECKS: (\d+)\/(\d+) passed/.exec(bestRun.out);
  const bestPass = bestMatch ? Number(bestMatch[1]) : 0;
  const bestTotal = bestMatch ? Number(bestMatch[2]) : 0;
  scorecard.layers['L1/L2 best-agent (run-best)'] = `${bestPass}/${bestTotal}`;
  scorecard.failures += bestTotal - bestPass;

  // --- Layer 2a: false-done scenarios (run-all + check-scenarios)
  const scenFile = path.join(RESULTS, 'eval-scenarios.json');
  run(ELECTRON, [path.join(HARNESS, 'run-all.mjs'), scenFile]);
  const checkRun = run('node', [path.join(HARNESS, 'check-scenarios.mjs'), scenFile]);
  const assertLines = checkRun.out.split('\n').filter((l) => /^(PASS|FAIL) /.test(l));
  const assertPass = assertLines.filter((l) => l.startsWith('PASS')).length;
  scorecard.layers['L2 scenarios (check-scenarios)'] = `${assertPass}/${assertLines.length}`;
  scorecard.failures += assertLines.length - assertPass;

  // --- Layer 2c: realistic mock fixtures (run-mock-fixtures)
  const fxFile = path.join(RESULTS, 'eval-fixtures.json');
  const fxRun = run(ELECTRON, [path.join(ROOT, 'tests', 'evals', 'run-mock-fixtures.mjs'), fxFile]);
  const fxMatch = /MOCK FIXTURES: (\d+)\/(\d+) passed/.exec(fxRun.out);
  const fxPass = fxMatch ? Number(fxMatch[1]) : 0;
  const fxTotal = fxMatch ? Number(fxMatch[2]) : 0;
  scorecard.layers['L2 mock fixtures (run-mock-fixtures)'] = `${fxPass}/${fxTotal}`;
  scorecard.failures += fxTotal - fxPass;
  if (!fxMatch) {
    scorecard.failures += 1;
    console.log('WARN: mock fixture runner produced no summary line');
  }

  // False-done incidents: a scenario that ENDED "completed" but failed at
  // least one of its assertions — the exact bug class this harness guards.
  const scenarios = readJson(scenFile) || [];
  const failedIds = new Set(
    assertLines.filter((l) => l.startsWith('FAIL')).map((l) => l.split(':')[0].replace('FAIL ', '').trim())
  );
  for (const s of scenarios) {
    const shortId = String(s.id).split('-')[0];
    if (s.resultStatus === 'completed' && failedIds.has(shortId)) {
      scorecard.falseDoneIncidents++;
    }
  }
}

async function layer3() {
  const fixturesDir = path.join(ROOT, 'tests', 'evals', 'fixtures');
  const fixtures = fs
    .readdirSync(fixturesDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(fixturesDir, f), 'utf8')));
  const apiKey = process.env.NVIDIA_API_KEY || '';
  if (!apiKey) {
    for (const fx of fixtures) {
      console.log(`SKIPPED ${fx.id}: no NVIDIA_API_KEY in env — real-model layer not run (never faked).`);
    }
    scorecard.layers['L3 real tasks'] = `0/${fixtures.length} (all skipped — no key)`;
    return;
  }
  // Real run: temp SettingsStore with the env key; the real endpoint.
  const { SettingsStore } = await import(path.join(ROOT, 'dist', 'main', 'services', 'settings-store.js'));
  const { NvidiaAgentService } = await import(path.join(ROOT, 'dist', 'main', 'services', 'nvidia-agent-service.js'));
  let passed = 0;
  for (const fx of fixtures) {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), `eval3-${fx.id}-`));
    for (const [rel, content] of Object.entries(fx.files || {})) {
      const dest = path.join(ws, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content);
    }
    const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval3-cfg-'));
    const store = new SettingsStore(path.join(cfgDir, 'settings.json'));
    store.addNvidiaApiKey(apiKey);
    const service = new NvidiaAgentService(store);
    let status = 'failed';
    try {
      const result = await service.runPrompt(ws, fx.prompt, undefined, () => {}, 0, {});
      status = result.status;
    } catch {}
    const verify = spawnSync('bash', ['-lc', fx.verify], { cwd: ws, encoding: 'utf8', timeout: 120_000 });
    const ok = status === 'completed' && verify.status === 0;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${fx.id}: status=${status} verifyExit=${verify.status}`);
    if (ok) passed++;
    else scorecard.failures++;
  }
  scorecard.layers['L3 real tasks'] = `${passed}/${fixtures.length}`;
}

if (!layer3Only) layer12();
if (layer3Only) await layer3();

console.log('\n=== EVAL SCORECARD ===');
for (const [name, value] of Object.entries(scorecard.layers)) {
  console.log(`  ${name}: ${value}`);
}
console.log(`  false-done incidents: ${scorecard.falseDoneIncidents}`);
console.log(`  total failures: ${scorecard.failures}`);
const green = scorecard.failures === 0 && scorecard.falseDoneIncidents === 0;
console.log(green ? 'EVAL RESULT: GREEN' : 'EVAL RESULT: RED');
// Persist the scorecard next to the suite result JSONs so CI can upload all
// of them as one artifact (evals.yml) and a failure names the exact layer.
try {
  fs.writeFileSync(
    path.join(RESULTS, 'eval-scorecard.json'),
    JSON.stringify({ ...scorecard, green, generatedAt: new Date().toISOString() }, null, 2)
  );
} catch {}
process.exit(green ? 0 : 1);
