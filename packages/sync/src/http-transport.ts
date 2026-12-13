import { TransportError, type TransportErrorCode } from './errors.js';
import {
  PROTOCOL_VERSION,
  type BlockRequest,
  type BlockResponse,
  type ChangesReply,
  type ClientPresence,
  type Mutation,
  type MutationResult,
  type PresenceList,
  type ResetReply,
  type TableInfo,
  type ViewportAck,
  type ViewportMessage,
} from './protocol.js';
import { defaultTimers, type Timers } from './timers.js';
import type { ChangesOptions, Transport } from './transport.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type HeaderSource =
  | Record<string, string>
  | (() => Record<string, string> | Promise<Record<string, string>>);

export interface HttpTransportOptions {
  /** URL prefix without a trailing slash, such as https://example.com/grid */
  baseUrl: string;
  table: string;
  /** Default: globalThis.fetch */
  fetch?: FetchLike;
  /** Extra request headers, such as Authorization. A function is called for every request. */
  headers?: HeaderSource;
  credentials?: RequestCredentials;
  /** Per-request timeout in milliseconds, plus any long-poll wait. Default 30000. */
  timeoutMs?: number;
  timers?: Timers;
}

const STATUS_CODES: Record<number, TransportErrorCode> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'bad_request',
  413: 'too_large',
  415: 'bad_request',
  429: 'rate_limited',
  500: 'internal',
  503: 'unavailable',
};

const KNOWN_CODES = new Set<string>([
  'bad_request',
  'unsupported_version',
  'unauthorized',
  'forbidden',
  'not_found',
  'too_large',
  'rate_limited',
  'internal',
  'unavailable',
]);

/** The baseline binding: every message over HTTP. Changes arrive by polling. */
export class HttpTransport implements Transport {
  protected readonly baseUrl: string;
  protected readonly table: string;
  protected readonly timers: Timers;
  readonly #fetchFn: FetchLike;
  readonly #headerSource?: HeaderSource;
  readonly #credentials?: RequestCredentials;
  readonly #timeoutMs: number;
  readonly #controllers = new Set<AbortController>();
  #closed = false;

  constructor(options: HttpTransportOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.table = options.table;
    if (!options.fetch && typeof globalThis.fetch !== 'function') {
      throw new Error('HttpTransport needs a fetch function');
    }
    this.#fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.#headerSource = options.headers;
    this.#credentials = options.credentials;
    this.#timeoutMs = options.timeoutMs ?? 30_000;
    this.timers = options.timers ?? defaultTimers;
  }

  protected get tableUrl(): string {
    return `${this.baseUrl}/tables/${encodeURIComponent(this.table)}`;
  }

  protected async extraHeaders(): Promise<Record<string, string>> {
    const src = this.#headerSource;
    if (!src) return {};
    return typeof src === 'function' ? await src() : src;
  }

  getTableInfo(): Promise<TableInfo> {
    return this.request<TableInfo>('GET', this.tableUrl, 'tableInfo');
  }

  getBlock(request: BlockRequest): Promise<BlockResponse> {
    return this.request<BlockResponse>('POST', `${this.tableUrl}/blocks`, 'blockResponse', request);
  }

  sendMutation(mutation: Mutation): Promise<MutationResult> {
    return this.request<MutationResult>('POST', `${this.tableUrl}/mutations`, 'mutationResult', mutation);
  }

  getChanges(since: number, options: ChangesOptions = {}): Promise<ChangesReply | ResetReply> {
    const wait = Math.max(0, Math.floor(options.wait ?? 0));
    let url = `${this.tableUrl}/changes?since=${since}&wait=${wait}`;
    if (options.limit !== undefined) url += `&limit=${options.limit}`;
    if (options.clientId !== undefined) url += `&clientId=${encodeURIComponent(options.clientId)}`;
    return this.request<ChangesReply | ResetReply>('GET', url, ['changes', 'reset'], undefined, wait * 1000);
  }

  setViewport(message: ViewportMessage): Promise<ViewportAck> {
    return this.request<ViewportAck>('POST', `${this.tableUrl}/viewport`, 'viewportAck', message);
  }

  getPresence(clientId: string): Promise<PresenceList> {
    return this.request<PresenceList>('GET', `${this.tableUrl}/presence?clientId=${encodeURIComponent(clientId)}`, 'presenceList');
  }

  sendPresence(presence: ClientPresence): Promise<PresenceList | null> {
    return this.request<PresenceList>('POST', `${this.tableUrl}/presence`, 'presenceList', presence);
  }

  close(): void {
    this.#closed = true;
    for (const c of this.#controllers) c.abort();
    this.#controllers.clear();
  }

  protected async request<R extends { type: string }>(
    method: 'GET' | 'POST',
    url: string,
    expect: string | string[],
    body?: unknown,
    extraTimeoutMs = 0
  ): Promise<R> {
    if (this.#closed) throw new TransportError('closed', 'The transport is closed');
    const headers: Record<string, string> = {
      'Cobalt-Protocol': String(PROTOCOL_VERSION),
      Accept: 'application/json',
      ...(await this.extraHeaders()),
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const controller = new AbortController();
    this.#controllers.add(controller);
    let timedOut = false;
    const timer = this.timers.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.#timeoutMs + extraTimeoutMs);

    let res: Response;
    try {
      res = await this.#fetchFn(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: this.#credentials,
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch (err) {
      this.timers.clearTimeout(timer);
      this.#controllers.delete(controller);
      if (timedOut) throw new TransportError('timeout', `Request timed out: ${method} ${url}`);
      if (this.#closed) throw new TransportError('closed', 'The transport is closed');
      throw new TransportError('network', err instanceof Error ? err.message : 'Network error');
    }

    try {
      let json: unknown;
      try {
        json = await res.json();
      } catch {
        if (timedOut) throw new TransportError('timeout', `Request timed out: ${method} ${url}`);
        if (this.#closed) throw new TransportError('closed', 'The transport is closed');
        json = undefined;
      }
      if (res.status !== 200) throw this.#toError(res, json);
      const types = Array.isArray(expect) ? expect : [expect];
      const type = (json as { type?: unknown } | null | undefined)?.type;
      if (typeof type !== 'string' || !types.includes(type)) {
        throw new TransportError('bad_response', `Expected ${types.join(' or ')}, got ${String(type)}`, {
          status: res.status,
        });
      }
      return json as R;
    } finally {
      this.timers.clearTimeout(timer);
      this.#controllers.delete(controller);
    }
  }

  #toError(res: Response, json: unknown): TransportError {
    const retryHeader = res.headers.get('Retry-After');
    const parsed = retryHeader === null ? NaN : Number(retryHeader);
    const retryAfter = Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
    const body = json as { type?: unknown; code?: unknown; message?: unknown } | null | undefined;
    const fromStatus = STATUS_CODES[res.status];
    let code: TransportErrorCode | undefined;
    if (body && body.type === 'error' && typeof body.code === 'string' && KNOWN_CODES.has(body.code)) {
      code = body.code as TransportErrorCode;
    }
    code ??= fromStatus ?? (res.status >= 500 ? 'unavailable' : 'bad_response');
    const message = body && typeof body.message === 'string' ? body.message : `HTTP ${res.status}`;
    return new TransportError(code, message, { status: res.status, retryAfter });
  }
}
