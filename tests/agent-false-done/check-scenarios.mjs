// Asserts the expected post-fix outcomes for a scenario results JSON.
// Usage: node tests/agent-false-done/check-scenarios.mjs <results.json>
import * as fs from 'fs';

const file = process.argv[2];
const results = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(results.map((r) => [r.id, r]));
let failures = 0;
function check(id, cond, label) {
  const ok = Boolean(cond);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}: ${label}`);
  if (!ok) failures++;
}
const has = (r, f) => r.filesOnDisk.includes(f);

const s1 = byId.get('S1-todowrite-then-stop-then-work');
check('S1', s1?.resultSuccess === true && s1?.resultStatus === 'completed', 'ends completed only after real work');
check('S1', has(s1, 'index.html') && has(s1, 'styles.css'), 'model-created planned files on disk (no template css/js)');
check('S1', !has(s1, 'css/styles.css') && !has(s1, 'js/main.js'), 'no fabricated template files');
check('S1', s1?.verifyEvents.includes(true), 'verification passed');

const s2 = byId.get('S2-markdown-plan-then-work');
check('S2', s2?.resultSuccess === true && s2?.resultStatus === 'completed', 'markdown plan auto-continues to completion');
check('S2', has(s2, 'index.html') && has(s2, 'styles.css'), 'planned files created at planned paths');

const s2b = byId.get('S2b-markdown-plan-forever-never-works');
check('S2b', s2b?.resultSuccess === false && s2b?.resultStatus === 'incomplete', 'plan-only-forever ends INCOMPLETE, never success');
check('S2b', s2b?.filesOnDisk.length === 0, 'zero files fabricated');
check('S2b', (s2b?.remainingTodos || []).length === 3, 'remaining steps listed for resume');

const s3 = byId.get('S3-plan-only-flow');
check('S3', s3?.resultStatus === 'plan_ready', '/plan ends as plan_ready, not completed');
check('S3', s3?.filesOnDisk.length === 0, 'plan-only run creates no files');

const s4 = byId.get('S4-http-500-error');
check('S4', s4?.resultSuccess === false && s4?.resultStatus === 'failed', 'HTTP 500 ends failed');

const s4b = byId.get('S4b-stream-abort-mid-task');
check('S4b', s4b?.resultSuccess === false && s4b?.resultStatus === 'failed', 'mid-stream abort ends failed');
check('S4b', (s4b?.remainingTodos || []).length === 3, 'pending todos preserved for resume after abort');

const s5 = byId.get('S5-verify-fails-then-model-fixes');
check('S5', s5?.resultSuccess === true && s5?.resultStatus === 'completed', 'completed only after verify passes');
check('S5', s5?.verifyEvents[0] === false && s5?.verifyEvents[s5.verifyEvents.length - 1] === true, 'verify re-ran after fix attempt (false -> true)');
check('S5', (s5?.fileContents['app.js'] || '').includes('function ok'), 'broken file actually fixed on disk');

const s5b = byId.get('S5b-verify-fails-never-fixed');
check('S5b', s5b?.resultSuccess === false && s5b?.resultStatus === 'incomplete', 'unfixed verify failure ends INCOMPLETE');
check('S5b', s5b?.verifyEvents.length > 0 && s5b.verifyEvents.every((v) => v === false), 'never marked verified');

const s6 = byId.get('S6-qa-question-no-work-needed');
check('S6', s6?.resultSuccess === true && s6?.resultStatus === 'completed', 'plain Q&A still completes normally');

console.log(failures === 0 ? 'ALL SCENARIO ASSERTIONS PASSED' : `${failures} ASSERTION(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
