import { existsSync, readdirSync, readFileSync, lstatSync } from 'node:fs';
import path from 'node:path';

/** One heading and the text under it, up to the next heading. */
export interface Section {
  doc: string;
  /** Headings from the top of the file down to this one, joined by ` > `. */
  path: string;
  heading: string;
  level: number;
  text: string;
}

export interface Doc {
  /** Name relative to the docs folder, such as `API.md` or `guides/angular.md`. */
  name: string;
  title: string;
  text: string;
  sections: Section[];
}

export interface ApiHit {
  name: string;
  doc: string;
  section: string;
  /** The table row, or the heading line, that names it. */
  line: string;
}

function walk(dir: string, base = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir).sort()) {
    const rel = base ? `${base}/${entry}` : entry;
    const full = path.join(dir, entry);
    // A link could lead outside the docs, or round in a loop, so links are skipped
    const info = lstatSync(full);
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) out.push(...walk(full, rel));
    else if (entry.endsWith('.md')) out.push(rel);
  }
  return out;
}

export function splitSections(doc: string, text: string): Section[] {
  const sections: Section[] = [];
  const stack: string[] = [];
  let current: Section = { doc, path: '', heading: '', level: 0, text: '' };
  let fence = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence ? /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line) : null;
    if (m) {
      sections.push(current);
      const level = m[1].length;
      stack.length = level - 1;
      stack[level - 1] = m[2];
      current = { doc, path: stack.filter(Boolean).join(' > '), heading: m[2], level, text: line + '\n' };
    } else {
      current.text += line + '\n';
    }
  }
  sections.push(current);
  return sections.filter((s) => s.text.trim() !== '');
}

/** The docs the server can show. Read once, at start. */
export class DocStore {
  readonly docs: Doc[] = [];
  private apiIndex: ApiHit[] | null = null;

  /**
   * `docsDir` is the repository's `docs` folder, or the copy bundled in a package. A skill file at
   * `../skills/cobalt-grid/SKILL.md` is served too when it exists. In the bundled copy the skill is
   * inside the folder, at `skills/cobalt-grid/SKILL.md`.
   */
  constructor(readonly docsDir: string) {
    const files: Array<{ name: string; full: string }> = walk(docsDir)
      .filter((n) => !n.startsWith('handoffs/') && !n.startsWith('assets/'))
      .map((name) => ({ name, full: path.join(docsDir, name) }));
    const skill = path.join(docsDir, '..', 'skills', 'cobalt-grid', 'SKILL.md');
    if (existsSync(skill) && !files.some((f) => f.name === 'skills/cobalt-grid/SKILL.md')) files.push({ name: 'skills/cobalt-grid/SKILL.md', full: skill });
    for (const f of files) {
      const text = readFileSync(f.full, 'utf8');
      const sections = splitSections(f.name, text);
      const title = sections.find((s) => s.level === 1)?.heading ?? f.name;
      this.docs.push({ name: f.name, title, text, sections });
    }
  }

  get(name: string): Doc | undefined {
    const wanted = name.trim().replace(/^\.?\//, '').toLowerCase();
    return (
      this.docs.find((d) => d.name.toLowerCase() === wanted) ??
      this.docs.find((d) => d.name.toLowerCase() === `${wanted}.md`)
    );
  }

  /** Sections that match the words of the query, best first. Headings count five times as much as text. */
  search(query: string, limit = 8): Array<{ section: Section; score: number }> {
    const words = query.toLowerCase().split(/[^\p{L}\p{N}_$.]+/u).filter((w) => w.length > 1);
    if (words.length === 0) return [];
    const scored: Array<{ section: Section; score: number }> = [];
    for (const doc of this.docs) {
      for (const section of doc.sections) {
        const heading = section.path.toLowerCase();
        const body = section.text.toLowerCase();
        let score = 0;
        let matched = 0;
        for (const w of words) {
          const inBody = body.split(w).length - 1;
          const inHeading = heading.split(w).length - 1;
          if (inBody + inHeading > 0) matched++;
          score += Math.min(inBody, 10) + inHeading * 5;
        }
        if (matched === 0) continue;
        // Sections that hold every word beat sections that hold one word often.
        score *= matched * matched;
        scored.push({ section, score });
      }
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Looks up an exported name, prop, method, type or locale key. Exact matches first, then prefixes, then substrings. */
  findApi(name: string, limit = 20): ApiHit[] {
    const wanted = name.trim().replace(/\(.*$/, '').toLowerCase();
    if (!wanted) return [];
    const index = this.buildApiIndex();
    const rank = (h: ApiHit) => {
      const n = h.name.toLowerCase();
      return n === wanted ? 0 : n.endsWith(`.${wanted}`) ? 1 : n.startsWith(wanted) ? 2 : n.includes(wanted) ? 3 : -1;
    };
    return index
      .map((hit) => ({ hit, r: rank(hit) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r)
      .slice(0, limit)
      .map((x) => x.hit);
  }

  private buildApiIndex(): ApiHit[] {
    if (this.apiIndex) return this.apiIndex;
    const hits: ApiHit[] = [];
    const api = this.get('API.md');
    for (const section of api?.sections ?? []) {
      let fence = false;
      for (const line of section.text.split('\n')) {
        if (/^\s*(```|~~~)/.test(line)) fence = !fence;
        if (fence) continue;
        // A table row starts with the name in backticks: | `name(args)` | ... or | `a`, `b` | ...
        const row = /^\|\s*((?:`[^`]+`(?:\s*,\s*)?)+)\s*\|/.exec(line);
        if (row) {
          for (const m of row[1].matchAll(/`([^`]+)`/g)) {
            const id = m[1].replace(/^<|>$/g, '').replace(/[<(].*$/, '').replace(/[?:].*$/, '').trim();
            if (/^[\p{L}_$][\p{L}\p{N}_$.-]*$/u.test(id)) hits.push({ name: id, doc: 'API.md', section: section.path, line: line.trim() });
          }
        } else if (section.heading && line.startsWith('#')) {
          for (const m of line.matchAll(/`([^`]+)`/g)) hits.push({ name: m[1], doc: 'API.md', section: section.path, line: line.trim() });
        }
      }
    }
    this.apiIndex = hits;
    return hits;
  }
}
