// Entry point: start the mock NVIDIA endpoint FIRST, point the service at it
// via NVIDIA_NIM_BASE_URL, then run all scenarios against the real compiled
// NvidiaAgentService in dist/.
//   ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/agent-false-done/run-all.mjs [out.json]
import { createMockNvidia } from './mock-nvidia.mjs';
import * as fs from 'fs';

const mock = await createMockNvidia();
process.env.NVIDIA_NIM_BASE_URL = mock.baseUrl;
const { runScenarios } = await import('./run-scenarios.mjs');
const results = await runScenarios(mock);
mock.server.close();
const outPath = process.argv[2];
if (outPath) fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
for (const r of results) {
  console.log(
    `${r.id}: success=${r.resultSuccess} status=${r.resultStatus} requests=${r.chatRequests} files=[${r.filesOnDisk.join(', ')}] verify=[${r.verifyEvents.join(',')}] remaining=${JSON.stringify(r.remainingTodos)}`
  );
}
process.exit(0);
