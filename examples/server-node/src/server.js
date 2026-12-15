// HTTP, SSE and WebSocket bindings. Plain node:http and ws. No framework.

import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { RequestError, badRequest, errorBody, notFound, tooLarge } from './errors.js';
import { RateLimiter, StreamTokens } from './limits.js';
import { ANONYMOUS, toUser } from './policy.js';
import { PresenceHub, checkCell } from './presence.js';
import { Store } from './store.js';
import { conformanceTable, ordersTable, ticketsTable } from './tables.js';
import { isProtocolInt } from './values.js';

const DEFAULT_MAX_BODY = 1024 * 1024;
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
 * @param {string|null} [options.corsOrigin] Value of Access-Control-Allow-Origin, and the other site allowed to open a WebSocket. Default '*', or null when `authenticate` is set. null turns CORS off.
 * @param {(req, url: URL) => object|boolean|null|Promise<object|boolean|null>} [options.authenticate]
 *        Called for every API request, SSE and WebSocket included. Return the user, an object with at least an `id`,
 *        or a falsy value for 401. `true` is allowed and means an anonymous user. Default: open.
 *        When set, POST /tokens issues single-use stream tokens, and a valid `token` query parameter is accepted on SSE and WebSocket paths.
 * @param {{table?: Function, row?: Function, column?: Function}} [options.authorise]
 *        Per table, row and column hooks for read and write. See policy.js. Default: allow everything.
 * @param {{max: number, windowMs: number}|null} [options.rateLimit]
 *        Requests allowed per user, per client id and per address for failed sign-ins in each window. Default: off.
 * @param {number} [options.maxBodyBytes]  Largest request body and WebSocket frame. Default 1 MiB.
 * @param {number} [options.streamTokenTtlMs] Life of a stream token. Default and ceiling 60000.
 * @param {number} [options.presenceTtlMs] Life of a presence entry after it was last received. Default 30000.
 */
