/* Browser test harness with no dependencies: a static server for the repo
   root, headless Chrome launched from its installed binary, and a thin
   DevTools-protocol client over Node 22's built-in fetch + WebSocket.
   Playwright would do the same job at the cost of node_modules and a
   browser download; this keeps `npm run test:browser` install-free.

   Borrowed from ../block-showroom/test/browser/harness.js. Changes: the
   environment variable is TESTBED_CHROME (SHOWROOM_CHROME still works), and
   loadShowroom() became loadSheet(), which waits for towerSelftest. */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const CHROME_ENV = process.env.TESTBED_CHROME ?? process.env.SHOWROOM_CHROME;
const CHROME_CANDIDATES = [
  CHROME_ENV,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean).filter(p => CHROME_ENV !== '0');

/* Path to a Chrome/Chromium binary, or null. TESTBED_CHROME overrides the
   search; TESTBED_CHROME=0 forces the browser tests to skip. */
export function findChrome(){
  return CHROME_CANDIDATES.find(p => existsSync(p)) || null;
}

const MIME = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript',
  '.css':'text/css', '.json':'application/json', '.png':'image/png', '.svg':'image/svg+xml' };

/* Serve `root` on an ephemeral port. ES modules need the text/javascript
   type; a wrong type is a silent blank page, so the map above is not optional. */
export function serveStatic(root = REPO_ROOT){
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = normalize(join(root, path));
    if (!file.startsWith(root)){ res.writeHead(403); res.end(); return; }
    try { if (statSync(file).isDirectory()) file = join(file, 'index.html'); } catch { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(file).on('error', () => { res.writeHead(404); res.end(); }).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    resolve({ origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)) });
  }));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* One DevTools session on one page target. */
class Session {
  constructor(ws){ this.ws = ws; this.id = 0; this.waiting = new Map();
    ws.addEventListener('message', ({data}) => {
      const msg = JSON.parse(data);
      if (msg.id && this.waiting.has(msg.id)){
        const { resolve, reject } = this.waiting.get(msg.id); this.waiting.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      }
    });
  }
  send(method, params = {}){
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  /* Evaluate an expression in the page and return its JSON value. */
  async evaluate(expression){
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  /* Poll `expression` until it is truthy; returns its value. */
  async waitFor(expression, { timeout = 30000, interval = 250, label = expression } = {}){
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline){
      const v = await this.evaluate(expression);
      if (v) return v;
      await sleep(interval);
    }
    throw new Error(`timed out after ${timeout} ms waiting for: ${label}`);
  }
}

/* Launch headless Chrome and connect to its first page.
   On the machine's GPU since 2026-11-10 (`--enable-gpu --headless=new`; here that's
   ANGLE's Metal renderer on the Apple GPU). Before that it was SwiftShader, which
   took 15 s a frame on the D = 14 kit (docs/scene-log.md §5.4). TESTBED_GL=software
   goes back to it: a machine with no GPU, or a number to compare with an old note.
   `gpuFlags` replaces the flags altogether (experiments/compute-sketch.mjs). */
export const GL_FLAGS = process.env.TESTBED_GL === 'software'
  ? ['--headless=new', '--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : ['--enable-gpu', '--headless=new'];
export async function launchChrome(chrome, gpuFlags = GL_FLAGS){
  const userDataDir = mkdtempSync(join(tmpdir(), 'testbed-chrome-'));
  const proc = spawn(chrome, [
    ...gpuFlags,
    '--no-first-run', '--no-default-browser-check', '--window-size=1200,800',
    '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  // A script that crashes never reaches close(), and its Chrome would run on with no
  // parent, spinning a page's loop for days: three of them once held about 7 cores,
  // under every "load average about 20" in these notes (docs/edit-mode-log.md §5).
  process.once('exit', () => proc.kill('SIGKILL'));
  // Chrome prints "DevTools listening on ws://..." to stderr once the port is chosen.
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    proc.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) resolve(m[1]); });
    proc.on('exit', code => reject(new Error(`Chrome exited (${code}) before DevTools came up:\n${buf}`)));
    setTimeout(() => reject(new Error('Chrome did not start within 15 s')), 15000);
  });
  const httpBase = wsUrl.replace(/^ws:\/\/([^/]+).*/, 'http://$1');
  let page;
  for (let i = 0; i < 40 && !page; i++){
    page = (await (await fetch(`${httpBase}/json/list`)).json()).find(t => t.type === 'page');
    if (!page) await sleep(250);
  }
  if (!page) throw new Error('no page target in Chrome');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('DevTools websocket failed')); });
  const session = new Session(ws);
  await session.send('Page.enable'); await session.send('Runtime.enable');
  const close = async () => {
    try { ws.close(); } catch {}
    proc.kill('SIGTERM');
    await new Promise(r => { proc.on('exit', r); setTimeout(r, 3000); });
    rmSync(userDataDir, { recursive: true, force: true });
  };
  return { session, close };
}

/* Navigate to a contact-sheet URL and wait until main() has finished
   booting (towerSelftest is the last thing it defines). Collects page
   errors from then on into window.__errors. */
export async function loadSheet(session, url, { timeout = 30000 } = {}){
  await session.send('Page.navigate', { url });
  await session.waitFor(`typeof towerSelftest === 'function'`, { timeout, label: 'the contact sheet to boot' });
  await session.evaluate(`(() => { window.__errors = []; addEventListener('error', e => __errors.push(String(e.message))); return true; })()`);
}
