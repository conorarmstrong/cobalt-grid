// The model of a property grid, for every adapter: the properties of one object as rows of names and values, grouped under headings, and how
// the text of an editor is read back into a value. The React grid and the element each draw their own.

/** What kind of value a property holds, which picks its editor. */
export type PropertyType = 'text' | 'number' | 'boolean' | 'select' | 'date' | 'color' | 'longText';

/** One option of a `select` property. A plain value is its own label. */
export type PropertyOption = string | number | { value: unknown; label: string };

/** How one property shows and edits. */
export interface PropertySpec {
  /** The name shown. Default: the key, as `Max rows` for `maxRows`. */
  label?: string;
  /** Default: read from the value, so a number is `number` and a `true` is `boolean`. */
  type?: PropertyType;
  /** The group it sits in. Properties with none come first, under no heading. */
  category?: string;
  /** Shown as the hint of the name */
  description?: string;
  /** The choices of a `select` */
  options?: PropertyOption[];
  /** Limits and step of a `number` */
  min?: number;
  max?: number;
  step?: number;
  /** This property cannot be edited */
  readOnly?: boolean;
  /** The text shown for the value, in place of the built-in text */
  format?: (value: unknown) => string;
  /** Called with a value before it is saved. Return a message to refuse it, or nothing to accept it. */
  validate?: (value: unknown) => string | null | undefined | void;
}

/** The properties to show, by key. A key with dots, as `size.width`, reaches into a nested object. The order is the order of the rows. */
export type PropertySchema = Record<string, PropertySpec>;

type Rec = Record<string, unknown>;

export const readPath = (o: unknown, key: string): unknown => key.split('.').reduce<unknown>((v, k) => (v !== null && typeof v === 'object' ? (v as Rec)[k] : undefined), o);

/** A copy of `o` with the value at `key` set. The objects on the way are copied, and the rest is shared. */
export function writePath(o: Rec, key: string, value: unknown): Rec {
  const [head, ...rest] = key.split('.');
  if (rest.length === 0) return { ...o, [head]: value };
  const inner = o[head];
  return { ...o, [head]: writePath(inner !== null && typeof inner === 'object' ? (inner as Rec) : {}, rest.join('.'), value) };
}

export function propertyLabel(key: string): string {
  const last = key.split('.').pop() ?? key;
  const words = last.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function propertyType(spec: PropertySpec, value: unknown): PropertyType {
  if (spec.type) return spec.type;
  if (spec.options) return 'select';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (value instanceof Date) return 'date';
  return 'text';
}

export const propertyOption = (o: PropertyOption): { value: unknown; label: string } => (typeof o === 'object' ? o : { value: o, label: String(o) });

export function propertyDateText(value: unknown): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  return value === null || value === undefined ? '' : String(value).slice(0, 10);
}

/** The text a property's value shows */
export function propertyText(spec: PropertySpec, type: PropertyType, value: unknown): string {
  if (spec.format) return spec.format(value);
  if (value === null || value === undefined) return '';
  if (type === 'select') return spec.options?.map(propertyOption).find((o) => o.value === value)?.label ?? String(value);
  if (type === 'date') return propertyDateText(value);
  return String(value);
}

/** One line of a property grid: a heading (`category`) or a property */
export interface PropertyLine {
  /** The key of a property, or the name of a category */
  key: string;
  /** The row's id: `prop:<key>` or `cat:<name>` */
  id: string;
  category?: boolean;
  open?: boolean;
  name: string;
  value?: unknown;
  spec?: PropertySpec;
  type?: PropertyType;
  readOnly?: boolean;
}

/** The lines to show: properties with no category first, then each category with its properties unless it is closed. */
export function propertyLines(object: Rec, schema: PropertySchema | undefined, closed: ReadonlySet<string>, readOnly: boolean): PropertyLine[] {
  const specs: PropertySchema = schema ?? Object.fromEntries(Object.keys(object).map((k) => [k, {}]));
  const groups = new Map<string, PropertyLine[]>();
  for (const [key, spec] of Object.entries(specs)) {
    const value = readPath(object, key);
    const line: PropertyLine = { key, id: `prop:${key}`, name: spec.label ?? propertyLabel(key), value, spec, type: propertyType(spec, value), readOnly: Boolean(readOnly || spec.readOnly) };
    const cat = spec.category ?? '';
    groups.set(cat, [...(groups.get(cat) ?? []), line]);
  }
  const out: PropertyLine[] = [];
  for (const [cat, list] of [...groups].sort(([a], [b]) => Number(b === '') - Number(a === ''))) {
    if (cat !== '') out.push({ key: cat, id: `cat:${cat}`, category: true, open: !closed.has(cat), name: cat });
    if (cat === '' || !closed.has(cat)) out.push(...list);
  }
  return out;
}

/** The value an editor's text means. `message` is why it was refused: an empty one for a number that cannot be read, which has no text to show. */
export function readPropertyDraft(draft: string, type: PropertyType, spec: PropertySpec, value: unknown): { ok: true; value: unknown } | { ok: false; message: string } {
  let v: unknown = draft;
  if (type === 'number') {
    if (draft.trim() === '') v = null;
    else {
      v = Number(draft);
      if (!Number.isFinite(v as number)) return { ok: false, message: '' };
    }
  } else if (type === 'select') {
    v = spec.options?.map(propertyOption).find((o) => String(o.value) === draft)?.value ?? draft;
  } else if (type === 'date') {
    v = value instanceof Date && draft ? new Date(`${draft}T00:00:00.000Z`) : draft === '' ? null : draft;
  }
  const message = spec.validate?.(v);
  return message ? { ok: false, message } : { ok: true, value: v };
}

/** What an editor opens with */
export const propertyDraft = (type: PropertyType, value: unknown): string => (type === 'date' ? propertyDateText(value) : value === null || value === undefined ? '' : String(value));
