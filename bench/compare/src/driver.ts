// The page side of the benchmark. Playwright calls window.__bench. Times come from performance.now() in this page.
import { makeRows, type Adapter, type Row } from './common';

type Pending = { ms: number; ok: boolean };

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

/** Polls every frame. Resolves with the time of the first paint after pred() turned true. */
function until(pred: () => boolean, t0: () => number, timeoutMs: number): Promise<Pending> {
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      let ok = false;
      try {
        ok = pred();
      } catch {
        ok = false;
      }
      if (ok) {
        void afterPaint().then((t1) => resolve({ ms: t1 - t0(), ok: true }));
      } else if (performance.now() - start > timeoutMs) {
        resolve({ ms: NaN, ok: false });
      } else {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });
}

export function install(adapter: Adapter) {
  let rows: Row[] = [];
  let inputT0 = 0;
  let inputArmed = false;
  const rowsOf = () => rows;

  const api = {
    load(n: number): number {
      const t = performance.now();
      rows = makeRows(n);
      return performance.now() - t;
    },
    rowCount: () => rows.length,
    /** Mounts the grid and resolves with the time until the first data row is painted. */
    async mount(timeoutMs: number): Promise<Pending> {
      const el = document.getElementById('root')!;
      const t0 = performance.now();
      adapter.mount(el, rowsOf());
      return until(() => adapter.ready(), () => t0, timeoutMs);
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
    /** The next input event of this type is the start time. The returned promise is in window.__pending. */
    armInput(type: string, key: string | null, pred: 'rowChanged' | { cell: [number, string, string] }, timeoutMs: number): void {
      inputArmed = false;
      const before = adapter.firstRowText();
      const handler = (e: Event) => {
        if (key && (e as KeyboardEvent).key !== key) return;
        if (inputArmed) return;
        inputArmed = true;
        inputT0 = e.timeStamp;
      };
      window.addEventListener(type, handler, { capture: true, once: false });
      const test =
        pred === 'rowChanged'
          ? () => inputArmed && adapter.firstRowText() !== before
          : () => inputArmed && adapter.cellEl(pred.cell[0], pred.cell[1])?.textContent === pred.cell[2];
      window.__pending = until(test, () => inputT0, timeoutMs).finally(() => window.removeEventListener(type, handler, true));
    },
    /** Applies a filter through the API and resolves with the time to the paint that shows other rows. */
    async filter(key: string, text: string, timeoutMs: number): Promise<Pending & { count: number | null }> {
      const before = adapter.firstRowText();
      const t0 = performance.now();
      adapter.setFilter(key, text);
      const r = await until(() => adapter.firstRowText() !== before, () => t0, timeoutMs);
      return { ...r, count: adapter.visibleRowCount?.() ?? null };
    },
    async clearFilter(timeoutMs: number): Promise<Pending> {
      const before = adapter.firstRowText();
      const t0 = performance.now();
      adapter.clearFilter();
      return until(() => adapter.firstRowText() !== before, () => t0, timeoutMs);
    },
    /** Whether the first row holds the lowest or the highest score, so a sort of the score column can be checked. */
    scoreEdge(): 'min' | 'max' | 'none' {
      let lo = Infinity;
      let hi = -Infinity;
      for (const r of rows) {
        const v = r.score as number;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      const shown = Number((adapter.cellEl(0, 'score')?.textContent ?? '').replace(/[^0-9.-]/g, ''));
      return shown === lo ? 'min' : shown === hi ? 'max' : 'none';
    },
    rowCountInView: () => adapter.visibleRowCount?.() ?? null,
    domNodes: () => document.getElementsByTagName('*').length,
  };
  window.__bench = api;
  return api;
}
