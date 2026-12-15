// The page side of the benchmark. Playwright calls window.__bench. Times come from performance.now() in this page.
import { makeRows, type Adapter, type Row } from './common';

/** ms stops at the DOM change. paintMs stops at the next paint. */
type Pending = { ms: number; paintMs: number; ok: boolean };

declare global {
  interface Window {
    __bench: ReturnType<typeof install>;
    __pending?: Promise<Pending>;
  }
}

const afterPaint = () =>
  new Promise<number>((resolve) => {
    requestAnimationFrame(() => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve(performance.now());
      ch.port2.postMessage(0);
    });
  });

/** The earlier method, kept only to measure its floor: polls every frame, then waits for a paint. Not used for results. */
function pollUntil(pred: () => boolean, t0: () => number, timeoutMs: number): Promise<number> {
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      if (pred()) void afterPaint().then((t1) => resolve(t1 - t0()));
      else if (performance.now() - start > timeoutMs) resolve(NaN);
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/**
 * Resolves when pred() is true. The clock stops in the task that changed the DOM: a MutationObserver callback runs as a
 * microtask right after the mutations, so the time is taken before the next frame and is not rounded up to one. pred is
 * tried at each batch of mutations, never on a frame timer. paintMs is the time of the paint after that, for reference.
 */
function watch(pred: () => boolean, t0: () => number, timeoutMs: number): Promise<Pending> {
  return new Promise((resolve) => {
    let done = false;
    const mo = new MutationObserver(() => check());
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      mo.disconnect();
      resolve({ ms: NaN, paintMs: NaN, ok: false });
    }, timeoutMs);
    function check() {
      if (done) return;
      let ok = false;
      try {
        ok = pred();
      } catch {
        ok = false;
      }
      if (!ok) return;
      done = true;
      const t1 = performance.now();
      mo.disconnect();
      clearTimeout(timer);
      void afterPaint().then((tp) => resolve({ ms: t1 - t0(), paintMs: tp - t0(), ok: true }));
    }
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    check();
  });
}

