// HTTP, SSE and WebSocket bindings. Plain node:http and ws. No framework.

import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { RequestError, badRequest, errorBody, notFound, tooLarge } from './errors.js';
import { Store } from './store.js';
import { conformanceTable, ordersTable } from './tables.js';
import { isProtocolInt } from './values.js';

const MAX_BODY = 1024 * 1024;
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const SUBPROTOCOL = 'cobalt-grid.v1';
// The built demo page. Run `npm run demo:build` to make it.
const DEFAULT_PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'demo', 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Build the server. It does not listen until you call listen().
 *
 * @param {object} [options]
 * @param {string} [options.dbPath]        SQLite file. Default ':memory:'.
 * @param {string} [options.databaseUrl]   PostgreSQL connection string. When set, Postgres is used and dbPath is ignored.
 * @param {boolean} [options.conformance]  Add the cg_conformance table and POST /conformance/reset. Test servers only.
 * @param {string} [options.publicDir]     Folder of static files served at /. Default: the built demo page in demo/dist.
 * @param {number} [options.heartbeatMs]   Heartbeat interval for SSE and WebSocket. Default 20000.
 * @param {number} [options.historyKeep]   Change events kept per table. Default 5000.
 * @param {string|null} [options.corsOrigin] Value of Access-Control-Allow-Origin. Default '*'. null turns CORS off.
 * @param {(req, url: URL) => boolean|Promise<boolean>} [options.authenticate]
 *        Called for every API request, SSE and WebSocket included. Return false for 401. Default: open.
 */
