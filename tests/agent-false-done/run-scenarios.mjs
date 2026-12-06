// Real-time agent-loop scenarios for the MonoAgent "false done" bug.
// Runs the REAL compiled NvidiaAgentService (dist/) against a deterministic
// mock NVIDIA endpoint. Entry point is run-all.mjs, which starts the mock,
// sets NVIDIA_NIM_BASE_URL, and only then imports this module (the service
// reads the env var once at module load). Run with Electron-as-Node so the
// service's `electron` imports resolve:
//   ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/agent-false-done/run-all.mjs
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export async function runScenarios(mock) {
  const { SettingsStore } = await import('../../dist/main/services/settings-store.js');
  const { NvidiaAgentService } = await import('../../dist/main/services/nvidia-agent-service.js');

  const HTML = '<!doctype html>\n<html><head><title>Coffee</title></head><body><h1>Hero</h1></body></html>\n';
  const PLAN_MD = [
    '# Implementation Plan: Coffee shop landing page',
    '',
    '## 3. Step-by-Step Implementation Tasks',
    '- [ ] Create index.html with hero section',
    '- [ ] Create styles.css',
    '- [ ] Verify the page renders',
    '',
    '## 4. Verification Plan',
    '- Open the page and check the hero.',
  ].join('\n');
  const STOP = 'The plan is ready and everything is complete. Task finished.';
  const TODO3 = [
    { content: 'Create index.html with hero section', status: 'pending' },
    { content: 'Create styles.css', status: 'pending' },
    { content: 'Verify the page renders', status: 'pending' },
  ];
  const TODO3_DONE = TODO3.map((t) => ({ ...t, status: 'completed' }));

  const scenarios = [
    {
      id: 'S1-todowrite-then-stop-then-work',
      prompt: 'build a landing page for a coffee shop',
      script: [
        { tool_calls: [{ name: 'todowrite', args: { todos: TODO3 } }] },
        { content: STOP },
        { content: STOP },
        { content: STOP },
        { content: STOP },
        { content: STOP },
        { tool_calls: [{ name: 'write_file', args: { path: 'index.html', content: HTML } }] },
        { tool_calls: [{ name: 'write_file', args: { path: 'styles.css', content: 'body{margin:0}\n' } }] },
        { tool_calls: [{ name: 'todowrite', args: { todos: TODO3_DONE } }] },
        { content: 'Implemented the landing page and finished all steps.' },
      ],
    },
    {
      id: 'S2-markdown-plan-then-work',
      prompt: 'build a landing page for a coffee shop with a hero section',
      script: [
        { content: PLAN_MD },
        { content: STOP },
        { content: STOP },
        { tool_calls: [{ name: 'write_file', args: { path: 'index.html', content: HTML } }] },
        { tool_calls: [{ name: 'write_file', args: { path: 'styles.css', content: 'body{margin:0}\n' } }] },
        { tool_calls: [{ name: 'todowrite', args: { todos: TODO3_DONE } }] },
        { content: 'Implemented the landing page and finished all steps.' },
      ],
    },
    {
      id: 'S2b-markdown-plan-forever-never-works',
      prompt: 'build a landing page for a coffee shop with a hero section',
      script: [{ content: PLAN_MD }],
    },
    {
      id: 'S3-plan-only-flow',
      prompt:
        '[PLAN ONLY REQUEST]\nCreate a structured, actionable Implementation Plan in clean Markdown for: "coffee shop landing page".\n\nFormat:\n# Implementation Plan: coffee shop landing page\n\n## 3. Step-by-Step Implementation Tasks\n- [ ] Step 1: ...\n- [ ] Step 2: ...',
      script: [{ content: PLAN_MD }],
    },
    {
      id: 'S4-http-500-error',
      prompt: 'build a landing page for a coffee shop',
      script: [{ status: 500, body: 'mock upstream exploded' }],
    },
    {
      id: 'S4b-stream-abort-mid-task',
      prompt: 'build a landing page for a coffee shop',
      script: [
        { tool_calls: [{ name: 'todowrite', args: { todos: TODO3 } }] },
        { abort: true, content: 'Starting implementation…' },
      ],
    },
    {
      id: 'S5-verify-fails-then-model-fixes',
      prompt: 'create app.js with a helper function',
      script: [
        { tool_calls: [{ name: 'write_file', args: { path: 'app.js', content: 'function broken( { return 1;\n' } }] },
        { content: 'Done.' },
        { content: 'Done.' },
        {
          tool_calls: [
            { name: 'write_file', args: { path: 'app.js', content: 'function ok() { return 1; }\nconsole.log(ok());\n' } },
          ],
        },
        { content: 'Fixed and done.' },
      ],
    },
    {
      id: 'S5b-verify-fails-never-fixed',
      prompt: 'create app.js with a helper function',
      script: [
        { tool_calls: [{ name: 'write_file', args: { path: 'app.js', content: 'function broken( { return 1;\n' } }] },
        { content: 'Done.' },
      ],
    },
    {
      id: 'S6-qa-question-no-work-needed',
      prompt: 'what does the README say this project does?',
      script: [{ content: 'It is a small demo project used for testing the agent.' }],
    },
  ];

  const results = [];
  for (const sc of scenarios) {
    mock.state.script = sc.script;
    mock.state.chatRequests = 0;
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), `monoagent-scn-${sc.id}-`));
    const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'monoagent-cfg-'));
    const store = new SettingsStore(path.join(cfgDir, 'settings.json'));
    store.addNvidiaApiKey('nvapi-mock-test-key-not-real');
    const service = new NvidiaAgentService(store);
    const events = [];
    let result;
    try {
      result = await service.runPrompt(ws, sc.prompt, 'mock/model-1', (e) => events.push(e), 0, sc.runOptions);
    } catch (err) {
      result = { success: false, output: `THREW: ${err?.message || err}` };
    }
    const filesOnDisk = [];
    (function walk(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else filesOnDisk.push(path.relative(ws, full).replace(/\\/g, '/'));
      }
    })(ws);
    const fileContents = {};
    for (const f of filesOnDisk) {
      try {
        fileContents[f] = fs.readFileSync(path.join(ws, f), 'utf8').slice(0, 300);
      } catch {}
    }
    results.push({
      id: sc.id,
      chatRequests: mock.state.chatRequests,
      resultSuccess: result?.success,
      resultStatus: result?.status ?? null,
      remainingTodos: result?.remainingTodos ?? null,
      outputTail: String(result?.output || '').slice(-420),
      filesOnDisk,
      fileContents,
      verifyEvents: events.filter((e) => e.type === 'verify_result').map((e) => e.success),
      runFinishedEvent: events.filter((e) => e.type === 'run_finished').map((e) => ({ success: e.success, status: e.status })) ,
      taskPlanEvents: events.filter((e) => e.type === 'task_plan').length,
    });
  }
  return results;
}
