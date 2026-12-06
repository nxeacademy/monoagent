import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as net from 'net';
import { isPathInsideWorkspace } from './path-jail';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

export class PreviewService {
  private server: http.Server | null = null;
  private port: number = 3000;
  private activeWorkspaceRoot: string = '';
  /** Console entries captured from served pages (best-agent #4): the
   *  injected bridge POSTs them to /__monoagent/console so the agent's
   *  preview_console tool can read them in the main process. */
  private consoleEntries: Array<{ level: string; message: string; time: number }> = [];

  public recordConsoleEntry(level: string, message: string): void {
    this.consoleEntries.push({ level, message: String(message).slice(0, 2000), time: Date.now() });
    if (this.consoleEntries.length > 300) this.consoleEntries.splice(0, this.consoleEntries.length - 300);
  }

  public getConsoleEntries(): Array<{ level: string; message: string; time: number }> {
    return [...this.consoleEntries];
  }

  public clearConsoleEntries(): void {
    this.consoleEntries = [];
  }

  public isRunning(): boolean {
    return this.server !== null;
  }

  constructor() {
    this.startServer();
  }

  public setWorkspaceRoot(rootPath: string) {
    if (!rootPath) return;
    this.activeWorkspaceRoot = path.normalize(path.resolve(rootPath));
  }

  public getPreviewUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /**
   * Ultra-fast parallel scan of local dev ports
   */
  public async detectActivePorts(): Promise<{ port: number; label: string; open: boolean }[]> {
    const candidates = [
      { port: 3000, label: '3000 (Static / Next)' },
      { port: 5173, label: '5173 (Vite)' },
      { port: 8080, label: '8080 (Dev Server)' },
      { port: 8000, label: '8000 (Backend / API)' },
      { port: 4173, label: '4173 (Vite Preview)' },
      { port: 4000, label: '4000 (Node Server)' },
      { port: 3001, label: '3001 (Alt Local)' },
    ];

    return Promise.all(
      candidates.map(
        (c) =>
          new Promise<{ port: number; label: string; open: boolean }>((res) => {
            const socket = net.createConnection({ port: c.port, host: '127.0.0.1' });
            socket.setTimeout(250);
            socket.on('error', () => {
              try { socket.destroy(); } catch {}
              res({ port: c.port, label: c.label, open: false });
            });
            socket.on('connect', () => {
              try { socket.end(); socket.destroy(); } catch {}
              res({ port: c.port, label: c.label, open: true });
            });
            socket.on('timeout', () => {
              try { socket.destroy(); } catch {}
              res({ port: c.port, label: c.label, open: false });
            });
          })
      )
    );
  }

