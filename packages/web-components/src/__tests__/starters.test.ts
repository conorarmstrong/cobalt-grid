import { describe, it, expect } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
// @ts-expect-error plain JavaScript module from the starter project
import { columns, rows } from '../../../../examples/starters/vanilla-web-component/src/data.js';
import { S } from '../../../../e2e/element-selectors';

describe('vanilla-web-component starter', () => {
  it('keeps every total equal to qty * price after the user sorts a column', () => {
    defineCobaltGridElement();
    const el = document.createElement('cobalt-grid') as CobaltGridElement;
    document.body.appendChild(el);
    el.columns = columns;
    el.rows = structuredClone(rows);

    for (const title of ['Name', 'Qty', 'Price', 'Total']) {
      const heads = Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('[role="columnheader"]'));
      heads.find((h) => h.textContent?.includes(title))?.click();
      const trs = Array.from(el.shadowRoot!.querySelectorAll(`${S.body} ${S.row}`));
      const data = trs
        .map((r) => Array.from(r.querySelectorAll('[role="gridcell"]')).map((c) => c.textContent?.trim() ?? ''))
        .filter((c) => c.length >= 4);
      expect(data.length).toBe(3);
      for (const c of data) {
        expect(Number(c[3])).toBeCloseTo(Number(c[1]) * Number(c[2]), 5);
      }
    }
    el.remove();
  });
});
