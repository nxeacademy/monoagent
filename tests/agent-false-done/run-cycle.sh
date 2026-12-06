#!/bin/bash
# One full verification cycle for the MonoAgent fix-everything pass.
# Usage: run-cycle.sh <cycle-number>
set -u
N="${1:?cycle number}"
cd ~/workspace/monoagent
export PATH="$HOME/.cargo/bin:$PATH"
RES=tests/agent-false-done/results
FAIL=0
step() { echo; echo "=== [cycle $N] $1 ==="; }

step "tsc main"
npx tsc -p tsconfig.main.json || FAIL=1
step "tsc renderer"
npx tsc -p tsconfig.json || FAIL=1
step "npm run build"
npm run build 2>&1 | grep -E "built in|error" | head -3
step "cargo test"
(cd native/monoagent-core && cargo test 2>&1 | grep -E "test result") || FAIL=1
step "false-done scenarios (run-all + check)"
ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/agent-false-done/run-all.mjs "$RES/after-cycle$N.json" 2>/dev/null | tail -10
node tests/agent-false-done/check-scenarios.mjs "$RES/after-cycle$N.json" | grep -c "^PASS" | xargs echo "scenario assertions passed:"
node tests/agent-false-done/check-scenarios.mjs "$RES/after-cycle$N.json" | grep "^FAIL" && FAIL=1
step "extra checks (run-extra)"
ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/agent-false-done/run-extra.mjs "$RES/extra.json" 2>/dev/null | tail -1
cp "$RES/extra.json" "$RES/extra-cycle$N.json"
node -e "const r=require('./$RES/extra.json'); if (r.some(x=>!x.pass)) { console.log('extra has FAILURES'); process.exit(1); }" || FAIL=1
step "best-agent checks (run-best)"
ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/agent-false-done/run-best.mjs "$RES/best.json" 2>/dev/null | tail -1
cp "$RES/best.json" "$RES/best-cycle$N.json"
node -e "const r=require('./$RES/best.json'); if (!Array.isArray(r) || r.some(x=>!x.pass)) { console.log('run-best has FAILURES'); process.exit(1); }" || FAIL=1
step "ui-smoke (original, port 9223)"
XDG_TMP=$(mktemp -d)
XDG_CONFIG_HOME=$XDG_TMP setsid xvfb-run -a ./node_modules/.bin/electron . --remote-debugging-port=9223 --no-sandbox --disable-gpu --disable-dev-shm-usage >/tmp/uismoke-boot.log 2>&1 &
BOOT_PID=$!
sleep 2
node tests/agent-false-done/ui-smoke.mjs > /tmp/uismoke-out.txt 2>&1
tail -6 /tmp/uismoke-out.txt
grep -c "^PASS" /tmp/uismoke-out.txt | xargs echo "ui-smoke passed:"
grep "^FAIL" /tmp/uismoke-out.txt && FAIL=1
kill -- -$BOOT_PID 2>/dev/null; sleep 1; kill -9 -- -$BOOT_PID 2>/dev/null
rm -rf "$XDG_TMP"
step "ui-smoke2 (extended)"
timeout 560 node tests/agent-false-done/ui-smoke2.mjs "$RES/ui-smoke2.json" | tail -4
cp "$RES/ui-smoke2.json" "$RES/ui-smoke2-cycle$N.json"
node -e "const r=require('./$RES/ui-smoke2.json'); if (r.passed !== r.total) { console.log('ui-smoke2 has FAILURES'); process.exit(1); }" || FAIL=1
step "ui-smoke3 (best-agent UI)"
timeout 560 node tests/agent-false-done/ui-smoke3.mjs "$RES/ui-smoke3.json" | tail -4
cp "$RES/ui-smoke3.json" "$RES/ui-smoke3-cycle$N.json"
node -e "const r=require('./$RES/ui-smoke3.json'); if (r.passed !== r.total) { console.log('ui-smoke3 has FAILURES'); process.exit(1); }" || FAIL=1
step "robustness checks (run-robust)"
ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron tests/agent-false-done/run-robust.mjs "$RES/robust.json" 2>/dev/null | tail -3
cp "$RES/robust.json" "$RES/robust-cycle$N.json"
node -e "const r=require('./$RES/robust.json'); if (r.some(x=>!x.pass)) { console.log('run-robust has FAILURES'); process.exit(1); }" || FAIL=1
step "eval harness (layers 1+2)"
node tests/evals/run-evals.mjs > /tmp/evals-out.txt 2>&1 || FAIL=1
tail -8 /tmp/evals-out.txt

echo
echo "=== CYCLE $N RESULT: $([ $FAIL -eq 0 ] && echo CLEAN || echo FAILURES) ==="
exit $FAIL
