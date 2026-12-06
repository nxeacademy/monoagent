// Deterministic mock NVIDIA NIM endpoint for agent-loop scenario tests.
// Implements GET /v1/models and POST /v1/chat/completions (SSE streaming).
// One server serves all scenarios: tests set `state.script` per scenario;
// when the script is exhausted the LAST step repeats (a model that "keeps
// stopping" keeps stopping). Step shapes:
//   { content: "..." }               -> text-only turn
//   { tool_calls: [{ name, args }] } -> tool-call turn
//   { status: 500, body: "..." }     -> HTTP error turn
//   { abort: true, content: "..." }  -> partial stream, then socket destroyed
import * as http from 'http';

function sseChunk(obj) {
  return `data: ${JSON.stringify(obj)}\n\n`;
}

function deltaChunk(delta, finishReason = null) {
  return sseChunk({
    id: 'chatcmpl-mock',
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  });
}

export function createMockNvidia() {
  const state = { script: [], chatRequests: 0, modelRequests: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname.endsWith('/models')) {
      state.modelRequests++;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock/model-1', object: 'model' }] }));
      return;
    }
    if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        state.chatRequests++;
        const script = state.script;
        const step = script[Math.min(state.chatRequests - 1, script.length - 1)];
        if (!step) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'empty script' } }));
          return;
        }
        if (step.status) {
          res.writeHead(step.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: step.body || `mock HTTP ${step.status}` } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        if (step.abort) {
          res.write(deltaChunk({ role: 'assistant', content: step.content || 'Partial…' }));
          setTimeout(() => {
            try {
              res.socket.destroy();
            } catch {}
          }, 25);
          return;
        }
        if (step.content) {
          res.write(deltaChunk({ role: 'assistant', content: step.content }));
        }
        if (Array.isArray(step.tool_calls)) {
          step.tool_calls.forEach((tc, idx) => {
            res.write(
              deltaChunk({
                tool_calls: [
                  {
                    index: idx,
                    id: `mock_call_${state.chatRequests}_${idx}`,
                    type: 'function',
                    function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) },
                  },
                ],
              })
            );
          });
        }
        res.write(deltaChunk({}, step.tool_calls ? 'tool_calls' : 'stop'));
        res.write('data: [DONE]\n\n');
        res.end();
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'not found' } }));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, state, baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
    });
  });
}
