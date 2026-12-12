/** Variable names the element used before it shared the React grid's names. They still work from outside. */
const LEGACY: Record<string, string> = {
  '--cg-header-bg': '--cg-header',
  '--cg-text-muted': '--cg-muted',
  '--cg-row-hover': '--cg-hover',
};

export function themeBlock(selector: string, vars: Record<string, string>): string {
  let body = '';
  for (const k of Object.keys(vars)) {
    const legacy = LEGACY[k];
    body += `${k}:${legacy ? `var(${legacy},${vars[k]})` : vars[k]};`;
  }
  return `${selector}{${body}}`;
}
