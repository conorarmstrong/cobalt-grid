import ts from 'typescript';
import { type Ctx, MARK } from './context.js';
import { isAgModule, isMuiModule } from './imports.js';

const isGridModule = (m: string): boolean => isAgModule(m) || isMuiModule(m);

/**
 * Finds uses of a grid module that are not import declarations: re-exports, require calls and
 * dynamic imports. They cannot be rewritten safely, so each one is reported and marked.
 */
export function flagOtherModuleUses(ctx: Ctx): void {
  const flag = (node: ts.Node, mod: string, what: string): void => {
    const start = node.getStart(ctx.sf);
    if (ctx.text.slice(Math.max(0, node.getFullStart()), start).includes(MARK)) {
      ctx.report(node, mod, `${what} of a grid module cannot be converted: port it by hand`);
      return;
    }
    ctx.todoBefore(node, mod, `${what} of a grid module cannot be converted: port it by hand`);
  };
  const walk = (n: ts.Node): void => {
    if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && isGridModule(n.moduleSpecifier.text)) {
      flag(n, n.moduleSpecifier.text, 'this re-export');
    } else if (ts.isCallExpression(n) && n.arguments.length === 1 && ts.isStringLiteralLike(n.arguments[0]) && isGridModule(n.arguments[0].text)) {
      const callee = n.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword) flag(n, n.arguments[0].text, 'this dynamic import');
      else if (ts.isIdentifier(callee) && callee.text === 'require') flag(n, n.arguments[0].text, 'this require call');
    }
    ts.forEachChild(n, walk);
  };
  walk(ctx.sf);
}
