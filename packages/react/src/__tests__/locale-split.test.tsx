import React, { act } from 'react';
import { createRoot as makeRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const src = resolve(__dirname, '../../locales-src');
const json = (f: string) => JSON.parse(readFileSync(resolve(src, f), 'utf8'));
const codes = Object.keys(json('languages.json'));

const columns = [{ key: 'a', title: 'A' }];
const rows = [{ id: 1, a: 1 }];

const roots: Root[] = [];
const createRoot = (el: HTMLElement) => {
  const r = makeRoot(el);
  const unmount = r.unmount.bind(r);
  let gone = false;
  r.unmount = () => {
    if (!gone) unmount();
    gone = true;
  };
  roots.push(r);
  return r;
};

// The strings are module state, so each test loads the modules again
async function fresh() {
  vi.resetModules();
  const [grid, locale, keys, lazy] = await Promise.all([
    import('../components/CobaltGrid.js'),
    import('../components/grid/locale.js'),
    import('../components/grid/locale.js'),
    import('../components/lazyParts.js'),
  ]);
  const { preloadLocale } = await import('../components/grid/localePreload.js');
  const { de } = await import('../locales/de.js');
  return { ...grid, ...locale, ...keys, preload: lazy.preload, preloadLocale, de };
}

const german = (await import('../locales/lazy/de.js')).deLazy;
// A pause, for the tests that check something did not happen
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
// Waits until a lazy load has landed, however long a busy machine takes
async function until(done: () => boolean, what: string) {
  const end = Date.now() + 10_000;
  while (!done()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
  }
}
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  // A test that failed part way must not leave its grid loading packs into the next test
  for (const r of roots.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('a split pack', () => {
  it.each(codes)('is the old whole pack when the two halves are joined: %s', async (code) => {
    const keys = json('keys.json');
    const whole = json(`${code}.json`);
    delete whole._meta;
    const pack = (await import(`../locales/${code}.ts`))[code];
    const { LAZY_PACK } = await import('../components/grid/locale.js');
    const lazy = await pack[LAZY_PACK]();
    expect(Object.keys(pack).sort()).toEqual([...keys.core].sort());
    expect(Object.keys(lazy).sort()).toEqual([...keys.lazy].sort());
    expect({ ...Object.fromEntries(Object.entries(pack)), ...lazy }).toEqual(whole);
  });

  it('keeps the loader when a pack is spread to add a string', async () => {
    const { de, LAZY_PACK } = await fresh();
    const mine = { ...de, clearFilters: 'Weg' };
    expect(mine[LAZY_PACK]).toBe(de[LAZY_PACK]);
    expect(Object.keys(mine)).not.toContain(String(LAZY_PACK));
  });
});

describe('localeText as an object, the old way', () => {
  it('shows the core half at once and the lazy half after a part has loaded', async () => {
    const { CobaltGrid, de, preload, createTranslator, LAZY_PACK } = await fresh();
    const loader = vi.fn(de[LAZY_PACK]!);
    const pack = { ...de, [LAZY_PACK]: loader };
    const root = createRoot(host);
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} localeText={pack} />));
    expect(host.innerHTML).toContain(de.searchPlaceholder);
    // No part has loaded, so the lazy half has not been fetched
    await flush();
    expect(loader).not.toHaveBeenCalled();
    const t = createTranslator(pack);
    expect(t('clearSort')).not.toBe(german.clearSort);
    await act(async () => void (await preload('menus')));
    expect(loader).toHaveBeenCalledTimes(1);
    expect(t('clearSort')).toBe(german.clearSort);
    act(() => root.unmount());
  });

  it('loads the lazy half at once when a part has loaded before the pack is set', async () => {
    const { CobaltGrid, de, preload, createTranslator } = await fresh();
    await preload('menus');
    const root = createRoot(host);
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} />));
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} localeText={de} />));
    await until(() => createTranslator(de)('clearSort') === german.clearSort, 'the lazy half');
    expect(createTranslator(de)('clearSort')).toBe(german.clearSort);
    act(() => root.unmount());
  });

  it('lets the strings of the caller win over the pack', async () => {
    const { de, preloadLocale, createTranslator } = await fresh();
    await preloadLocale('de');
    const t = createTranslator({ ...de, clearSort: 'Mine', clearFilters: 'Mein' });
    expect(t('clearSort')).toBe('Mine');
    expect(t('clearFilters')).toBe('Mein');
    expect(t('pinLeft')).toBe(german.pinLeft);
  });
});

describe('localeText as a language code', () => {
  it('shows English until the pack arrives, then German', async () => {
    const { CobaltGrid } = await fresh();
    const root = createRoot(host);
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} localeText="de" />));
    expect(host.innerHTML).toContain('Search all columns');
    await until(() => host.innerHTML.includes('Alle Spalten durchsuchen'), 'the German pack');
    expect(host.innerHTML).toContain('Alle Spalten durchsuchen');
    expect(host.innerHTML).not.toContain('Search all columns');
    act(() => root.unmount());
  });

  it('changes language when the code changes', async () => {
    const { CobaltGrid } = await fresh();
    const root = createRoot(host);
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} localeText="de" />));
    await until(() => host.innerHTML.includes('Alle Spalten durchsuchen'), 'the German pack');
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} localeText="fr" />));
    const french = (await import('../locales/fr.js')).fr.searchPlaceholder;
    await until(() => host.innerHTML.includes(french), 'the French pack');
    expect(host.innerHTML).toContain(french);
    expect(host.innerHTML).not.toContain('Alle Spalten');
    act(() => root.unmount());
  });

  it('loads the lazy half with the first part', async () => {
    const { CobaltGrid, preload, createTranslator, packCore } = await fresh();
    const root = createRoot(host);
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} localeText="de" />));
    await until(() => packCore.get('de') !== undefined, 'the German pack');
    await act(async () => void (await preload('menus')));
    expect(createTranslator(packCore.get('de'))('clearSort')).toBe(german.clearSort);
    act(() => root.unmount());
  });

  it('shows the pack on the first render after preloadLocale, with no English', async () => {
    const { CobaltGrid, preloadLocale, createTranslator, packCore } = await fresh();
    await expect(preloadLocale('de')).resolves.toBeUndefined();
    const html = renderToStaticMarkup(<CobaltGrid rows={rows} columns={columns} localeText="de" />);
    expect(html).toContain('Alle Spalten durchsuchen');
    // Both halves came, so a lazy string is German too
    expect(createTranslator(packCore.get('de'))('clearSort')).toBe(german.clearSort);
  });

  it('keeps English and warns in development for a code that is not a pack', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { CobaltGrid, preloadLocale } = await fresh();
    const root = createRoot(host);
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} localeText={'xx' as never} />));
    await until(() => warn.mock.calls.some((c) => String(c[0]).includes('Unknown localeText "xx"')), 'the warning');
    expect(host.innerHTML).toContain('Search all columns');
    expect(warn.mock.calls.some((c) => String(c[0]).includes('Unknown localeText "xx"'))).toBe(true);
    await expect(preloadLocale('yy' as never)).resolves.toBeUndefined();
    act(() => root.unmount());
  });

  it('stays silent in production for a code that is not a pack', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { CobaltGrid } = await fresh();
    const root = createRoot(host);
    act(() => root.render(<CobaltGrid rows={rows} columns={columns} localeText={'xx' as never} />));
    await flush();
    expect(warn).not.toHaveBeenCalled();
    expect(host.innerHTML).toContain('Search all columns');
    act(() => root.unmount());
  });
});