export function createServer(options = {}) {
  const {
    dbPath = ':memory:',
    databaseUrl,
    conformance = false,
    publicDir: publicDirOption = DEFAULT_PUBLIC_DIR,
    heartbeatMs = 20000,
    historyKeep,
    corsOrigin = '*',
    authenticate = null,
    log = (...args) => console.error(...args),
  } = options;

  const publicDir = resolve(publicDirOption);
  const tables = [ordersTable];
  if (conformance) tables.push(conformanceTable);
  const store = new Store({ path: dbPath, databaseUrl, tables, historyKeep });
  const closers = new Set();

  const baseHeaders = {};
  if (corsOrigin) {
    baseHeaders['Access-Control-Allow-Origin'] = corsOrigin;
    baseHeaders['Access-Control-Expose-Headers'] = 'Retry-After';
  }

  function sendJson(res, status, body, extra = {}) {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      ...baseHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(text),
      ...extra,
    });
    res.end(text);
  }

  function sendError(res, err, extra) {
    if (err instanceof RequestError) {
      sendJson(res, err.status, errorBody(err.code, err.message), extra);
      return;
    }
    log('internal error', err);
    sendJson(res, 500, errorBody('internal', 'internal error'), extra);
  }

  async function readJson(req) {
    const type = req.headers['content-type'];
    const [mime, ...params] = (type ?? '').split(';').map((s) => s.trim());
    const charsetOk = params.every((p) => /^charset="?utf-8"?$/i.test(p));
    if (mime.toLowerCase() !== 'application/json' || !charsetOk) {
      req.resume();
      throw new RequestError('bad_request', 'Content-Type must be application/json', 415);
    }
    const declared = Number(req.headers['content-length']);
    if (declared > MAX_BODY) {
      req.resume();
      throw tooLarge('request body is over 1 MiB');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw tooLarge('request body is over 1 MiB');
      chunks.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw badRequest('the body is not valid JSON');
    }
    if (!isObject(body)) throw badRequest('the body must be a JSON object');
    return body;
  }

  function checkMethod(req, allowed) {
    if (!allowed.includes(req.method)) {
      throw Object.assign(new RequestError('bad_request', `use ${allowed.join(' or ')} here`, 405), { allow: allowed.join(', ') });
    }
  }

  function intParam(url, name, { min = 0, fallback } = {}) {
    const raw = url.searchParams.get(name);
    if (raw === null) {
      if (fallback === undefined) throw badRequest(`${name} is required`);
      return fallback;
    }
    const n = /^\d{1,16}$/.test(raw) ? Number(raw) : NaN;
    if (!isProtocolInt(n) || n < min) throw badRequest(`${name} must be an integer from ${min}`);
    return n;
  }

  // Send every event after `last`, calling send for each. Returns the new last seq, or null after a reset.
  async function drain(t, last, sendEvent, sendReset) {
    let cursor = last;
    for (;;) {
      const r = await store.changesSince(t, cursor, store.limits.maxChanges);
      if (r.type === 'reset') {
        sendReset(r);
        return null;
      }
      for (const e of r.events) sendEvent(e);
      cursor = r.seq;
      if (!r.hasMore) return cursor;
    }
  }

  // Run fn one at a time. A call made while it runs makes it run once more, so no wake-up is lost
  // and two drains never overlap.
  function oneAtATime(fn) {
    let busy = false;
    let again = false;
    return async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        do {
          again = false;
          await fn();
        } while (again);
      } catch (err) {
        log('internal error', err);
      } finally {
        busy = false;
      }
    };
  }

  // Routes

  async function handleChanges(req, res, url, t) {
    const since = intParam(url, 'since');
    const wait = Math.min(intParam(url, 'wait', { fallback: 0 }), store.limits.maxWait);
    const limit = Math.min(intParam(url, 'limit', { min: 1, fallback: store.limits.maxChanges }), store.limits.maxChanges);
    const first = await store.changesSince(t, since, limit);
    if (first.type === 'reset' || first.events.length > 0 || wait === 0) {
      sendJson(res, 200, first);
      return;
    }
    let timer;
    let done = false;
    const abort = () => {
      done = true;
      clearTimeout(timer);
      off();
      closers.delete(abort);
    };
    const finish = (body) => {
      if (done) return;
      abort();
      sendJson(res, 200, body);
    };
    const check = oneAtATime(async () => {
      if (done) return;
      const r = await store.changesSince(t, since, limit);
      if (r.type === 'reset' || r.events.length > 0) finish(r);
    });
    const off = store.onChange((name) => name === t.name && check());
    closers.add(abort);
    timer = setTimeout(async () => {
      try {
        if (!done) finish(await store.changesSince(t, since, limit));
      } catch (err) {
        if (!done) {
          abort();
          sendError(res, err);
        }
      }
    }, wait * 1000);
    res.on('close', abort);
    // A change may have landed while the first read ran.
    check();
  }

  function handleSse(req, res, url, t) {
    const lastId = req.headers['last-event-id'];
    let since;
    if (lastId !== undefined) {
      since = /^\d{1,16}$/.test(lastId) ? Number(lastId) : NaN;
      if (!isProtocolInt(since)) throw badRequest('Last-Event-ID must be an integer');
    } else {
      since = intParam(url, 'since');
    }
    res.writeHead(200, {
      ...baseHeaders,
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    let last = since;
    const write = (event, data, id) => res.write(`event: ${event}\n${id === undefined ? '' : `id: ${id}\n`}data: ${JSON.stringify(data)}\n\n`);
    const stop = () => {
      clearInterval(beat);
      off();
      closers.delete(closer);
    };
    const closer = () => {
      stop();
      res.end();
    };
    const pump = oneAtATime(async () => {
      if (last === null) return;
      last = await drain(
        t,
        last,
        (e) => write('change', e, e.seq),
        (r) => {
          write('reset', r);
          stop();
          res.end();
        },
      );
    });
    const off = store.onChange((name) => name === t.name && pump());
    const beat = setInterval(() => {
      store.state(t.name).then(
        (st) => write('heartbeat', { type: 'heartbeat', seq: st.seq }),
        (err) => log('internal error', err),
      );
    }, heartbeatMs);
    closers.add(closer);
    res.on('close', stop);
    pump();
  }

  async function handleApi(req, res, url, segs) {
    if (authenticate && !(await authenticate(req, url))) {
      throw new RequestError('unauthorized', 'credentials are missing or not valid');
    }
    const isStream = segs[0] === 'tables' && (segs[2] === 'events' || segs[2] === 'socket');
    const proto = req.headers['cobalt-protocol'];
    if (!isStream && proto !== undefined && proto !== '1') {
      throw new RequestError('unsupported_version', 'this server speaks protocol version 1');
    }

    if (segs[0] === 'conformance') {
      if (!conformance || segs.length !== 2 || segs[1] !== 'reset') throw notFound('not found');
      checkMethod(req, ['POST']);
      req.resume();
      const t = store.getTable(conformanceTable.name);
      sendJson(res, 200, { type: 'resetDone', table: t.name, seq: await store.resetFixture(t) });
      return;
    }

    if (segs[0] !== 'tables' || segs.length < 2 || segs.length > 3) throw notFound('not found');
    const t = store.getTable(segs[1]);
    const action = segs[2];

    if (action === undefined) {
      checkMethod(req, ['GET']);
      sendJson(res, 200, await store.tableInfo(t));
    } else if (action === 'blocks') {
      checkMethod(req, ['POST']);
      const body = await readJson(req);
      if (body.type !== 'blockRequest') throw badRequest('type must be blockRequest');
      if (body.table !== t.name) throw badRequest('table in the body does not match the path');
      sendJson(res, 200, await store.blocks(t, body));
    } else if (action === 'mutations') {
      checkMethod(req, ['POST']);
      const body = await readJson(req);
      sendJson(res, 200, (await store.mutate(t, body)).result);
    } else if (action === 'changes') {
      checkMethod(req, ['GET']);
      await handleChanges(req, res, url, t);
    } else if (action === 'events') {
      checkMethod(req, ['GET']);
      handleSse(req, res, url, t);
    } else if (action === 'socket') {
      checkMethod(req, ['GET']);
      throw badRequest('this path needs a WebSocket upgrade');
    } else {
      throw notFound('not found');
    }
  }

  async function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    let rel;
    try {
      rel = normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    } catch {
      rel = '';
    }
    const file = join(publicDir, rel);
    if (!rel || !file.startsWith(publicDir + sep)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(pathname === '/' ? 'The demo page is not built. Run npm run demo:build.' : 'Not found');
    }
  }

  const server = createHttpServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const segs = url.pathname.split('/').filter(Boolean);
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          ...baseHeaders,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Cobalt-Protocol, Content-Type, Authorization',
          'Access-Control-Max-Age': '600',
        });
        res.end();
        return;
      }
      if (segs[0] === 'tables' || segs[0] === 'conformance') {
        await handleApi(req, res, url, segs);
      } else {
        await serveStatic(req, res, url.pathname);
      }
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      sendError(res, err, err.allow ? { Allow: err.allow } : {});
    }
  });

  // WebSocket

  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => (protocols.has(SUBPROTOCOL) ? SUBPROTOCOL : false),
  });

  function refuseUpgrade(socket, status, code, message) {
    const body = JSON.stringify(errorBody(code, message));
    socket.end(
      `HTTP/1.1 ${status} ${status === 404 ? 'Not Found' : 'Bad Request'}\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
    );
  }

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    const segs = url.pathname.split('/').filter(Boolean);
    if (segs.length !== 3 || segs[0] !== 'tables' || segs[2] !== 'socket') {
      refuseUpgrade(socket, 404, 'not_found', 'not found');
      return;
    }
    const offered = String(req.headers['sec-websocket-protocol'] ?? '').split(',').map((s) => s.trim());
    if (!offered.includes(SUBPROTOCOL)) {
      refuseUpgrade(socket, 400, 'bad_request', `offer the ${SUBPROTOCOL} subprotocol`);
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      Promise.resolve(authenticate ? authenticate(req, url) : true).then(
        (ok) => {
          if (!ok) ws.close(4401, 'unauthorized');
          else if (!store.tables.has(segs[1])) ws.close(4404, 'unknown table');
          else handleSocket(ws, store.getTable(segs[1]));
        },
        () => ws.close(1011, 'internal'),
      );
    });
  });

  function handleSocket(ws, t) {
    let last = null;
    const send = (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
    const pump = oneAtATime(async () => {
      if (last === null) return;
      last = await drain(t, last, send, send);
    });
    const off = store.onChange((name) => name === t.name && pump());
    const beat = setInterval(() => {
      store.state(t.name).then(
        (st) => send({ type: 'heartbeat', seq: st.seq }),
        (err) => log('internal error', err),
      );
    }, heartbeatMs);
    const stop = () => {
      clearInterval(beat);
      off();
      closers.delete(closer);
    };
    const closer = () => {
      stop();
      ws.terminate();
    };
    closers.add(closer);
    ws.on('close', stop);
    ws.on('error', stop);

    // Messages are handled in arrival order, so a reply never overtakes an earlier one.
    let inbox = Promise.resolve();
    ws.on('message', (data, isBinary) => {
      inbox = inbox.then(() => onMessage(data, isBinary)).catch((err) => log('internal error', err));
    });

    async function onMessage(data, isBinary) {
      let msg;
      try {
        if (isBinary) throw new Error('binary');
        msg = JSON.parse(data.toString('utf8'));
      } catch {
        ws.close(4400, 'frames are JSON text');
        return;
      }
      if (!isObject(msg) || typeof msg.type !== 'string') {
        ws.close(4400, 'missing type');
        return;
      }
      if (msg.type === 'subscribe') {
        if (msg.table !== t.name || typeof msg.clientId !== 'string' || !ID_PATTERN.test(msg.clientId) || !isProtocolInt(msg.since)) {
          ws.close(4400, 'bad subscribe');
          return;
        }
        last = msg.since;
        pump();
      } else if (msg.type === 'mutation') {
        const mutationId = typeof msg.mutationId === 'string' ? msg.mutationId : undefined;
        try {
          send((await store.mutate(t, msg)).result);
        } catch (err) {
          if (err instanceof RequestError) send(errorBody(err.code, err.message, mutationId));
          else {
            log('internal error', err);
            send(errorBody('internal', 'internal error', mutationId));
          }
        }
      } else {
        ws.close(4400, 'unknown type');
      }
    }
  }

  return {
    server,
    store,
    async listen(port = 0, host = '127.0.0.1') {
      await store.init();
      return new Promise((resolve) => {
        server.listen(port, host, () => resolve(server.address().port));
      });
    },
    close() {
      for (const fn of [...closers]) fn();
      return new Promise((resolve) => {
        wss.close();
        server.close(() => {
          store.close().then(resolve, resolve);
        });
        server.closeAllConnections();
      });
    },
  };
}
