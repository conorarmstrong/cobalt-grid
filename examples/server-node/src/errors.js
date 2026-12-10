// Request errors. See "Request errors" in docs/PROTOCOL.md.

export const STATUS_FOR_CODE = {
  bad_request: 400,
  unsupported_version: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  too_large: 413,
  rate_limited: 429,
  internal: 500,
  unavailable: 503,
};

export class RequestError extends Error {
  constructor(code, message, status = STATUS_FOR_CODE[code]) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const badRequest = (message) => new RequestError('bad_request', message);
export const tooLarge = (message) => new RequestError('too_large', message);
export const notFound = (message) => new RequestError('not_found', message);

export function errorBody(code, message, mutationId) {
  const body = { type: 'error', code, message };
  if (mutationId !== undefined) body.mutationId = mutationId;
  return body;
}
