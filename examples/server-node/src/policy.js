// Authorisation. The server calls these hooks, and your code decides.
//
//   authorise.table(user, table, mode)           may this user read or write this table at all?
//   authorise.row(user, table, values, mode)     may this user read or write this row? values holds every column.
//   authorise.column(user, table, column, mode)  may this user read or write this column?
//
// mode is 'read' or 'write'. Every hook is optional and defaults to allow. Hooks are synchronous.
// A column the user may not read is hidden everywhere and cannot be written either.

const allow = () => true;

export const ANONYMOUS = Object.freeze({ id: 'anonymous' });

export class Access {
  constructor(authorise = {}) {
    this.table = authorise.table ?? allow;
    this.row = authorise.row ?? allow;
    this.column = authorise.column ?? allow;
    this.hasRowRules = typeof authorise.row === 'function';
    this.hasColumnRules = typeof authorise.column === 'function';
  }

  /** What one user may do with one table. `t` is the store's table record. */
  forUser(user, t) {
    const name = t.name;
    const readable = this.hasColumnRules ? t.cols.filter((c) => this.column(user, name, c.key, 'read') !== false) : t.cols;
    const writable = new Set(
      readable.filter((c) => c.editable && (!this.hasColumnRules || this.column(user, name, c.key, 'write') !== false)).map((c) => c.key),
    );
    // The table as this user sees it. Only readable columns, so query building cannot reach a hidden one.
    const view = { ...t, cols: readable, byKey: new Map(readable.map((c) => [c.key, c])) };
    const project = (values) => {
      const out = {};
      for (const c of readable) if (c.key in values) out[c.key] = values[c.key];
      return out;
    };
    return {
      user,
      view,
      rowRules: this.hasRowRules,
      filtering: this.hasRowRules || this.hasColumnRules,
      mayUseTable: (mode) => this.table(user, name, mode) !== false,
      canWriteColumn: (key) => writable.has(key),
      canRead: (values) => !this.hasRowRules || this.row(user, name, values, 'read') !== false,
      canWrite: (values) => !this.hasRowRules || this.row(user, name, values, 'write') !== false,
      project,
    };
  }
}

/** Turn what `authenticate` returned into a user, or null for a refusal. */
export function toUser(result) {
  if (result === true) return ANONYMOUS;
  if (result && typeof result === 'object') return result;
  return null;
}
