/** Locally raised codes sit beside the protocol's own request error codes. */
export type TransportErrorCode =
  | 'bad_request'
  | 'unsupported_version'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'too_large'
  | 'rate_limited'
  | 'internal'
  | 'unavailable'
  | 'network'
  | 'timeout'
  | 'bad_response'
  | 'closed';

export interface TransportErrorInit {
  status?: number;
  /** Seconds, from a Retry-After header */
  retryAfter?: number;
  /** The server will not accept a retry, for example a refused WebSocket upgrade */
  fatal?: boolean;
}

export class TransportError extends Error {
  readonly code: TransportErrorCode;
  readonly status?: number;
  readonly retryAfter?: number;
  readonly fatal: boolean;

  constructor(code: TransportErrorCode, message: string, init: TransportErrorInit = {}) {
    super(message);
    this.name = 'TransportError';
    this.code = code;
    this.status = init.status;
    this.retryAfter = init.retryAfter;
    this.fatal = init.fatal ?? false;
  }

  /**
   * True when the same request may be sent again. A mutation is resent with the
   * same id until it gets a result or an error that is not in this list.
   */
  get retryable(): boolean {
    if (this.fatal) return false;
    switch (this.code) {
      case 'network':
      case 'timeout':
      case 'closed':
      case 'rate_limited':
      case 'internal':
      case 'unavailable':
        return true;
      case 'bad_response':
        return this.status === undefined || this.status >= 500;
      default:
        return false;
    }
  }
}