  public startServer(customPort?: number): number {
    if (this.server) {
      return this.port;
    }

    const targetPort = customPort || this.port;

    this.server = http.createServer((req, res) => {
      // CORS & Dev headers
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (!this.activeWorkspaceRoot || !fs.existsSync(this.activeWorkspaceRoot)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>MONOAGENT Live Browser</title>
              <style>
                body { background: #070b14; color: #94a3b8; font-family: monospace; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
                .card { background: #0d121f; border: 1px solid #1e293b; padding: 24px; border-radius: 12px; text-align: center; max-width: 400px; }
                h3 { color: #22d3ee; margin-top: 0; }
              </style>
            </head>
            <body>
              <div class="card">
                <h3>Live Preview Server Ready</h3>
                <p>No workspace folder open. Open a project with an <code>index.html</code> file to view your live site.</p>
              </div>
            </body>
          </html>
        `);
        return;
      }

      // Resolve requested URL path
      let reqPath = decodeURIComponent(req.url?.split('?')[0] || '/');
      if (reqPath === '/' || reqPath === '') {
        reqPath = '/index.html';
      }

      // Console capture endpoint (#4): the injected bridge POSTs page
      // console entries here for the agent's preview_console tool.
      if (reqPath === '/__monoagent/console' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body || '{}');
            if (parsed && typeof parsed.level === 'string') {
              this.recordConsoleEntry(parsed.level, String(parsed.message || ''));
            }
          } catch {}
          res.writeHead(204);
          res.end();
        });
        return;
      }

      let filePath = path.join(this.activeWorkspaceRoot, reqPath);

      // If filePath does not exist, check subfolders like /portfolio or /src
      if (!fs.existsSync(filePath)) {
        const potentialSubs = ['portfolio', 'simple-site', 'src', 'public', 'dist'];
        for (const sub of potentialSubs) {
          const altPath = path.join(this.activeWorkspaceRoot, sub, reqPath.replace(/^\//, ''));
          if (fs.existsSync(altPath)) {
            filePath = altPath;
            break;
          }
        }
      }

      // If still not found and requesting root/index.html, find any .html in the workspace
      if (!fs.existsSync(filePath) && (reqPath === '/index.html' || reqPath === '/')) {
        const findHtml = (dir: string, depth = 0): string | null => {
          if (depth > 2) return null;
          try {
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const entry of entries) {
              if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === '.git') continue;
              const full = path.join(dir, entry.name);
              if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
                return full;
              }
              if (entry.isDirectory()) {
                const sub = findHtml(full, depth + 1);
                if (sub) return sub;
              }
            }
          } catch {
            return null;
          }
          return null;
        };

        const found = findHtml(this.activeWorkspaceRoot);
        if (found) {
          filePath = found;
        }
      }

      // If directory, look for index.html inside
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }

      // Workspace jail (Finding E-1): the request URL is attacker-controlled
      // input — `..` segments or absolute paths must never let this server
      // serve files outside the workspace root.
      if (!isPathInsideWorkspace(this.activeWorkspaceRoot, filePath)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('403: Refusing to serve a path outside the workspace.');
        return;
      }

      if (!fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>404 Not Found</title>
              <style>
                body { background: #070b14; color: #94a3b8; font-family: monospace; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
                .card { background: #0d121f; border: 1px solid #1e293b; padding: 24px; border-radius: 12px; text-align: center; }
                h3 { color: #f87171; margin-top: 0; }
              </style>
            </head>
            <body>
              <div class="card">
                <h3>404: File Not Found</h3>
                <p>Could not locate <code>${reqPath}</code> in workspace root: <code>${this.activeWorkspaceRoot}</code></p>
              </div>
            </body>
          </html>
        `);
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      try {
        if (ext === '.html' || ext === '.htm') {
          let html = fs.readFileSync(filePath, 'utf8');
          const bridgeScript = `
            <script id="__monoagent_preview_bridge__">
              (function() {
                function _send(level, args) {
                  try {
                    var str = Array.prototype.slice.call(args).map(function(a) {
                      return typeof a === 'object' ? JSON.stringify(a) : String(a);
                    }).join(' ');
                    window.parent.postMessage({ type: 'MONOAGENT_CONSOLE', level: level, message: str, time: Date.now() }, '*');
                    // Also report to the preview server itself so the agent's
                    // preview_console tool can read the page console (#4).
                    try {
                      fetch('/__monoagent/console', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level: level, message: str }) }).catch(function(){});
                    } catch(e) {}
                  } catch(e) {}
                }
                var _log = console.log, _warn = console.warn, _err = console.error;
                console.log = function() { _log.apply(console, arguments); _send('log', arguments); };
                console.warn = function() { _warn.apply(console, arguments); _send('warn', arguments); };
                console.error = function() { _err.apply(console, arguments); _send('error', arguments); };
                window.addEventListener('error', function(e) {
                  _send('error', [e.message + ' (' + (e.filename || 'inline') + ':' + (e.lineno || 0) + ')']);
                });
                window.addEventListener('unhandledrejection', function(e) {
                  _send('error', ['Unhandled Promise Rejection: ' + (e.reason ? (e.reason.message || String(e.reason)) : 'unknown')]);
                });

                // Network Traffic Interceptor
                var _origFetch = window.fetch;
                if (_origFetch) {
                  window.fetch = function(input, init) {
                    var t0 = Date.now();
                    var method = (init && init.method) || 'GET';
                    var url = typeof input === 'string' ? input : (input && input.url) || 'unknown';
                    return _origFetch.apply(this, arguments).then(function(res) {
                      try {
                        window.parent.postMessage({
                          type: 'MONOAGENT_NETWORK',
                          method: method,
                          url: url,
                          status: res.status,
                          statusText: res.statusText,
                          durationMs: Date.now() - t0,
                          time: Date.now()
                        }, '*');
                      } catch(e) {}
                      return res;
                    }).catch(function(err) {
                      try {
                        window.parent.postMessage({
                          type: 'MONOAGENT_NETWORK',
                          method: method,
                          url: url,
                          status: 0,
                          statusText: err.message || 'Failed',
                          durationMs: Date.now() - t0,
                          time: Date.now()
                        }, '*');
                      } catch(e) {}
                      throw err;
                    });
                  };
                }

                // Visual Element Inspector
                var _inspectActive = false;
                var _inspectOverlay = null;
                var _inspectBadge = null;

                function _getOverlay() {
                  if (!_inspectOverlay) {
                    _inspectOverlay = document.createElement('div');
                    _inspectOverlay.id = '__monoagent_overlay__';
                    _inspectOverlay.style.position = 'fixed';
                    _inspectOverlay.style.pointerEvents = 'none';
                    _inspectOverlay.style.border = '2px solid #06b6d4';
                    _inspectOverlay.style.backgroundColor = 'rgba(6, 182, 212, 0.15)';
                    _inspectOverlay.style.borderRadius = '4px';
                    _inspectOverlay.style.zIndex = '999999';
                    _inspectOverlay.style.display = 'none';
                    _inspectOverlay.style.boxShadow = '0 0 10px rgba(6, 182, 212, 0.5)';

                    _inspectBadge = document.createElement('div');
                    _inspectBadge.style.position = 'absolute';
                    _inspectBadge.style.top = '-22px';
                    _inspectBadge.style.left = '0';
                    _inspectBadge.style.backgroundColor = '#0891b2';
                    _inspectBadge.style.color = '#ffffff';
                    _inspectBadge.style.fontSize = '10px';
                    _inspectBadge.style.fontFamily = 'monospace';
                    _inspectBadge.style.padding = '2px 6px';
                    _inspectBadge.style.borderRadius = '3px';
                    _inspectBadge.style.whiteSpace = 'nowrap';
                    _inspectOverlay.appendChild(_inspectBadge);

                    document.body.appendChild(_inspectOverlay);
                  }
                  return _inspectOverlay;
                }

                document.addEventListener('mouseover', function(e) {
                  if (!_inspectActive) return;
                  var el = e.target;
                  if (!el || el === _inspectOverlay || el === _inspectBadge || el.id === '__monoagent_overlay__') return;
                  var rect = el.getBoundingClientRect();
                  var ov = _getOverlay();
                  ov.style.display = 'block';
                  ov.style.top = rect.top + 'px';
                  ov.style.left = rect.left + 'px';
                  ov.style.width = rect.width + 'px';
                  ov.style.height = rect.height + 'px';

                  var tag = el.tagName.toLowerCase();
                  var cls = (typeof el.className === 'string' && el.className.trim()) ? '.' + el.className.trim().split(/\\s+/)[0] : '';
                  var dims = Math.round(rect.width) + 'x' + Math.round(rect.height);
                  if (_inspectBadge) {
                    _inspectBadge.textContent = '<' + tag + cls + '> (' + dims + 'px)';
                  }
                }, { capture: true, passive: false });

                document.addEventListener('click', function(e) {
                  if (!_inspectActive) return;
                  e.preventDefault();
                  e.stopPropagation();
                  var el = e.target;
                  if (!el) return;
                  try {
                    window.parent.postMessage({
                      type: 'MONOAGENT_ELEMENT_INSPECTED',
                      tagName: el.tagName.toLowerCase(),
                      id: el.id || '',
                      className: typeof el.className === 'string' ? el.className : '',
                      innerText: (el.innerText || '').slice(0, 160).trim(),
                      rect: { width: Math.round(el.offsetWidth), height: Math.round(el.offsetHeight) }
                    }, '*');
                  } catch(err) {}
                }, { capture: true, passive: false });

                // Message dispatch from parent IDE
                window.addEventListener('message', function(e) {
                  if (!e.data || typeof e.data !== 'object') return;
                  if (e.data.type === 'MONOAGENT_RELOAD') {
                    window.location.reload();
                  } else if (e.data.type === 'MONOAGENT_SET_INSPECT') {
                    _inspectActive = !!e.data.enabled;
                    var ov = _getOverlay();
                    if (!_inspectActive && ov) {
                      ov.style.display = 'none';
                    }
                  } else if (e.data.type === 'MONOAGENT_EXEC_SCRIPT') {
                    try {
                      var result = eval(e.data.script);
                      window.parent.postMessage({ type: 'MONOAGENT_SCRIPT_RESULT', result: String(result) }, '*');
                    } catch(err) {
                      _send('error', ['Script execution error: ' + err.message]);
                    }
                  } else if (e.data.type === 'MONOAGENT_SCROLL') {
                    if (e.data.position === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
                    else if (e.data.position === 'bottom') window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
                  }
                });
              })();
            </script>
          `;
          if (html.includes('</head>')) {
            html = html.replace('</head>', `${bridgeScript}</head>`);
          } else if (html.includes('</body>')) {
            html = html.replace('</body>', `${bridgeScript}</body>`);
          } else {
            html = bridgeScript + html;
          }
          res.writeHead(200, { 'Content-Type': contentType });
          res.end(html);
        } else {
          const content = fs.readFileSync(filePath);
          res.writeHead(200, { 'Content-Type': contentType });
          res.end(content);
        }
      } catch (err: any) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(`Internal Server Error: ${err.message}`);
      }
    });

    this.server.listen(targetPort, '127.0.0.1', () => {
      this.port = targetPort;
    });

    this.server.on('error', (err: any) => {
      if (err.code === 'EADDRINUSE') {
        this.port++;
        this.server?.listen(this.port, '127.0.0.1');
      }
    });

    return this.port;
  }

  public stopServer() {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }
}
