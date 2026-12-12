export type FieldPathSegment = string | number;

const DANGEROUS_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_PATH_CACHE = 512;
const pathCache = new Map<string, readonly FieldPathSegment[] | null>();

function parseBracketPath(field: string): FieldPathSegment[] | null {
  const segments: FieldPathSegment[] = [];
  const len = field.length;
  let i = 0;
  while (i < len) {
    if (field[i] === '[') {
      const close = field.indexOf(']', i + 1);
      if (close === -1 || close === i + 1) return null;
      let idx = 0;
      for (let j = i + 1; j < close; j++) {
        const code = field.charCodeAt(j);
        if (code < 48 || code > 57) return null;
        idx = idx * 10 + (code - 48);
      }
      if (!Number.isSafeInteger(idx)) return null;
      segments.push(idx);
      i = close + 1;
      if (i < len) {
        if (field[i] === '.') {
          i++;
          if (i === len || field[i] === '[') return null;
        } else if (field[i] !== '[') {
          return null;
        }
      }
    } else {
      const start = i;
      while (i < len && field[i] !== '.' && field[i] !== '[') {
        if (field[i] === ']') return null;
        i++;
      }
      if (i === start) return null;
      segments.push(field.slice(start, i));
      if (i < len && field[i] === '.') {
        i++;
        if (i === len || field[i] === '[') return null;
      }
    }
  }
  return segments.length > 0 ? segments : null;
}

/**
 * Parses a dotted and/or bracket-indexed field path (e.g. `address.city`, `albums[0].title`,
 * `matrix[1][2]`) into segments, cached for repeated lookups. Returns `null` for malformed
 * bracket syntax.
 */
export function parseFieldPath(field: string): readonly FieldPathSegment[] | null {
  const cached = pathCache.get(field);
  if (cached !== undefined) return cached;
  const parsed = field.includes('[')
    ? parseBracketPath(field)
    : field.includes('.')
      ? field.split('.')
      : [field];
  if (pathCache.size >= MAX_PATH_CACHE) pathCache.clear();
  pathCache.set(field, parsed);
  return parsed;
}

/**
 * Reads a value from `data` by literal key, dotted path (`address.city`), or bracket-indexed
 * path (`albums[0].title`, `matrix[1][2]`, `items[0]`). Literal keys always win over nested paths.
 */
export function getFieldValue(data: unknown, field: string): unknown {
  if (data === null || data === undefined || typeof data !== 'object') {
    return undefined;
  }
  const record = data as Record<string, unknown>;
  if (field in record && (Object.hasOwn(record, field) || !(field in Object.prototype))) {
    return record[field];
  }
  if (!field.includes('.') && !field.includes('[')) {
    return undefined;
  }
  const parts = parseFieldPath(field);
  if (!parts) return undefined;
  let current: unknown = data;
  for (let i = 0; i < parts.length; i++) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string | number, unknown>)[parts[i]];
  }
  return current;
}

function cloneContainer(node: unknown, nextSeg: FieldPathSegment): Record<string | number, unknown> {
  if (Array.isArray(node)) return node.slice() as unknown as Record<string | number, unknown>;
  if (node !== null && typeof node === 'object') return { ...(node as Record<string, unknown>) };
  return (typeof nextSeg === 'number' ? [] : {}) as unknown as Record<string | number, unknown>;
}

/**
 * Returns a copy of `data` with `field` set to `value`, cloning every object or array along a
 * dotted or bracket-indexed path. Preserves literal keys that already exist on `data`.
 */
export function setFieldValue<T>(data: T, field: string, value: unknown): T {
  const record = (data ?? {}) as Record<string, unknown>;
  if ((!field.includes('.') && !field.includes('[')) || field in record) {
    return { ...record, [field]: value } as T;
  }
  const parts = parseFieldPath(field);
  if (!parts) {
    return { ...record, [field]: value } as T;
  }
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (typeof seg === 'string' && DANGEROUS_KEYS.has(seg)) {
      return data;
    }
  }
  const root = cloneContainer(data, parts[0]);
  let cursor = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];
    const copy = cloneContainer(cursor[seg], parts[i + 1]);
    cursor[seg] = copy;
    cursor = copy;
  }
  cursor[parts[parts.length - 1]] = value;
  return root as T;
}

/**
 * True when two field paths refer to the same location or one is an ancestor of the other
 * (e.g. `albums` and `albums[0].title`).
 */
export function fieldPathsOverlap(a: string, b: string): boolean {
  if (a === b) return true;
  if (!a.includes('.') && !a.includes('[') && !b.includes('.') && !b.includes('[')) {
    return false;
  }
  const pa = parseFieldPath(a);
  const pb = parseFieldPath(b);
  if (!pa || !pb) return false;
  const minLen = Math.min(pa.length, pb.length);
  for (let i = 0; i < minLen; i++) {
    if (String(pa[i]) !== String(pb[i])) return false;
  }
  return true;
}
