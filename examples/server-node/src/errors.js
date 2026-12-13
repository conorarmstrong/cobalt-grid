// Request errors. See "Request errors" in docs/PROTOCOL.md.

import { tables } from './tables-json.js';

export const STATUS_FOR_CODE = tables.errorCodes;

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

export function errorBody(code, message, mutationId, requestId) {
  const body = { type: 'error', code, message };
  if (mutationId !== undefined) body.mutationId = mutationId;
  if (requestId !== undefined) body.requestId = requestId;
  return body;
}
