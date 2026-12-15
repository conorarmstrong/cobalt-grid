import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridColumn } from '../index.js';
import { safeSrc } from '../components/grid/CellContent.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = Record<string, unknown>;
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

function mount(rows: Rec[], columns: CobaltGridColumn<Rec>[]) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() => root.render(<CobaltGrid<Rec> rows={rows} columns={columns} />));
  return el;
}

it('draws an array as tags with option labels and colours', () => {
  const el = mount([{ t: ['a', 'zz'] }], [
    { key: 't', title: 'T', dataType: 'tags', options: [{ value: 'a', label: 'Alpha', color: '#ff0000' }] },
  ]);
  const tags = el.querySelectorAll('.cg-tag');
  expect([...tags].map((t) => t.textContent)).toEqual(['Alpha', 'zz']);
  expect((tags[0] as HTMLElement).style.getPropertyValue('--cg-badge-color')).toBe('#ff0000');
  expect(el.querySelector('.cg-tags')?.getAttribute('role')).toBe('list');
});

it('draws a link only for a safe address, and plain text otherwise', () => {
  const el = mount(
    [{ u: 'https://example.com/a' }, { u: 'javascript:alert(1)' }, { u: 'java\tscript:alert(1)' }],
    [{ key: 'u', title: 'U', dataType: 'link' }]
  );
  const hrefs = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
  expect(hrefs).toEqual(['https://example.com/a']);
  expect(el.textContent).toContain('javascript:alert(1)');
});

it('draws an image only for a safe address', () => {
  const el = mount(
    [{ p: 'https://x.test/a.png' }, { p: 'javascript:alert(1)' }, { p: 'data:image/svg+xml,<svg onload=alert(1)>' }, { p: '/rel.png' }],
    [{ key: 'p', title: 'P', dataType: 'image' }]
  );
  expect([...el.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['https://x.test/a.png', '/rel.png']);
});

it('checks image addresses', () => {
  expect(safeSrc('HTTPS://a/b.png')).toBe('HTTPS://a/b.png');
  expect(safeSrc('data:image/png;base64,AAAA')).toBeDefined();
  expect(safeSrc('data:text/html,<script>')).toBeUndefined();
  expect(safeSrc(' java\nscript:x')).toBeUndefined();
  expect(safeSrc('vbscript:x')).toBeUndefined();
  expect(safeSrc('')).toBeUndefined();
});

it('draws an avatar with initials when there is no picture', () => {
  const el = mount([{ n: 'Ada Lovelace' }], [{ key: 'n', title: 'N', dataType: 'avatar' }]);
  expect(el.querySelector('.cg-avatar')?.textContent).toBe('AL');
  expect(el.querySelector('.cg-avatar-cell')?.textContent).toContain('Ada Lovelace');
});

it('runs a button click with the row', () => {
  const onClick = vi.fn();
  const el = mount([{ id: 1, n: 'x' }], [
    { key: 'n', title: 'N' },
    { key: 'go', title: 'Go', dataType: 'button', content: { text: () => 'Open', onClick } },
  ]);
  const btn = el.querySelector<HTMLButtonElement>('button[data-cg-action="button"]')!;
  expect(btn.textContent).toBe('Open');
  act(() => btn.click());
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(onClick.mock.calls[0][0].row.data.n).toBe('x');
});

it('draws masked text as dots', () => {
  const el = mount([{ pw: 'hunter2' }], [{ key: 'pw', title: 'P', dataType: 'masked', content: { keep: 1 } }]);
  expect(el.textContent).not.toContain('hunter');
  expect(el.textContent).toContain('••••••' + '2');
});

it('draws Markdown as elements and never as HTML', () => {
  const el = mount(
    [{ m: '**bold** and `code` <script>alert(1)</script> [ok](https://a.test) [bad](javascript:alert(1))' }],
    [{ key: 'm', title: 'M', dataType: 'markdown' }]
  );
  const cell = el.querySelector('.cg-markdown')!;
  expect(cell.querySelector('strong')?.textContent).toBe('bold');
  expect(cell.querySelector('code')?.textContent).toBe('code');
  expect(cell.querySelector('script')).toBeNull();
  expect(cell.textContent).toContain('<script>alert(1)</script>');
  expect([...cell.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['https://a.test']);
  expect(cell.textContent).toContain('bad');
});

it('treats link and button columns like actions columns for the Enter key', async () => {
  const { hasCellControls } = await import('../components/grid/cellControls.js');
  expect(hasCellControls({ dataType: 'actions' })).toBe(true);
  expect(hasCellControls({ dataType: 'link' })).toBe(true);
  expect(hasCellControls({ dataType: 'button' })).toBe(true);
  expect(hasCellControls({ dataType: 'text' })).toBe(false);
  expect(hasCellControls(undefined)).toBe(false);
});

it.each(['line', 'area', 'bar', 'winloss', 'bullet', 'pie', 'timeline', 'arrows'] as const)('draws a %s sparkline in a cell as an image with a label', async (type) => {
  const el = mount([{ id: 1, t: [3, -1, 4, 0, 2] }], [{ key: 't', title: 'T', dataType: 'sparkline', sparkline: { type, tooltip: true } }]);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  const svg = el.querySelector('.cg-body svg[role="img"]');
  expect(svg?.getAttribute('aria-label')).toBe(type === 'bullet' || type === 'pie' ? 'Sparkline, 5 values, from -1 to 4' : 'Sparkline, 5 points, from -1 to 4, last 2, falling');
  expect(svg?.children.length).toBeGreaterThan(0);
});

it('writes a sparkline label from the data, in the grid locale and the localeText words', async () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={[{ id: 1, t: [1000.5, 2000.5, 3000.5] }]}
        columns={[{ key: 't', title: 'T', dataType: 'sparkline' }]}
        locale="de-DE"
        localeText={{ sparklineSummary: '{label}: {count} Werte, {min} bis {max}, zuletzt {last}, {trend}', sparklineRising: 'steigend' }}
      />
    )
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(el.querySelector('.cg-body svg[role="img"]')?.getAttribute('aria-label')).toBe('Sparkline: 3 Werte, 1.000,5 bis 3.000,5, zuletzt 3.000,5, steigend');
});

it.each(['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x'])(
  'draws no anchor for the address %j in a link cell or a Markdown link',
  async (bad) => {
    const el = mount([{ id: 1, u: bad, m: `[click me](${bad})` }], [
      { key: 'u', title: 'U', dataType: 'link' },
      { key: 'm', title: 'M', dataType: 'markdown' },
    ]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(el.querySelector('.cg-body a')).toBeNull();
    expect(el.querySelector('.cg-body')?.innerHTML).not.toMatch(/href="\s*java/i);
    expect(el.querySelector('.cg-markdown')?.textContent).toContain('click me');
  }
);
