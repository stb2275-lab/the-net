// Serves the exported web build with a single-page fallback, for the end-to-end run.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
export function serve(dir, port) {
  const srv = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(dir, path);
    try { if (!(await stat(file)).isFile()) throw 0; } catch { file = join(dir, 'index.html'); }
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  });
  return new Promise(r => srv.listen(port, () => r(srv)));
}
