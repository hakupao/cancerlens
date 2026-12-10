/**
 * A plain static file server for the exported site in out/, used by the end-to-end tests.
 * It has no rewrite and no single-page fallback: a URL is served only if the file exists.
 *   /a/b/       -> out/a/b/index.html
 *   /a/b.js     -> out/a/b.js
 *   /a/b        -> 301 to /a/b/ when out/a/b/ is a directory (what any static host does)
 *   anything else -> out/404.html with status 404
 * As on Cloudflare (cloudflare.config.ts), the rewrites of out/_redirects (a path, a path,
 * status 200; public/_redirects) are applied first, and the rule files themselves are not served.
 * Responses are gzip-compressed when the client accepts it, so transfer sizes are realistic.
 *
 * Usage: node e2e/static-server.ts <dir> <port>
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { createGzip } from 'node:zlib';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.txt', '.svg', '.map']);

/** The rewrites of a `_redirects` file: `source destination 200` lines, exact paths. */
function rewrites(root: string): Map<string, string> {
  const file = join(root, '_redirects');
  if (!existsSync(file)) return new Map();
  return new Map(
    readFileSync(file, 'utf8')
      .split('\n')
      .map((l) => l.trim().split(/\s+/))
      .filter((f) => f.length === 3 && f[2] === '200' && !f[0]!.startsWith('#'))
      .map((f) => [f[0]!, f[1]!]),
  );
}
/** Files the host reads as its configuration, never served. */
const RULE_FILES = new Set(['/_redirects', '/_headers', '/.assetsignore']);

export function serve(dir: string, port: number): Server {
  const root = resolve(dir);
  const rewrite = rewrites(root);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      path = '/__bad__';
    }
    path = rewrite.get(path) ?? path;
    const file = normalize(join(root, path));
    const send = (f: string, status: number) => {
      const ext = extname(f);
      const headers: Record<string, string> = {
        'content-type': TYPES[ext] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      };
      const gzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
      if (gzip) headers['content-encoding'] = 'gzip';
      else headers['content-length'] = String(statSync(f).size);
      res.writeHead(status, headers);
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(f);
      if (gzip) stream.pipe(createGzip()).pipe(res);
      else stream.pipe(res);
    };
    if (!file.startsWith(root) || RULE_FILES.has(path)) return send(join(root, '404.html'), 404);
    if (path.endsWith('/')) {
      const index = join(file, 'index.html');
      return existsSync(index) ? send(index, 200) : send(join(root, '404.html'), 404);
    }
    if (existsSync(file) && statSync(file).isFile()) return send(file, 200);
    if (existsSync(file) && statSync(file).isDirectory()) {
      res.writeHead(301, { location: `${url.pathname}/${url.search}` });
      return res.end();
    }
    return send(join(root, '404.html'), 404);
  });
  server.listen(port, '127.0.0.1');
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir = 'out', port = '4173'] = process.argv.slice(2);
  serve(dir, Number(port));
  console.log(`static-server: ${resolve(dir)} on http://127.0.0.1:${port}`);
}
