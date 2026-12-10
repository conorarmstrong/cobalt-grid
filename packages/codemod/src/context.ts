import ts from 'typescript';

export interface Edit {
  start: number;
  end: number;
  text: string;
}

export type Level = 'unconverted' | 'review';

export interface Finding {
  file: string;
  line: number;
  column: number;
  level: Level;
  construct: string;
  reason: string;
}

export const MARK = 'TODO(cobalt-grid-codemod)';

export type Platform = 'ag' | 'mui';

export class EditConflictError extends Error {}

const zero = (e: Edit): number => (e.end === e.start ? 0 : 1);

/** Applies non-overlapping text edits. An insertion inside a replaced range joins that replacement. */
export function applyEdits(source: string, edits: Edit[]): string {
  const sorted = edits
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => a.start - b.start || zero(a) - zero(b) || a.i - b.i);
  const real = sorted.filter((e) => e.end > e.start);
  for (let k = 1; k < real.length; k++) {
    if (real[k].start < real[k - 1].end) throw new EditConflictError(`overlapping edits at ${real[k].start}`);
  }
  const inserts: Edit[] = [];
  for (const e of sorted) {
    if (e.end > e.start) continue;
    const host = real.find((r) => e.start > r.start && e.start < r.end);
    if (host) host.text = e.text + host.text;
    else inserts.push(e);
  }
  const all = [...real, ...inserts].sort((a, b) => a.start - b.start || zero(a) - zero(b));
  let out = '';
  let pos = 0;
  for (const e of all) {
    out += source.slice(pos, e.start) + e.text;
    pos = e.end;
  }
  return out + source.slice(pos);
}

export function quote(s: string): string {
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r')}'`;
}

export function escapeComment(s: string): string {
  return s.replace(/\*\//g, '*\\/');
}

export class Ctx {
  edits: Edit[] = [];
  findings: Finding[] = [];
  /** Nodes whose contents have been replaced or commented out; later passes must not touch them. */
  skip = new Set<ts.Node>();
  hasAg = false;
  hasMui = false;

  constructor(
    public file: string,
    public sf: ts.SourceFile,
  ) {}

  get text(): string {
    return this.sf.text;
  }

  add(start: number, end: number, text: string): void {
    this.edits.push({ start, end, text });
  }

  insert(pos: number, text: string): void {
    this.edits.push({ start: pos, end: pos, text });
  }

  replaceNode(node: ts.Node, text: string): void {
    this.add(node.getStart(this.sf), node.end, text);
  }

  report(node: ts.Node, construct: string, reason: string, level: Level = 'unconverted'): void {
    const { line, character } = this.sf.getLineAndCharacterOfPosition(node.getStart(this.sf));
    this.findings.push({ file: this.file, line: line + 1, column: character + 1, level, construct, reason });
  }

  /** Reports and inserts an inline TODO comment before the node. */
  todoBefore(node: ts.Node, construct: string, reason: string): void {
    this.report(node, construct, reason);
    this.insert(node.getStart(this.sf), `/* ${MARK}: ${escapeComment(reason)} */ `);
  }

  /** Reports and replaces [start, end) with a comment that keeps the original code. */
  commentOut(node: ts.Node, start: number, end: number, construct: string, reason: string): void {
    this.report(node, construct, reason);
    const original = this.text.slice(node.getStart(this.sf), node.end);
    this.add(start, end, `/* ${MARK}: ${escapeComment(reason)} Original: ${escapeComment(original)} */`);
    ts.forEachChild(node, (c) => this.skip.add(c));
    this.skip.add(node);
  }

  /** Removes an object literal property, with its comma and, when it owns its line, the whole line. */
  removeProperty(prop: ts.Node): void {
    const [start, end] = this.propertyRange(prop);
    this.add(start, end, '');
    this.skip.add(prop);
  }

  propertyRange(prop: ts.Node): [number, number] {
    const text = this.text;
    let start = prop.getStart(this.sf);
    let end = prop.end;
    const comma = /^[ \t]*,/.exec(text.slice(end));
    if (comma) end += comma[0].length;
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const before = text.slice(lineStart, start);
    const after = /^[ \t]*(\r?\n)/.exec(text.slice(end));
    if (/^\s*$/.test(before) && after) {
      start = lineStart;
      end += after[0].length;
    }
    return [start, end];
  }

  /** Range for replacing a property by a comment: the property and its trailing comma. */
  commentRange(prop: ts.Node): [number, number] {
    const start = prop.getStart(this.sf);
    let end = prop.end;
    const comma = /^[ \t]*,/.exec(this.text.slice(end));
    if (comma) end += comma[0].length;
    return [start, end];
  }
}

export function propName(p: ts.ObjectLiteralElementLike): string | undefined {
  if (!('name' in p) || !p.name) return undefined;
  const n = p.name;
  if (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
  return undefined;
}

export function unwrap(e: ts.Expression): ts.Expression {
  let cur = e;
  for (;;) {
    if (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isNonNullExpression(cur)) {
      cur = cur.expression;
    } else return cur;
  }
}

export function isFn(n: ts.Node | undefined): n is ts.ArrowFunction | ts.FunctionExpression {
  return !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
}

export function stringValue(n: ts.Node | undefined): string | undefined {
  if (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))) return n.text;
  return undefined;
}

export function boolValue(n: ts.Node | undefined): boolean | undefined {
  if (!n) return undefined;
  if (n.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (n.kind === ts.SyntaxKind.FalseKeyword) return false;
  return undefined;
}