export function install(adapter: Adapter) {
  let rows: Row[] = [];
  let inputT0 = 0;
  let inputArmed = false;
  const rowsOf = () => rows;
  let edges: { rows: Row[]; lo: number; hi: number } | null = null;
  function scoreEdge(): 'min' | 'max' | 'none' {
    if (!edges || edges.rows !== rows) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const r of rows) {
        const v = r.score as number;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      edges = { rows, lo, hi };
    }
    const text = adapter.cellEl(0, 'score')?.textContent ?? '';
    if (!text.trim()) return 'none';
    const shown = Number(text.replace(/[^0-9.-]/g, ''));
    return shown === edges.lo ? 'min' : shown === edges.hi ? 'max' : 'none';
  }

  const api = {
    load(n: number): number {
      const t = performance.now();
      rows = makeRows(n);
      return performance.now() - t;
    },
    rowCount: () => rows.length,
    /** Mounts the grid and resolves with the time until the first data row is in the DOM. */
    async mount(timeoutMs: number): Promise<Pending> {
      const el = document.getElementById('root')!;
      const t0 = performance.now();
      adapter.mount(el, rowsOf());
      return watch(() => adapter.ready(), () => t0, timeoutMs);
    },
    /** Frame times over a scripted scroll: pixels per frame, for ms. Reverses at the ends. */
    async scroll(pxPerFrame: number, ms: number): Promise<{ frames: number[]; scrolled: number } | null> {
      const el = adapter.scroller();
      if (!el) return null;
      el.scrollTop = 0;
      await afterPaint();
      await afterPaint();
      const frames: number[] = [];
      let dir = 1;
      let moved = 0;
      return new Promise((resolve) => {
        let last = 0;
        let begin = 0;
        const tick = (now: number) => {
          if (!begin) begin = now;
          if (last) frames.push(now - last);
          last = now;
          const max = el.scrollHeight - el.clientHeight;
          let next = el.scrollTop + dir * pxPerFrame;
          if (next >= max) {
            next = max;
            dir = -1;
          } else if (next <= 0) {
            next = 0;
            dir = 1;
          }
          moved += Math.abs(next - el.scrollTop);
          el.scrollTop = next;
          if (now - begin < ms) requestAnimationFrame(tick);
          else {
            el.scrollTop = 0;
            resolve({ frames, scrolled: moved });
          }
        };
        requestAnimationFrame(tick);
      });
    },
    async resetScroll(): Promise<void> {
      const el = adapter.scroller();
      if (el) el.scrollTop = 0;
      await afterPaint();
      await afterPaint();
    },
    firstRowText: () => adapter.firstRowText(),
    rect(kind: 'header' | 'cell', key: string, rowIndex = 0) {
      const el = kind === 'header' ? adapter.headerEl(key) : adapter.cellEl(rowIndex, key);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    cellText: (rowIndex: number, key: string) => adapter.cellEl(rowIndex, key)?.textContent ?? null,
    /**
     * The next input event of this type is the start time. The returned promise is in window.__pending. The check needs
     * the expected value: a cell that reads `text`, or for a sort a first Score cell that is the lowest or highest score
     * and is not what it showed before the click.
     */
    armInput(type: string, key: string | null, pred: 'sortEdge' | { cell: [number, string, string] }, timeoutMs: number): void {
      inputArmed = false;
      const beforeEdge = scoreEdge();
      const handler = (e: Event) => {
        if (key && (e as KeyboardEvent).key !== key) return;
        if (inputArmed) return;
        inputArmed = true;
        inputT0 = e.timeStamp;
      };
      window.addEventListener(type, handler, { capture: true, once: false });
      const test =
        pred === 'sortEdge'
          ? () => {
              if (!inputArmed) return false;
              const e = scoreEdge();
              return e !== 'none' && e !== beforeEdge;
            }
          : () => inputArmed && adapter.cellEl(pred.cell[0], pred.cell[1])?.textContent === pred.cell[2];
      window.__pending = watch(test, () => inputT0, timeoutMs).finally(() => window.removeEventListener(type, handler, true));
    },
    /** Applies a filter through the API and resolves when the first row shows `expect` in the filtered column. */
    async filter(key: string, text: string, expect: string, timeoutMs: number): Promise<Pending & { count: number | null }> {
      const t0 = performance.now();
      adapter.setFilter(key, text);
      const r = await watch(() => adapter.cellEl(0, key)?.textContent === expect, () => t0, timeoutMs);
      return { ...r, count: adapter.visibleRowCount?.() ?? null };
    },
    /** Clears the filter and resolves when the first row shows `expect` again. */
    async clearFilter(key: string, expect: string, timeoutMs: number): Promise<Pending> {
      const t0 = performance.now();
      adapter.clearFilter();
      return watch(() => adapter.cellEl(0, key)?.textContent === expect, () => t0, timeoutMs);
    },
    /**
     * The floor of the earlier method: a plain text change on a scratch element, timed by polling every frame and waiting
     * for a paint. Median of a few tries. Nothing is taken off any result with it.
     */
    async floor(tries = 7): Promise<number> {
      const el = document.createElement('div');
      document.body.appendChild(el);
      const xs: number[] = [];
      for (let i = 0; i < tries; i++) {
        el.textContent = '';
        await afterPaint();
        const t0 = performance.now();
        const want = `f${i}`;
        el.textContent = want;
        xs.push(await pollUntil(() => el.textContent === want, () => t0, 5000));
      }
      el.remove();
      xs.sort((a, b) => a - b);
      return xs[xs.length >> 1];
    },
    /** Whether the first row holds the lowest or the highest score, so a sort of the score column can be checked. */
    scoreEdge,
    rowCountInView: () => adapter.visibleRowCount?.() ?? null,
    domNodes: () => document.getElementsByTagName('*').length,
  };
  window.__bench = api;
  return api;
}
