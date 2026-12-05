// Safe Electron GUI Entry Wrapper:
// Automatically detects and removes inherited ELECTRON_RUN_AS_NODE
// so the packaged app always boots as a GUI process.

// Headless mode (feature 49): `monoagent -p "task" [--model <id>] [--output json]`
// Runs one NVIDIA chat completion using MONOAGENT_NVIDIA_KEY, prints the result
// (JSON when --output json) and exits — no GUI, for scripts/CI.
const headlessIdx = process.argv.findIndex((a) => a === '-p' || a === '--print');
if (headlessIdx >= 0 && !process.env.MONOAGENT_HEADLESS_CHILD) {
  const prompt = process.argv[headlessIdx + 1] || '';
  const modelFlag = process.argv.indexOf('--model');
  const model = modelFlag >= 0 ? process.argv[modelFlag + 1] : 'nvidia/nemotron-3-ultra-550b-a55b';
  const asJson = process.argv.includes('--output') || process.argv.includes('--json');
  (async () => {
    const key = process.env.MONOAGENT_NVIDIA_KEY || process.env.NVIDIA_API_KEY || '';
    if (!key) {
      console.error('Headless mode needs MONOAGENT_NVIDIA_KEY in the environment.');
      process.exit(2);
    }
    if (!prompt) {
      console.error('Headless mode needs a prompt after -p.');
      process.exit(2);
    }
    const base = process.env.NVIDIA_NIM_BASE_URL || 'https://integrate.api.nvidia.com/v1';
    try {
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: 'You are MonoAgent in headless mode. Answer concisely.' },
            { role: 'user', content: prompt },
          ],
          max_tokens: 2048,
        }),
      });
      if (!res.ok) throw new Error(`NVIDIA HTTP ${res.status}`);
      const json: any = await res.json();
      const output = String(json?.choices?.[0]?.message?.content || '');
      if (asJson) {
        console.log(JSON.stringify({ success: true, model, output, usage: json?.usage || null }));
      } else {
        console.log(output);
      }
      process.exit(0);
    } catch (err: any) {
      if (asJson) console.log(JSON.stringify({ success: false, model, error: String(err?.message || err) }));
      else console.error(String(err?.message || err));
      process.exit(1);
    }
  })();
} else if (process.env.ELECTRON_RUN_AS_NODE) {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const { spawn } = require('child_process');
  const cleanEnv: Record<string, string | undefined> = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const child = spawn(process.execPath, [__filename, ...process.argv.slice(2)], {
    env: cleanEnv as NodeJS.ProcessEnv,
    stdio: 'inherit',
  });

  child.on('exit', (code: number | null) => {
    process.exit(code || 0);
  });
} else {
  require('./main');
}
