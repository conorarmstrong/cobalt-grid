import { TransportError } from './errors.js';
import { HttpTransport, type HttpTransportOptions } from './http-transport.js';
import type { ChangeEvent, Heartbeat, ResetReply, ServerPresence } from './protocol.js';
import type { PushHandlers, PushSubscription, SubscribeContext } from './transport.js';

/** The part of EventSource this package uses. */
export interface EventSourceLike {
  onopen: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  addEventListener(type: string, listener: (ev: { data: string }) => void): void;
  close(): void;
}

export type EventSourceConstructor = new (url: string) => EventSourceLike;

export interface SseTransportOptions extends HttpTransportOptions {
  /** Default: globalThis.EventSource */
  eventSource?: EventSourceConstructor;
  /**
   * EventSource cannot set headers. Pass a short-lived token here and it goes in the
   * `token` query parameter. Without one, the browser's cookies authenticate the stream.
   */
  token?: string | (() => string);
}

/**
 * Receives changes over Server-Sent Events. Reads, mutations and catch-up use the HTTP
 * binding. A new EventSource is opened for each connection so the browser never replays
 * a stale Last-Event-ID: the client always resumes from its own last applied seq.
 */
export class SseTransport extends HttpTransport {
  readonly #EventSourceCtor?: EventSourceConstructor;
  readonly #token?: string | (() => string);
  readonly #open = new Set<PushSubscription>();

  constructor(options: SseTransportOptions) {
    super(options);
    this.#EventSourceCtor = options.eventSource;
    this.#token = options.token;
  }

  subscribe(since: number, handlers: PushHandlers, context?: SubscribeContext): PushSubscription {
    const Ctor =
      this.#EventSourceCtor ??
      (globalThis as { EventSource?: EventSourceConstructor }).EventSource;
    if (!Ctor) throw new Error('SseTransport needs an EventSource constructor');

    let url = `${this.tableUrl}/events?since=${since}`;
    const token = typeof this.#token === 'function' ? this.#token() : this.#token;
    if (token) url += `&token=${encodeURIComponent(token)}`;
    if (context?.clientId && context.viewport !== false) url += `&clientId=${encodeURIComponent(context.clientId)}`;

    const es = new Ctor(url);
    let done = false;
    const finish = (error?: TransportError) => {
      if (done) return;
      done = true;
      es.close();
      this.#open.delete(sub);
      if (error) handlers.onClose(error);
    };
    const sub: PushSubscription = {
      close: () => finish(),
    };
    this.#open.add(sub);

    const parse = <M>(data: string, type: string): M | null => {
      try {
        const msg = JSON.parse(data) as { type?: unknown };
        if (msg && msg.type === type) return msg as M;
      } catch {
        // fall through
      }
      finish(new TransportError('bad_response', `Bad ${type} message on the event stream`));
      return null;
    };

    es.onopen = () => {
      if (!done) handlers.onOpen?.();
    };
    es.onerror = () => finish(new TransportError('network', 'The event stream failed'));
    es.addEventListener('change', (ev) => {
      if (done) return;
      const msg = parse<ChangeEvent>(ev.data, 'change');
      if (msg) handlers.onChange(msg);
    });
    es.addEventListener('heartbeat', (ev) => {
      if (done) return;
      const msg = parse<Heartbeat>(ev.data, 'heartbeat');
      if (msg) handlers.onHeartbeat(msg.seq);
    });
    es.addEventListener('presence', (ev) => {
      if (done) return;
      const msg = parse<ServerPresence>(ev.data, 'presence');
      if (msg) handlers.onPresence?.(msg);
    });
    es.addEventListener('reset', (ev) => {
      if (done) return;
      const msg = parse<ResetReply>(ev.data, 'reset');
      if (!msg) return;
      // The server closes after a reset. Do not let the browser reconnect on its own.
      finish();
      handlers.onReset(msg);
    });
    return sub;
  }

  override close(): void {
    for (const sub of Array.from(this.#open)) sub.close();
    super.close();
  }
}
