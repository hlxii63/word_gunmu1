import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { openStore } from './sqlite-store.mjs';
import { currentSession } from './cloud-functions/_lib/util.js';
import { useStore } from './cloud-functions/_lib/store.js';
import { onRequest } from './cloud-functions/api/[[default]].js';

const file = process.env.WG_DB || join(homedir(), '.word-gunmu', 'community.sqlite');
await mkdir(dirname(file), { recursive: true, mode: 0o700 });
useStore(openStore(file));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    const origin = process.env.WG_ORIGIN || `http://${req.headers.host}`;
    const url = new URL(req.url, origin);
    if (url.origin !== new URL(origin).origin) return res.writeHead(400).end();
    let path = url.pathname;
    if (path.startsWith('/api/')) {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 5 * 1024 * 1024) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const headers = new Headers(req.headers);
      if (!process.env.WG_ORIGIN) headers.set('x-forwarded-for', req.socket.remoteAddress);
      const request = new Request(url, { method: req.method, headers, body: size ? Buffer.concat(chunks) : undefined });
      const response = await onRequest({ request, env: {} });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      return res.end(Buffer.from(await response.arrayBuffer()));
    }
    if (path === '/') path = '/index.html';
    if (/^\/(community|admin|upload|player)\.html$/.test(path) ||
        (path === '/play.html' && (url.searchParams.has('community') || url.searchParams.has('c')))) {
      res.setHeader('Cache-Control', 'private, no-store');
      const session = await currentSession(new Request(url, { headers: req.headers }));
      if (session?.user.status !== 'active') {
        return res.writeHead(303, { Location: '/account.html?next=' + encodeURIComponent(path.slice(1) + url.search) }).end();
      }
    }
    if (path === '/js/community-config.js') return res.writeHead(200, {'Content-Type': types['.js'], 'Cache-Control':'no-store'}).end('window.WGCOMMUNITY = {mode:"account"};');
    if (!/^\/(?:[a-z]+\.html|js\/[\w-]+\.js|css\/[\w-]+\.css|data\/[\w.-]+\.json|[\w-]+\.svg)$/.test(path)) return res.writeHead(404).end();
    const bytes = await readFile(new URL('.' + path, import.meta.url));
    res.writeHead(200, { 'Content-Type': types[extname(path)] + '; charset=utf-8', 'Cache-Control': res.getHeader('Cache-Control') || 'no-cache' }).end(bytes);
  } catch (err) {
    res.writeHead(err.code === 'ENOENT' ? 404 : 500).end();
  }
});
server.listen(Number(process.env.PORT || 8787), process.env.HOST || '127.0.0.1', () => console.log('字格社区已启动，端口', server.address().port));
