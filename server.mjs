// HTTP layer. Node 18+, no packages to install.  API_KEY=demo-key node server.mjs
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import * as p from './payflow.mjs';

const routes = {
  '/v1/routing-numbers/validate': p.validateRouting, '/v1/funding-schedules': p.fundingSchedule,
  '/v1/ach-batches/preview': p.achPreview, '/v1/ach-returns/rates': p.returnRates,
  '/v1/reconciliations': p.reconcile, '/v1/cash-forecasts': p.cashForecast };
const LIMIT = 1_000_000;
const sha = s => createHash('sha256').update(String(s)).digest();

export const makeServer = key => createServer(async (req, res) => {
  const send = (code, body) => { if (!res.headersSent) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); } };
  const fail = (code, c, message) => send(code, { error: { code: c, message } });
  try {
    const fn = Object.hasOwn(routes, req.url.split('?')[0]) && routes[req.url.split('?')[0]];
    if (!fn) return fail(404, 'not_found', 'No such endpoint.');
    if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');
    if (!timingSafeEqual(sha(req.headers['x-api-key'] ?? ''), sha(key))) return fail(401, 'unauthorized', 'Missing or invalid API key.');
    const parts = []; let size = 0;
    for await (const c of req) { if ((size += c.length) > LIMIT) return fail(413, 'too_large', 'Body is over 1 MB.'); parts.push(c); }
    let q; try { q = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return fail(422, 'invalid_request', 'Body is not valid JSON.'); }
    send(200, fn(q));
  } catch (e) {
    if (e instanceof p.Invalid) return fail(422, 'invalid_request', e.message);
    console.error(e); fail(500, 'server_error', 'Something went wrong.');
  }
});

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!process.env.API_KEY) { console.error('Set API_KEY first.'); process.exit(1); }
  const port = Number(process.env.PORT ?? 8787);
  makeServer(process.env.API_KEY).listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`PayFlow on port ${port}`));
}
