// Fixed-window rate limiting and single-use stream tokens. Both live in memory, so they belong to one process.

import { randomBytes } from 'node:crypto';

export class RateLimiter {
  /** @param {{max: number, windowMs: number, now?: () => number}} options  `max` requests per `windowMs` for each key. */
  constructor({ max, windowMs, now = Date.now }) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
    this.slots = new Map();
  }

  slot(key) {
    const now = this.now();
    let s = this.slots.get(key);
    if (!s || s.reset <= now) {
      if (this.slots.size > 10000) for (const [k, v] of this.slots) if (v.reset <= now) this.slots.delete(k);
      s = { count: 0, reset: now + this.windowMs };
      this.slots.set(key, s);
    }
    return s;
  }

  seconds(s) {
    return Math.max(1, Math.ceil((s.reset - this.now()) / 1000));
  }

  /** Count one request. Returns 0 when it is allowed, else the seconds to wait. */
  take(key) {
    const s = this.slot(key);
    s.count += 1;
    return s.count > this.max ? this.seconds(s) : 0;
  }

  /** The seconds to wait if the key is already over the limit, else 0. Counts nothing. */
  blocked(key) {
    const s = this.slots.get(key);
    return s && s.reset > this.now() && s.count >= this.max ? this.seconds(s) : 0;
  }
}

/** Tokens for EventSource and WebSocket, which cannot send an Authorization header. */
export class StreamTokens {
  constructor({ ttlMs = 60000, now = Date.now } = {}) {
    this.ttlMs = Math.min(ttlMs, 60000);
    this.now = now;
    this.tokens = new Map();
  }

  issue(user) {
    const now = this.now();
    for (const [k, v] of this.tokens) if (v.expires <= now) this.tokens.delete(k);
    const token = randomBytes(24).toString('base64url');
    this.tokens.set(token, { user, expires: now + this.ttlMs });
    return { token, expiresIn: Math.floor(this.ttlMs / 1000) };
  }

  /** Returns the user the token was issued to, or null. The token is spent either way. */
  redeem(token) {
    const entry = this.tokens.get(token);
    this.tokens.delete(token);
    return entry && entry.expires > this.now() ? entry.user : null;
  }
}
