// Forwards a dev copy's mail-server calls to the real server and allows pages on http://localhost.
// Usage: DEV_PROXY_TARGET=https://<mail server> [DEV_PROXY_PORT=8787] node dev-proxy.mjs
import http from 'node:http';
import https from 'node:https';

const target = new URL(process.env.DEV_PROXY_TARGET ?? '');
const port = Number(process.env.DEV_PROXY_PORT ?? 8787);
const ALLOWED_ORIGIN = /^http:\/\/localhost(:[0-9]+)?$/;
const agent = new https.Agent({ keepAlive: true });

function withCors(headers, origin) {
  const out = { ...headers };
  delete out['access-control-allow-origin'];
  if (origin && ALLOWED_ORIGIN.test(origin)) out['access-control-allow-origin'] = origin;
  out.vary = out.vary ? `${out.vary}, Origin` : 'Origin';

  return out;
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  const headers = { ...req.headers, host: target.host };
  const upstream = https.request(
    { host: target.hostname, port: target.port || 443, method: req.method, path: req.url, headers, agent },
    (up) => {
      // Piped without buffering, so the event stream's pings arrive as they are sent.
      res.writeHead(up.statusCode, withCors(up.headers, origin));
      up.pipe(res);
    },
  );

  upstream.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, withCors({ 'content-type': 'text/plain' }, origin));
    res.end(`dev-proxy: ${err.message}\n`);
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
});

// Loopback only: the proxy must not be reachable from the network.
server.listen(port, '127.0.0.1', () => console.log(`dev-proxy: http://localhost:${port} -> ${target.origin}`));
