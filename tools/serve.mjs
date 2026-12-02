// Local dev server, no dependencies: npm start  (or node tools/serve.mjs [port], default 8000)
// Serves the project folder to this machine only (the folder holds the Quest app's signing key, which is never
// served), never cached, so a reload always gets the latest code. On the Quest: adb reverse tcp:8000 tcp:8000.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { join, extname, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = +process.argv[2] || +process.env.PORT || 8000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8' };

createServer((req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let file = join(root, path);
    // nothing outside the folder, no dotfiles (.git, .claude), nothing of the Quest app build (signing key)
    if (!file.startsWith(root + sep) && file !== root || /\/\.|^\/quest-app\//.test(path)) throw 0;
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    const size = statSync(file).size;
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': size, 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Data Web demo: http://localhost:${port}  (Ctrl+C stops)`));
