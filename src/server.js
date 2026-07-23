import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { scanAll } from './scanner.js';
import { aggregate } from './aggregate.js';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

function csv(report) {
  const cols = ['provider','id','project','model','startedAt','endedAt','durationMs','messages','toolCalls','input','output','cacheRead','cacheWrite','reasoning','cost'];
  const esc = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  return [cols.join(','), ...report.sessions.map(s => cols.map(k => esc(s[k])).join(','))].join('\n');
}
function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? `open "${url}"` : process.platform === 'win32' ? `start "" "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

export async function startServer(options = {}) {
  const host = options.host || '127.0.0.1', port = Number(options.port || 4141);
  let data = await scanAll(options), scanning = null;
  const clients = new Set();
  async function refresh() {
    if (scanning) return scanning;
    scanning = scanAll(options).then(next => { data = next; for (const c of clients) c.write(`event: refresh\ndata: ${JSON.stringify({ generatedAt: data.generatedAt })}\n\n`); return data; }).finally(() => { scanning = null; });
    return scanning;
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || host}`);
    try {
      if (url.pathname === '/api/usage' || url.pathname === '/api/export.csv') {
        if (url.searchParams.get('refresh') === '1') await refresh();
        const filters = Object.fromEntries(url.searchParams);
        const report = aggregate(data, filters);
        if (url.pathname.endsWith('.csv')) {
          res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="agent-usage.csv"' }); res.end(csv(report));
        } else { res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(report)); }
        return;
      }
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        res.write(`event: ready\ndata: {}\n\n`); clients.add(res); req.on('close', () => clients.delete(res)); return;
      }
      if (url.pathname === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, generatedAt: data.generatedAt, files: data.files.length })); return;
      }
      let name = url.pathname === '/' ? 'index.html' : normalize(url.pathname).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
      const path = join(publicDir, name);
      if (!path.startsWith(publicDir)) throw Object.assign(new Error('Forbidden'), { code: 'EACCES' });
      const body = await readFile(path); res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': name === 'index.html' ? 'no-cache' : 'public, max-age=3600' }); res.end(body);
    } catch (e) { res.writeHead(e.code === 'ENOENT' ? 404 : 500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.code === 'ENOENT' ? 'Not found' : e.message })); }
  });
  // Portable polling catches newly-created nested files where fs.watch(recursive) does not work on Linux.
  let signature = '', ticks = 0;
  const timer = setInterval(async () => {
    const parts = await Promise.all(data.files.map(async f => { try { const s = await stat(f); return `${f}:${s.size}:${s.mtimeMs}`; } catch { return f; } }));
    const next = parts.join('|');
    // Existing logs refresh immediately; a periodic full scan also discovers new session files.
    if ((signature && next !== signature) || ++ticks % 8 === 0) refresh();
    signature = next;
  }, options.pollInterval || 4000);
  timer.unref();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const address = server.address(); const url = `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`;
  if (options.open) openBrowser(url);
  return { server, url, close: () => new Promise(resolve => { clearInterval(timer); server.close(resolve); }) };
}
