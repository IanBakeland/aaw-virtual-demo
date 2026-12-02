// Browser smoke test: drives a real Chrome/Chromium over the DevTools protocol with real key and mouse events.
//   python3 -m http.server 8000      (in another terminal)
//   node tools/smoke.mjs [url] [--show] [--shots dir]
// Checks the paths that matter at the fair: the page loads with a clean console, walking moves you, a press on
// the touch wall gathers the material and letting go dissolves it (walking and straight on), every key and view
// runs, both window shapes render, and the two failure paths (no WebGL 2, code that can't load) show a message.
// Needs Node 22+ (built-in WebSocket) and Chrome/Chromium (set CHROME=path if it isn't found). No dependencies.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const url = args.find(a => /^https?:/.test(a)) ?? 'http://localhost:8000/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const CHROME = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));
if (!CHROME) { console.error('No Chrome/Chromium found: set CHROME=/path/to/chrome'); process.exit(2); }
if (shots) mkdirSync(shots, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// one browser session: open url (with extra Chrome flags, blocked URLs), return helpers
async function session(flags = [], block = []) {
  const profile = mkdtempSync(join(tmpdir(), 'dataweb-smoke-')), port = 9300 + Math.floor(Math.random() * 600);
  const chrome = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1280,720',
    '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
    ...(args.includes('--show') ? [] : ['--headless=new']), ...flags, 'about:blank'], { stdio: 'ignore' });
  let ws;
  for (let i = 0; i < 50 && !ws; i++) {
    await sleep(200);
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
      if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch {}
  }
  if (!ws) throw new Error('Chrome did not start');
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map(), errors = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && /error|warn/.test(m.params.type)) errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  if (block.length) { await send('Network.enable'); await send('Network.setBlockedURLs', { urls: block }); }
  await send('Page.navigate', { url });
  const s = {
    errors,
    js: async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value,
    key: async (code, hold = 0) => {
      const key = code.length === 1 ? code : code.replace(/^(Key|Digit)/, '').toLowerCase();
      await send('Input.dispatchKeyEvent', { type: 'keyDown', code: code.length === 1 ? 'Key' + code.toUpperCase() : code, key, text: code.length === 1 ? code : undefined });
      if (hold) await sleep(hold);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code: code.length === 1 ? 'Key' + code.toUpperCase() : code, key });
    },
    mouse: (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 }),
    size: (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }),
    shot: async name => {
      if (!shots) return;
      writeFileSync(join(shots, name + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    },
    close: () => { ws.close(); chrome.kill(); setTimeout(() => rmSync(profile, { recursive: true, force: true }), 500); },
  };
  return s;
}

let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${detail ? ' · ' + detail : ''}`); if (!ok) failed++; };
const msg = s => s.js(`document.getElementById('msg').textContent`);
const touched = s => s.js('dataWeb.touchWall.touched');

// ── the demo ──
const s = await session();
await sleep(5000);
check(await s.js('!!window.dataWeb') && !(await msg(s)), 'page loads, no message', `${await s.js('dataWeb.renderer.info.programs.length')} shader programs`);
await s.shot('walk');
const start = await s.js('dataWeb.player.pos.toArray()');
await s.mouse('mousePressed', 640, 360); await s.mouse('mouseReleased', 640, 360);   // step in (pointer lock)
await s.key('KeyW', 1500);
const walked = await s.js(`dataWeb.player.pos.distanceTo(new dataWeb.player.pos.constructor(...${JSON.stringify(start)})) / dataWeb.CFG.unitsPerMetre`);
check(walked > 2, 'W walks', `${walked.toFixed(2)} m in 1.5 s`);
// up to the touch wall, facing it: in a headless browser pointer lock is refused, so a click within 3 s presses
await s.js(`const k = dataWeb.CFG.unitsPerMetre, p = dataWeb.player; p.pos.set(0, 1.65 * k, (dataWeb.CFG.wallL / 2 + dataWeb.CFG.endGap - 1.5) * k); p.yaw = Math.PI; p.pitch = 0`);
await sleep(2500);
await s.shot('touch-wall');
await s.mouse('mousePressed', 640, 330); await s.mouse('mouseReleased', 640, 330); await sleep(300);
await s.mouse('mouseMoved', 640, 330); await s.mouse('mousePressed', 640, 330); await sleep(2500);
const held = await touched(s);
await s.shot('touch-formation');
await s.mouse('mouseReleased', 640, 330); await sleep(3000);
check(held > 0.9 && await touched(s) < 0.05, 'touch wall walking: press gathers, release dissolves', `held ${held.toFixed(2)}`);
for (const k of ['i', 't', 'e', 'n', 'n', 'e', 't', 'i', 'r', 'Digit0']) { await s.key(k); await sleep(150); }   // (errors: console check below)
const labels = [];
for (let i = 0; i < 6; i++) { await s.key('v'); await sleep(1500); labels.push(await s.js(`document.getElementById('viewLabel').textContent`)); await s.shot('view-' + (i + 1)); }
check(labels.includes('Interactive screen') && labels.includes('Plan'), 'V cycles the views', labels.join(' → '));
await s.key('v'); await sleep(2500);   // round to walk, then straight on to the interactive screen
for (let i = 0; i < 5; i++) await s.key('v');
await sleep(2500);
await s.mouse('mouseMoved', 640, 360); await s.mouse('mousePressed', 640, 360); await sleep(2000);
check(await touched(s) > 0.9, 'touch wall straight on: the cursor presses');
await s.mouse('mouseReleased', 640, 360);
for (const [w, h] of [[420, 800], [1600, 600]]) { await s.size(w, h); await sleep(1200); await s.shot(`size-${w}x${h}`); }
check(!(await msg(s)), 'narrow and wide windows render');
check(s.errors.length === 0, 'console clean', s.errors.slice(0, 3).join(' | '));
s.close();

// ── the failure paths: a message instead of a blank page ──
for (const [what, flags, block, want] of [
  ['no WebGL 2', ['--disable-webgl2'], [], /WebGL 2/],
  ['three.js unreachable', [], ['*cdn.jsdelivr.net*'], /could not load/],
]) {
  const f = await session(flags, block);
  await sleep(3000);
  const m = await msg(f);
  check(want.test(m ?? ''), `${what}: message shown`, m);
  f.close();
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
