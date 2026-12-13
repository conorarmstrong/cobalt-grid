import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface Example {
  /** Path from the repository root, such as `examples/starters/react-basic/src/App.tsx`. */
  path: string;
  kind: 'starter' | 'demo';
  /** A readable name made from the folder and file name. */
  title: string;
  /** The code. The parts between snippet markers when the file has them, else the whole file trimmed. */
  code: string;
  /** True when `code` is shorter than the file. */
  trimmed: boolean;
}

/** The longest code returned for one file. */
export const EXAMPLE_LIMIT = 6000;
/** A demo without markers is only included when it is no longer than this. */
const PLAIN_DEMO_LIMIT = 8000;

const START = /^\s*(?:\/\/|\{?\/\*)\s*snippet:start\b/;
const END = /^\s*(?:\/\/|\{?\/\*)\s*snippet:end\b/;
const CODE_FILE = /\.(?:tsx?|jsx?|html)$/;

const STARTERS = 'examples/starters';
const DEMOS = 'apps/demos/src/demos';

function words(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_./]+/g, ' ')
    .trim();
}

/** The parts of the text between `snippet:start` and `snippet:end` lines, each part dedented. Empty when there are none. */
export function extractSnippets(text: string): string[] {
  const parts: string[][] = [];
  let open: string[] | null = null;
  for (const line of text.split('\n')) {
    if (START.test(line)) open = [];
    else if (END.test(line)) {
      if (open) parts.push(open);
      open = null;
    } else open?.push(line);
  }
  return parts.map(dedent).filter((p) => p.trim() !== '');
}

function dedent(lines: string[]): string {
  const body = lines.filter((l) => l.trim() !== '');
  const indent = Math.min(...body.map((l) => /^\s*/.exec(l)![0].length));
  return lines.map((l) => l.slice(Math.min(indent, /^\s*/.exec(l)![0].length))).join('\n').trim();
}

function trim(code: string, limit: number): { code: string; trimmed: boolean } {
  if (code.length <= limit) return { code, trimmed: false };
  const cut = code.slice(0, limit);
  return { code: `${cut.slice(0, cut.lastIndexOf('\n') > 0 ? cut.lastIndexOf('\n') : limit)}\n// ... trimmed`, trimmed: true };
}

function listFiles(dir: string, base: string, out: string[], depth = 0): void {
  if (!existsSync(dir) || depth > 4) return;
  for (const entry of readdirSync(dir).sort()) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const full = path.join(dir, entry);
    const info = lstatSync(full);
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) listFiles(full, `${base}/${entry}`, out, depth + 1);
    else if (CODE_FILE.test(entry)) out.push(`${base}/${entry}`);
  }
}

/**
 * The source files the build bundles, as paths from the repository root: the code of every starter,
 * and each demo that has snippet markers or is short. `root` is the repository root, or the folder
 * that mirrors it in a package.
 */
export function selectExampleFiles(root: string): string[] {
  const files: string[] = [];
  const starters = path.join(root, STARTERS);
  if (existsSync(starters)) {
    for (const name of readdirSync(starters).sort()) {
      if (name === 'shared' || !lstatSync(path.join(starters, name)).isDirectory()) continue;
      const found: string[] = [];
      listFiles(path.join(starters, name, 'src'), `${STARTERS}/${name}/src`, found);
      files.push(...found.filter((f) => !/\/main\.tsx?$/.test(f)));
    }
  }
  const demoFiles: string[] = [];
  listFiles(path.join(root, DEMOS), DEMOS, demoFiles, 4);
  for (const f of demoFiles.filter((f) => /\.tsx$/.test(f))) {
    const text = readFileSync(path.join(root, f), 'utf8');
    if (extractSnippets(text).length > 0 || text.length <= PLAIN_DEMO_LIMIT) files.push(f);
  }
  return files;
}

/** Starter and demo code the server can return. Read once, at start. */
export class ExampleStore {
  readonly examples: Example[] = [];

  constructor(readonly root: string) {
    for (const f of selectExampleFiles(root)) {
      const text = readFileSync(path.join(root, f), 'utf8');
      const kind = f.startsWith(STARTERS) ? 'starter' : 'demo';
      const parts = extractSnippets(text);
      const whole = parts.length === 0;
      const joined = whole ? text.trim() : parts.join('\n\n// ...\n\n');
      const { code, trimmed } = trim(joined, EXAMPLE_LIMIT);
      const segs = f.split('/');
      const title = kind === 'starter' ? words(`${segs[2]} ${segs.at(-1)!.replace(/\.[a-z]+$/, '')}`) : words(segs.at(-1)!.replace(/Demo\.tsx$|\.tsx$/, ''));
      this.examples.push({ path: f, kind, title, code, trimmed: trimmed || !whole });
    }
  }

  /** The examples that best match some words, best first. The path and title count most, then the code. */
  search(query: string, limit = 3): Example[] {
    const ws = query.toLowerCase().split(/[^\p{L}\p{N}_$]+/u).filter((w) => w.length > 1);
    if (ws.length === 0) return [];
    const scored: Array<{ ex: Example; score: number }> = [];
    for (const ex of this.examples) {
      const head = `${ex.title} ${ex.path}`.toLowerCase();
      const body = ex.code.toLowerCase();
      let score = 0;
      let matched = 0;
      for (const w of ws) {
        const inHead = head.split(w).length - 1;
        const inBody = body.split(w).length - 1;
        if (inHead + inBody > 0) matched++;
        score += inHead * 8 + Math.min(inBody, 10);
      }
      if (matched > 0) scored.push({ ex, score: score * matched * matched });
    }
    return scored
      .sort((a, b) => b.score - a.score || a.ex.path.localeCompare(b.ex.path))
      .slice(0, limit)
      .map((s) => s.ex);
  }
}
