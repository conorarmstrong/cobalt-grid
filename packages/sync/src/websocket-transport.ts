import { TransportError, type TransportErrorCode } from './errors.js';
import { HttpTransport, type HttpTransportOptions } from './http-transport.js';
import {
  WEBSOCKET_SUBPROTOCOL,
  type ChangeEvent,
  type ClientPresence,
  type ErrorMessage,
  type Mutation,
  type MutationResult,
  type PresenceList,
  type ResetReply,
  type ServerPresence,
  type SubscribeMessage,
  type ViewportAck,
  type ViewportMessage,
} from './protocol.js';
import type { PushHandlers, PushSubscription, SubscribeContext } from './transport.js';

/** The part of WebSocket this package uses. */
export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export type WebSocketConstructor = new (url: string, protocols?: string | string[]) => WebSocketLike;

export interface WebSocketTransportOptions extends HttpTransportOptions {
  /** Default: globalThis.WebSocket */
  webSocket?: WebSocketConstructor;
  /**
   * A browser WebSocket cannot set headers. Pass a short-lived token here and it goes in
   * the `token` query parameter. Without one, the browser's cookies authenticate the socket.
   */
  token?: string | (() => string);
}

const OPEN = 1;

const CLOSE_CODES: Record<number, { code: TransportErrorCode; fatal: boolean }> = {
  4400: { code: 'bad_request', fatal: true },
  4401: { code: 'unauthorized', fatal: false },
  4403: { code: 'forbidden', fatal: true },
  4404: { code: 'not_found', fatal: true },
  4429: { code: 'rate_limited', fatal: false },
  1011: { code: 'internal', fatal: false },
};

/** Error codes that, with no mutation id, mean the connection or the server and not one request. */
const WHOLE_SOCKET_ERRORS = new Set(['rate_limited', 'internal', 'unavailable', 'unauthorized', 'forbidden']);

interface PendingViewport {
  requestId: string;
  resolve: (a: ViewportAck) => void;
  reject: (e: TransportError) => void;
  timer: unknown;
}

interface PendingMutation {
  resolve: (r: MutationResult) => void;
  reject: (e: TransportError) => void;
  timer: unknown;
}

/**
 * Receives changes, and sends mutations while the socket is open, over a WebSocket.
 * Reads and catch-up use the HTTP binding. A mutation sent while no socket is open
 * goes over HTTP. If the socket closes before a result arrives the call fails with a
 * retryable error, so the client resends the same mutation id.
 */
export class WebSocketTransport extends HttpTransport {
  readonly #WebSocketCtor?: WebSocketConstructor;
  readonly #token?: string | (() => string);
  readonly #mutationTimeoutMs: number;
  #socket: WebSocketLike | null = null;
  #pending = new Map<string, PendingMutation>();
  /** `viewport` messages waiting for their `viewportAck`. The server answers them in the order they were sent. */
  #viewports: PendingViewport[] = [];
  #nextRequestId = 1;

  constructor(options: WebSocketTransportOptions) {
    super(options);
    this.#WebSocketCtor = options.webSocket;
    this.#token = options.token;
    this.#mutationTimeoutMs = options.timeoutMs ?? 30_000;
  }

  subscribe(since: number, handlers: PushHandlers, context: SubscribeContext): PushSubscription {
    const Ctor =
      this.#WebSocketCtor ?? (globalThis as { WebSocket?: WebSocketConstructor }).WebSocket;
    if (!Ctor) throw new Error('WebSocketTransport needs a WebSocket constructor');

    this.#socket?.close(1000);
    const wsBase = this.baseUrl.replace(/^http/i, 'ws');
    let url = `${wsBase}/tables/${encodeURIComponent(this.table)}/socket`;
    const token = typeof this.#token === 'function' ? this.#token() : this.#token;
    if (token) url += `?token=${encodeURIComponent(token)}`;

    const ws = new Ctor(url, WEBSOCKET_SUBPROTOCOL);
    this.#socket = ws;
    let done = false;
    const detach = () => {
      if (this.#socket === ws) {
        this.#socket = null;
        this.#failPending(new TransportError('closed', 'The socket closed'));
        this.#failViewports(new TransportError('closed', 'The socket closed'));
      }
    };

    ws.onopen = () => {
      if (done) return;
      const hello: SubscribeMessage = {
        type: 'subscribe',
        table: this.table,
        clientId: context.clientId,
        since,
      };
      ws.send(JSON.stringify(hello));
      handlers.onOpen?.();
    };
    ws.onmessage = (ev) => {
      if (done || typeof ev.data !== 'string') return;
      let msg: { type?: unknown };
      try {
        msg = JSON.parse(ev.data);
      } catch {
        // A change may be lost, so start again rather than carry on without it
        done = true;
        detach();
        ws.close(1002);
        handlers.onClose(new TransportError('bad_response', 'The server sent a message that is not JSON'));
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      switch (msg.type) {
        case 'change':
          handlers.onChange(msg as ChangeEvent);
          break;
        case 'reset':
          handlers.onReset(msg as ResetReply);
          break;
        case 'presence':
          handlers.onPresence?.(msg as ServerPresence);
          break;
        case 'heartbeat':
          handlers.onHeartbeat((msg as { seq: number }).seq);
          break;
        case 'viewportAck':
          this.#settleViewport((msg as ViewportAck).requestId, (p) => p.resolve(msg as ViewportAck));
          break;
        case 'mutationResult': {
          const r = msg as MutationResult;
          this.#settle(r.mutationId, (p) => p.resolve(r));
          break;
        }
        case 'error': {
          const e = msg as ErrorMessage;
          if (e.mutationId !== undefined) {
            this.#settle(e.mutationId, (p) =>
              p.reject(new TransportError(e.code, e.message, { status: statusFor(e.code) }))
            );
          } else if (!WHOLE_SOCKET_ERRORS.has(e.code) && this.#viewports.length > 0) {
            // An error with no mutation id that is not about the whole socket answers the viewport message it names, or the oldest
            this.#settleViewport(e.requestId, (p) => p.reject(new TransportError(e.code, e.message, { status: statusFor(e.code) })));
          } else if (WHOLE_SOCKET_ERRORS.has(e.code)) {
            // No mutation id: the failure covers every request waiting on this socket. A retryable
            // one makes the client resend the same mutation id, which is safe. Other codes, such as
            // a bad_request about a presence message, say nothing about the mutations, so they stay.
            const err = new TransportError(e.code, e.message, { status: statusFor(e.code) });
            this.#failPending(err);
            this.#failViewports(err);
          }
          break;
        }
        default:
          break;
      }
    };
    ws.onerror = () => {
      // A close event always follows.
    };
    ws.onclose = (ev) => {
      detach();
      if (done) return;
      done = true;
      const mapped = CLOSE_CODES[ev.code];
      handlers.onClose(
        mapped
          ? new TransportError(mapped.code, `The socket closed with code ${ev.code}`, { fatal: mapped.fatal })
          : new TransportError('closed', `The socket closed with code ${ev.code}`)
      );
    };

    return {
      close: () => {
        if (done) return;
        done = true;
        detach();
        ws.close(1000);
      },
    };
  }

