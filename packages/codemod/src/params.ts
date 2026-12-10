import ts from 'typescript';
import { type Ctx, isFn } from './context.js';

type FnNode = ts.ArrowFunction | ts.FunctionExpression;

/**
 * Maps each property of a source "params object" to a parameter position in the target
 * signature plus an access path inside that parameter. An empty path means the parameter itself.
 */
export interface ParamSpec {
  props: Record<string, [index: number, path: string[]]>;
  /** Preferred names for target parameters when the source parameter is a plain identifier. */
  names: string[];
}

export type Rewrite = { ok: true } | { ok: false; reason: string };

const fail = (reason: string): Rewrite => ({ ok: false, reason });

function hasParens(fn: FnNode, sf: ts.SourceFile): boolean {
  return fn.getChildren(sf).some((c) => c.kind === ts.SyntaxKind.OpenParenToken);
}

function identifiersIn(node: ts.Node, out = new Set<string>()): Set<string> {
  if (ts.isIdentifier(node)) out.add(node.text);
  ts.forEachChild(node, (c) => identifiersIn(c, out));
  return out;
}

interface Tree {
  [key: string]: Tree | string;
}

function treeText(t: Tree): string {
  const parts = Object.entries(t).map(([k, v]) => {
    if (typeof v === 'string') return v === k ? k : `${k}: ${v}`;
    return `${k}: ${treeText(v)}`;
  });
  return `{ ${parts.join(', ')} }`;
}

function writeParams(ctx: Ctx, fn: FnNode, texts: string[]): void {
  const first = fn.parameters[0];
  const last = fn.parameters[fn.parameters.length - 1];
  const joined = texts.join(', ');
  const start = first.getStart(ctx.sf);
  const original = ctx.text.slice(start, last.end);
  if (original === joined) return;
  if (hasParens(fn, ctx.sf)) ctx.add(start, last.end, joined);
  else ctx.add(start, last.end, `(${joined})`);
}

/**
 * Rewrites the single params-object parameter of an inline function so that it matches the
 * target signature. Fails (and changes nothing) when the parameter is used in a way that cannot
 * be mapped exactly.
 */
export function rewriteParamsObject(ctx: Ctx, fnNode: ts.Node | undefined, spec: ParamSpec): Rewrite {
  if (!isFn(fnNode)) return fail('the value is not an inline function, so its signature cannot be checked');
  const fn = fnNode;
  if (fn.parameters.length === 0) return { ok: true };
  if (fn.parameters.length > 1) return fail('the function takes more than one parameter');
  const param = fn.parameters[0];
  if (param.initializer || param.dotDotDotToken) return fail('the parameter has a default value or is a rest parameter');
  const slots = Math.max(...Object.values(spec.props).map(([i]) => i)) + 1;

  if (ts.isObjectBindingPattern(param.name)) {
    const trees: Tree[] = Array.from({ length: slots }, () => ({}));
    const direct: Array<string | undefined> = Array(slots).fill(undefined);
    for (const el of param.name.elements) {
      if (el.dotDotDotToken) return fail('the parameter uses a rest element');
      if (el.initializer) return fail('a destructured property has a default value');
      const key = el.propertyName ? (ts.isIdentifier(el.propertyName) || ts.isStringLiteral(el.propertyName) ? el.propertyName.text : undefined) : (el.name as ts.Identifier).text;
      const target = key === undefined ? undefined : spec.props[key];
      if (!target) return fail(`the property "${key ?? '?'}" of the params object has no Cobalt Grid equivalent`);
      const [index, path] = target;
      const binding = el.name.getText(ctx.sf);
      if (path.length === 0) {
        direct[index] = binding;
        continue;
      }
      let node = trees[index];
      for (const seg of path.slice(0, -1)) {
        const next = (node[seg] ??= {});
        if (typeof next === 'string') return fail('conflicting destructuring');
        node = next;
      }
      node[path[path.length - 1]] = binding;
    }
    const texts: string[] = [];
    let used = 0;
    for (let i = 0; i < slots; i++) {
      if (direct[i] !== undefined) texts[i] = direct[i]!;
      else if (Object.keys(trees[i]).length) texts[i] = treeText(trees[i]);
      else texts[i] = '_';
      if (texts[i] !== '_') used = i + 1;
    }
    if (used === 0) {
      writeParams(ctx, fn, ['']);
      return { ok: true };
    }
    writeParams(ctx, fn, texts.slice(0, used));
    return { ok: true };
  }

  if (!ts.isIdentifier(param.name)) return fail('the parameter pattern is not supported');
  const original = param.name.text;
  const body = fn.body;
  const taken = identifiersIn(body);
  const accesses: Array<{ node: ts.PropertyAccessExpression; target: [number, string[]] }> = [];
  let bad: string | undefined;
  const walk = (n: ts.Node): void => {
    if (bad) return;
    if (ts.isIdentifier(n) && n.text === original) {
      const p = n.parent;
      if (ts.isPropertyAccessExpression(p) && p.expression === n && !p.questionDotToken) {
        const target = spec.props[p.name.text];
        if (!target) bad = `the property "${p.name.text}" of the params object has no Cobalt Grid equivalent`;
        else accesses.push({ node: p, target });
        return;
      }
      if (ts.isPropertyAssignment(p) && p.name === n) return;
      bad = 'the params object is used as a whole or through optional chaining';
      return;
    }
    ts.forEachChild(n, walk);
  };
  ts.forEachChild(body, walk);
  if (bad) return fail(bad);

  const emptyAt0 = Object.values(spec.props).some(([i, p]) => i === 0 && p.length === 0);
  const names: string[] = [];
  for (let i = 0; i < slots; i++) names[i] = i === 0 && !emptyAt0 ? original : spec.names[i];
  for (const [i, name] of names.entries()) {
    if (!(i === 0 && !emptyAt0) && taken.has(name)) return fail(`the name "${name}" is already used in the function body`);
  }
  let used = 0;
  for (const a of accesses) used = Math.max(used, a.target[0] + 1);
  if (used === 0) used = 1;
  for (const a of accesses) {
    const [index, path] = a.target;
    ctx.replaceNode(a.node, names[index] + path.map((s) => `.${s}`).join(''));
  }
  writeParams(ctx, fn, names.slice(0, used).map((n, i) => (accesses.some((a) => a.target[0] === i) || i === 0 ? n : '_')));
  return { ok: true };
}

