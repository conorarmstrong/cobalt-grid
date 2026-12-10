// Presence: which cell each connected client is on. Kept in memory, never stored and never sequenced.
// An entry lives for ttlMs after it was last received. A null cell removes it at once.
// Identity comes from the caller's authentication. The message never says who the user is.

export const PRESENCE_TTL_MS = 30000;

export class PresenceHub {
  constructor({ ttlMs = PRESENCE_TTL_MS, now = () => Date.now() } = {}) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.entries = new Map(); // `${table}\0${userId}\0${clientId}` -> { msg, expires }
    this.listeners = new Set();
    this.nextSweep = 0;
  }

  /** Call fn(message) for every accepted presence message. Returns an unsubscribe function. */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Record a client message from `user`. Returns the server message. */
  set(table, user, body) {
    const msg = {
      type: 'presence',
      table,
      clientId: body.clientId,
      cell: body.cell === null ? null : { key: body.cell.key, column: body.cell.column },
      user: { id: String(user.id), name: String(user.name ?? user.id) },
      at: new Date(this.now()).toISOString(),
    };
    const id = `${table}\0${user.id}\0${body.clientId}`;
    // Nobody may ever list the table, so expired entries are also dropped here, once per ttl.
    if (this.now() >= this.nextSweep) {
      this.nextSweep = this.now() + this.ttlMs;
      for (const [k, e] of this.entries) if (e.expires <= this.now()) this.entries.delete(k);
    }
    if (msg.cell === null) this.entries.delete(id);
    else this.entries.set(id, { msg, expires: this.now() + this.ttlMs });
    for (const fn of [...this.listeners]) fn(msg);
    return msg;
  }

  /** Live entries for a table, leaving out one client id. Expired entries are dropped here. */
  list(table, exceptClientId) {
    const now = this.now();
    const out = [];
    for (const [id, e] of this.entries) {
      if (e.expires <= now) this.entries.delete(id);
      else if (e.msg.table === table && e.msg.clientId !== exceptClientId) out.push(e.msg);
    }
    return out;
  }

  clearTable(table) {
    for (const [id, e] of this.entries) if (e.msg.table === table) this.entries.delete(id);
  }
}