  override sendMutation(mutation: Mutation): Promise<MutationResult> {
    const ws = this.#socket;
    if (!ws || ws.readyState !== OPEN) return super.sendMutation(mutation);
    return new Promise<MutationResult>((resolve, reject) => {
      const timer = this.timers.setTimeout(() => {
        this.#settle(mutation.mutationId, (p) => p.reject(new TransportError('timeout', 'Mutation timed out')));
      }, this.#mutationTimeoutMs);
      this.#pending.set(mutation.mutationId, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify(mutation));
      } catch (err) {
        this.#settle(mutation.mutationId, (p) =>
          p.reject(new TransportError('network', err instanceof Error ? err.message : 'Send failed'))
        );
      }
    });
  }

  /** Over the socket when it is open, where the reply is the next `viewportAck`. Otherwise over HTTP. */
  override setViewport(message: ViewportMessage): Promise<ViewportAck> {
    const ws = this.#socket;
    if (!ws || ws.readyState !== OPEN) return super.setViewport(message);
    return new Promise<ViewportAck>((resolve, reject) => {
      const requestId = String(this.#nextRequestId++);
      const entry: PendingViewport = {
        requestId,
        resolve,
        reject,
        timer: this.timers.setTimeout(() => {
          const at = this.#viewports.indexOf(entry);
          if (at >= 0) this.#viewports.splice(at, 1);
          reject(new TransportError('timeout', 'The viewport message timed out'));
        }, this.#mutationTimeoutMs),
      };
      this.#viewports.push(entry);
      try {
        ws.send(JSON.stringify({ ...message, requestId }));
      } catch (err) {
        this.#viewports.splice(this.#viewports.indexOf(entry), 1);
        this.timers.clearTimeout(entry.timer);
        reject(new TransportError('network', err instanceof Error ? err.message : 'Send failed'));
      }
    });
  }

  /** Over the socket when it is open, which has no reply. Otherwise over HTTP. */
  override sendPresence(presence: ClientPresence): Promise<PresenceList | null> {
    const ws = this.#socket;
    if (!ws || ws.readyState !== OPEN) return super.sendPresence(presence);
    try {
      ws.send(JSON.stringify(presence));
      return Promise.resolve(null);
    } catch (err) {
      return Promise.reject(new TransportError('network', err instanceof Error ? err.message : 'Send failed'));
    }
  }

  override close(): void {
    this.#socket?.close(1000);
    this.#socket = null;
    this.#failPending(new TransportError('closed', 'The transport is closed'));
    this.#failViewports(new TransportError('closed', 'The transport is closed'));
    super.close();
  }

  #settle(mutationId: string, fn: (p: PendingMutation) => void): void {
    const p = this.#pending.get(mutationId);
    if (!p) return;
    this.#pending.delete(mutationId);
    this.timers.clearTimeout(p.timer);
    fn(p);
  }

  /** Settles the viewport message with this `requestId`. A reply with none goes to the oldest, as a server without ids replies in order. */
  #settleViewport(requestId: string | undefined, fn: (p: PendingViewport) => void): void {
    const at = requestId === undefined ? 0 : this.#viewports.findIndex((v) => v.requestId === requestId);
    if (at < 0) return;
    const [p] = this.#viewports.splice(at, 1);
    if (!p) return;
    this.timers.clearTimeout(p.timer);
    fn(p);
  }

  #failViewports(error: TransportError): void {
    while (this.#viewports.length > 0) this.#settleViewport(undefined, (p) => p.reject(error));
  }

  #failPending(error: TransportError): void {
    for (const id of Array.from(this.#pending.keys())) this.#settle(id, (p) => p.reject(error));
  }
}

function statusFor(code: string): number | undefined {
  switch (code) {
    case 'bad_request':
    case 'unsupported_version':
      return 400;
    case 'too_large':
      return 413;
    case 'internal':
      return 500;
    case 'unavailable':
      return 503;
    case 'rate_limited':
      return 429;
    case 'unauthorized':
      return 401;
    case 'forbidden':
      return 403;
    default:
      return undefined;
  }
}