export function createServer(options = {}) {
  const {
    dbPath = ':memory:',
    databaseUrl,
    conformance = false,
    publicDir: publicDirOption = DEFAULT_PUBLIC_DIR,
    heartbeatMs = 20000,
    historyKeep,
    authenticate = null,
    // Open to any site only while the server is open to anyone
    corsOrigin = authenticate ? null : '*',
    authorise,
    rateLimit = null,
    maxBodyBytes = DEFAULT_MAX_BODY,
    streamTokenTtlMs = 60000,
    presenceTtlMs,
    log = (...args) => console.error(...args),
  } = options;

  const publicDir = resolve(publicDirOption);
  const tables = [ordersTable, ticketsTable];
  if (conformance) tables.push(conformanceTable);
  const store = new Store({ path: dbPath, databaseUrl, tables, historyKeep, authorise });
  const limiter = rateLimit ? new RateLimiter(rateLimit) : null;
  const streamTokens = new StreamTokens({ ttlMs: streamTokenTtlMs });
  const closers = new Set();
  const presence = new PresenceHub({ ttlMs: presenceTtlMs });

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
      sendJson(res, err.status, errorBody(err.code, err.message), err.retryAfter ? { ...extra, 'Retry-After': String(err.retryAfter) } : extra);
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
    if (declared > maxBodyBytes) {
      req.resume();
      throw tooLarge(`request body is over ${maxBodyBytes} bytes`);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBodyBytes) throw tooLarge(`request body is over ${maxBodyBytes} bytes`);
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

  const rateLimited = (seconds) => Object.assign(new RequestError('rate_limited', `too many requests; retry after ${seconds} seconds`), { retryAfter: seconds });

  // Who is calling? A stream token is tried first on SSE and WebSocket paths. Then the authenticate hook.
  // Failed sign-ins are counted per address, and every request is counted per user.
  async function whoIs(req, url, stream) {
    const address = `address:${req.socket.remoteAddress}`;
    let wait = limiter?.blocked(address);
    if (wait) throw rateLimited(wait);
    let user = ANONYMOUS;
    if (authenticate) {
      const token = stream ? url.searchParams.get('token') : null;
      user = (token && streamTokens.redeem(token)) || toUser(await authenticate(req, url));
      if (!user) {
        limiter?.take(address);
        throw new RequestError('unauthorized', 'credentials are missing or not valid');
      }
    }
    wait = limiter?.take(authenticate ? `user:${user.id}` : address);
    if (wait) throw rateLimited(wait);
    return user;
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

  // The client id on a changes or events request. Without one, nothing is narrowed to a viewport.
  function optionalClientId(url) {
    const id = url.searchParams.get('clientId');
    if (id === null) return undefined;
    if (!ID_PATTERN.test(id)) throw badRequest('clientId is not valid');
    return id;
  }

  // Send every event after `last`, calling send for each. Returns the new last seq, or null after a reset.
  async function drain(t, acc, last, sendEvent, sendReset, clientId) {
    let cursor = last;
    for (;;) {
      const r = await store.changesSince(t, cursor, store.limits.maxChanges, acc, clientId);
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


  // Presence. Entries for a row or column the caller may not read are left out of what the caller gets.
  function presenceBody(t, body) {
    if (body.type !== 'presence') throw badRequest('type must be presence');
    if (body.table !== t.name) throw badRequest('table in the body does not match the path');
    if (typeof body.clientId !== 'string' || !ID_PATTERN.test(body.clientId)) throw badRequest('clientId is missing or not valid');
    const c = body.cell;
    if (c !== null && !(isObject(c) && typeof c.key === 'string' && typeof c.column === 'string' && t.byKey.has(c.column))) {
      throw badRequest('cell must be null or an object with a key and a known column');
    }
    checkCell(c);
    return body;
  }

  async function mayShow(t, acc, msg) {
    if (msg.cell === null) return true;
    if (!acc.view.byKey.has(msg.cell.column)) return false;
    if (!acc.rowRules) return true;
    const row = await store.getRow(store.db, t, msg.cell.key);
    return row !== null && acc.canRead(row.values);
  }

  async function presenceList(t, acc, clientId) {
    const entries = [];
    for (const msg of presence.list(t.name, clientId)) if (await mayShow(t, acc, msg)) entries.push(msg);
    return { type: 'presenceList', table: t.name, entries };
  }

  // Send each accepted presence message for table t to `send`, for a caller with access acc.
  function onPresence(t, acc, clientId, send) {
    // Checks run one after another, so a leave never overtakes the move before it.
    let queue = Promise.resolve();
    return presence.subscribe((msg) => {
      if (msg.table !== t.name || msg.clientId === clientId) return;
      queue = queue.then(async () => {
        try {
          if (await mayShow(t, acc, msg)) send(msg);
        } catch (err) {
          log('internal error', err);
        }
      });
    });
  }

  // Routes

  async function handleChanges(req, res, url, t, acc) {
    const since = intParam(url, 'since');
    const wait = Math.min(intParam(url, 'wait', { fallback: 0 }), store.limits.maxWait);
    const limit = Math.min(intParam(url, 'limit', { min: 1, fallback: store.limits.maxChanges }), store.limits.maxChanges);
    const clientId = optionalClientId(url);
    const first = await store.changesSince(t, since, limit, acc, clientId);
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
      const r = await store.changesSince(t, since, limit, acc, clientId);
      if (r.type === 'reset' || r.events.length > 0) finish(r);
    });
    const off = store.onChange((name) => name === t.name && check());
    closers.add(abort);
    timer = setTimeout(async () => {
      try {
        if (!done) finish(await store.changesSince(t, since, limit, acc, clientId));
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

  function handleSse(req, res, url, t, acc) {
    const lastId = req.headers['last-event-id'];
    let since;
    if (lastId !== undefined) {
      since = /^\d{1,16}$/.test(lastId) ? Number(lastId) : NaN;
      if (!isProtocolInt(since)) throw badRequest('Last-Event-ID must be an integer');
    } else {
      since = intParam(url, 'since');
    }
    const clientId = optionalClientId(url);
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
      offPresence();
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
        acc,
        last,
        (e) => write('change', e, e.seq),
        (r) => {
          write('reset', r);
          stop();
          res.end();
        },
        clientId,
      );
    });
    const off = store.onChange((name) => name === t.name && pump());
    // The stream does not know its client id, so the client drops its own entries.
    const offPresence = onPresence(t, acc, null, (msg) => write('presence', msg));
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
    const isStream = segs[0] === 'tables' && (segs[2] === 'events' || segs[2] === 'socket');
    const user = await whoIs(req, url, isStream);
    const proto = req.headers['cobalt-protocol'];
    if (!isStream && proto !== undefined && proto !== '1') {
      throw new RequestError('unsupported_version', 'this server speaks protocol version 1');
    }

    if (segs[0] === 'tokens') {
      if (!authenticate || segs.length !== 1) throw notFound('not found');
      checkMethod(req, ['POST']);
      req.resume();
      sendJson(res, 200, { type: 'streamToken', ...streamTokens.issue(user) });
      return;
    }

    if (segs[0] === 'conformance') {
      if (!conformance || segs.length !== 2 || segs[1] !== 'reset') throw notFound('not found');
      checkMethod(req, ['POST']);
      req.resume();
      const t = store.getTable(conformanceTable.name);
      presence.clearTable(t.name);
      sendJson(res, 200, { type: 'resetDone', table: t.name, seq: await store.resetFixture(t) });
      return;
    }

    if (segs[0] !== 'tables' || segs.length < 2 || segs.length > 3) throw notFound('not found');
    const t = store.getTable(segs[1]);
    const action = segs[2];
    const acc = store.accessFor(t, user);
    if (action !== 'mutations' && !acc.mayUseTable('read')) throw new RequestError('forbidden', 'you may not use this table');

    if (action === undefined) {
      checkMethod(req, ['GET']);
      sendJson(res, 200, await store.tableInfo(t, acc));
    } else if (action === 'blocks') {
      checkMethod(req, ['POST']);
      const body = await readJson(req);
      if (body.type !== 'blockRequest') throw badRequest('type must be blockRequest');
      if (body.table !== t.name) throw badRequest('table in the body does not match the path');
      sendJson(res, 200, await store.blocks(t, body, acc));
    } else if (action === 'mutations') {
      checkMethod(req, ['POST']);
      const body = await readJson(req);
      const wait = typeof body.clientId === 'string' ? limiter?.take(`client:${user.id}:${body.clientId}`) : 0;
      if (wait) throw rateLimited(wait);
      sendJson(res, 200, (await store.mutate(t, body, acc)).result);
    } else if (action === 'changes') {
      checkMethod(req, ['GET']);
      await handleChanges(req, res, url, t, acc);
    } else if (action === 'events') {
      checkMethod(req, ['GET']);
      handleSse(req, res, url, t, acc);
    } else if (action === 'viewport') {
      checkMethod(req, ['POST']);
      const body = await readJson(req);
      if (body.type !== 'viewport') throw badRequest('type must be viewport');
      if (body.table !== t.name) throw badRequest('table in the body does not match the path');
      if (typeof body.clientId !== 'string' || !ID_PATTERN.test(body.clientId)) throw badRequest('clientId is required and must be a valid client id');
      const w = body.window;
      if (w !== null && !isObject(w)) throw badRequest('window must be an object or null');
      sendJson(res, 200, await store.setViewport(t, body.clientId, w, acc));
    } else if (action === 'presence') {
      checkMethod(req, ['GET', 'POST']);
      if (req.method === 'GET') {
        const clientId = url.searchParams.get('clientId');
        if (clientId === null || !ID_PATTERN.test(clientId)) throw badRequest('clientId is required and must be a valid client id');
        sendJson(res, 200, await presenceList(t, acc, clientId));
      } else {
        const body = presenceBody(t, await readJson(req));
        presence.set(t.name, user, body);
        sendJson(res, 200, await presenceList(t, acc, body.clientId));
      }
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
      if (segs[0] === 'tables' || segs[0] === 'conformance' || segs[0] === 'tokens') {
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
    maxPayload: maxBodyBytes,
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
    // A browser sends cookies with a socket opened from any site, so check which site it was
    const origin = req.headers.origin;
    const sameSite = () => {
      try {
        return new URL(origin).host === req.headers.host;
      } catch {
        return false;
      }
    };
    if (origin && corsOrigin !== '*' && origin !== corsOrigin && !sameSite()) {
      refuseUpgrade(socket, 403, 'forbidden', 'this site may not open a socket');
      return;
    }
    const offered = String(req.headers['sec-websocket-protocol'] ?? '').split(',').map((s) => s.trim());
    if (!offered.includes(SUBPROTOCOL)) {
      refuseUpgrade(socket, 400, 'bad_request', `offer the ${SUBPROTOCOL} subprotocol`);
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      // A slow authenticate must not lose the first frames. They are read once the handlers are set.
      ws.pause();
      whoIs(req, url, true).then(
        (user) => {
          if (!store.tables.has(segs[1])) {
            ws.resume();
            ws.close(4404, 'unknown table');
            return;
          }
          const t = store.getTable(segs[1]);
          const acc = store.accessFor(t, user);
          if (!acc.mayUseTable('read')) {
            ws.resume();
            ws.close(4403, 'forbidden');
          } else handleSocket(ws, t, acc, `address:${req.socket.remoteAddress}`);
        },
        (err) => {
          ws.resume();
          if (err instanceof RequestError) ws.close(err.code === 'rate_limited' ? 4429 : 4401, err.code);
          else {
            log('internal error', err);
            ws.close(1011, 'internal');
          }
        },
      );
    });
  });

  function handleSocket(ws, t, acc, address) {
    let last = null;
    let clientId;
    const send = (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
    const pump = oneAtATime(async () => {
      if (last === null) return;
      last = await drain(t, acc, last, send, send, clientId);
    });
    const off = store.onChange((name) => name === t.name && pump());
    let offPresence = () => {};
    const beat = setInterval(() => {
      store.state(t.name).then(
        (st) => send({ type: 'heartbeat', seq: st.seq }),
        (err) => log('internal error', err),
      );
    }, heartbeatMs);
    const stop = () => {
      clearInterval(beat);
      off();
      offPresence();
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
    ws.resume();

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
        clientId = msg.clientId;
        offPresence();
        offPresence = onPresence(t, acc, msg.clientId, send);
        pump();
      } else if (msg.type === 'presence') {
        try {
          presenceBody(t, msg);
        } catch {
          ws.close(4400, 'bad presence');
          return;
        }
        // Presence is lossy, so a caller over the limit is ignored rather than answered.
        if (limiter?.take(authenticate ? `user:${acc.user.id}` : address)) return;
        presence.set(t.name, acc.user, msg);
      } else if (msg.type === 'viewport') {
        // The same as POST /viewport. The reply, or an error without a mutation id, is sent back in order.
        // A requestId of up to 64 characters is repeated in the reply, so the client can match it.
        const requestId = typeof msg.requestId === 'string' && msg.requestId.length <= 64 ? msg.requestId : undefined;
        try {
          if (msg.table !== t.name) throw badRequest('table in the message does not match the socket');
          if (typeof msg.clientId !== 'string' || !ID_PATTERN.test(msg.clientId)) throw badRequest('clientId is required and must be a valid client id');
          if (msg.window !== null && !isObject(msg.window)) throw badRequest('window must be an object or null');
          const wait = limiter?.take(authenticate ? `user:${acc.user.id}` : address);
          if (wait) throw rateLimited(wait);
          const ack = await store.setViewport(t, msg.clientId, msg.window, acc);
          send(requestId === undefined ? ack : { ...ack, requestId });
        } catch (err) {
          if (err instanceof RequestError) send(errorBody(err.code, err.message, undefined, requestId));
          else {
            log('internal error', err);
            send(errorBody('internal', 'internal error', undefined, requestId));
          }
        }
      } else if (msg.type === 'mutation') {
        const mutationId = typeof msg.mutationId === 'string' ? msg.mutationId : undefined;
        try {
          const wait = limiter && (limiter.take(authenticate ? `user:${acc.user.id}` : address) || (typeof msg.clientId === 'string' && limiter.take(`client:${acc.user.id}:${msg.clientId}`)));
          if (wait) throw rateLimited(wait);
          send((await store.mutate(t, msg, acc)).result);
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