/** Positional parameters: rewrites parameter `index` (a record) to `{ data: <binding> }`. */
export function rewriteRowParam(ctx: Ctx, fnNode: ts.Node | undefined, index: number): Rewrite {
  if (!isFn(fnNode)) return fail('the value is not an inline function, so its signature cannot be checked');
  const params = fnNode.parameters;
  if (params.length <= index) return { ok: true };
  if (params.length > index + 1) return fail('the function takes a parameter after the row that has no Cobalt Grid equivalent');
  const p = params[index];
  if (p.initializer || p.dotDotDotToken) return fail('the row parameter has a default value or is a rest parameter');
  const binding = p.name.getText(ctx.sf);
  ctx.add(p.getStart(ctx.sf), p.end, `{ data: ${binding} }`);
  return { ok: true };
}

/** True when the function reads its first identifier parameter only through the given v5 style property names. */
export function looksLikeV5Params(fnNode: ts.Node | undefined): boolean {
  if (!isFn(fnNode) || fnNode.parameters.length !== 1 || !ts.isIdentifier(fnNode.parameters[0].name)) return false;
  const name = fnNode.parameters[0].name.text;
  const props = new Set(['value', 'row', 'id', 'field', 'api', 'colDef', 'getValue', 'formattedValue']);
  let hit = false;
  const walk = (n: ts.Node): void => {
    if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name && props.has(n.name.text)) hit = true;
    ts.forEachChild(n, walk);
  };
  ts.forEachChild(fnNode.body, walk);
  return hit;
}

export function identifierIsUsed(fnNode: ts.ArrowFunction | ts.FunctionExpression, name: string): boolean {
  let used = false;
  const walk = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === name) used = true;
    ts.forEachChild(n, walk);
  };
  ts.forEachChild(fnNode.body, walk);
  return used;
}

/** Comparator extras: every parameter after the second may only be read as `.data` or `.id`. */
export function checkComparatorRows(fnNode: ts.Node | undefined): Rewrite {
  if (!isFn(fnNode)) return fail('the value is not an inline function, so its signature cannot be checked');
  if (fnNode.parameters.length > 4) return fail('the comparator takes more than four parameters');
  for (const p of fnNode.parameters.slice(2)) {
    if (!ts.isIdentifier(p.name)) return fail('a row parameter of the comparator is destructured');
    const name = p.name.text;
    let bad = false;
    const walk = (n: ts.Node): void => {
      if (ts.isIdentifier(n) && n.text === name) {
        const parent = n.parent;
        if (!(ts.isPropertyAccessExpression(parent) && parent.expression === n && (parent.name.text === 'data' || parent.name.text === 'id'))) bad = true;
      }
      ts.forEachChild(n, walk);
    };
    ts.forEachChild(fnNode.body, walk);
    if (bad) return fail('the comparator reads a row node property other than data or id');
  }
  return { ok: true };
}
