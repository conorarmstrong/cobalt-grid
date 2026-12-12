import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CobaltGridElement } from '../index';

let tag = 0;

async function fresh(failTheme = false) {
  vi.resetModules();
  if (failTheme) {
    vi.doMock('../themes', () => {
      throw new Error('offline');
    });
  } else {
    vi.doUnmock('../themes');
  }
  const core = await import('@cobalt-grid/core/internal');
  const parts = await import('../parts');
  const lib = await import('../index');
  const name = `theme-grid-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const mount = (theme?: string) => {
    const el = document.createElement(name) as CobaltGridElement;
    if (theme) el.setAttribute('theme', theme);
    document.body.appendChild(el);
    return el;
  };
  const css = (el: CobaltGridElement) => Array.from(el.shadowRoot!.querySelectorAll('style')).map((s) => s.textContent).join('');
  return { core, parts, lib, mount, css };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('<cobalt-grid> loading themes', () => {
  it('loads nothing for the default, alpine or auto theme', async () => {
    const { parts, mount, css } = await fresh();
    for (const theme of [undefined, 'obsidian', 'alpine', 'auto']) mount(theme);
    await Promise.resolve();
    expect(parts.themesPart.status()).toBe('idle');
    expect(css(mount('alpine'))).toContain(':host([theme="alpine"])');
  });

  it('keeps the other themes out of the first load', async () => {
    const { mount, css } = await fresh();
    const text = css(mount());
    for (const name of ['paper', 'midnight', 'liquid-glass', 'compact-terminal', 'high-contrast']) expect(text).not.toContain(`theme="${name}"`);
  });

  it('adds the CSS of a theme set by attribute once its part arrives', async () => {
    const { parts, mount, css } = await fresh();
    const el = mount('midnight');
    expect(css(el)).not.toContain('theme="midnight"');
    await vi.waitFor(() => expect(parts.themesPart.status()).toBe('ready'));
    await vi.waitFor(() => expect(css(el)).toContain(':host([theme="midnight"])'));
  });

  it('serves every grid on the page, and one that comes later', async () => {
    const { parts, mount, css } = await fresh();
    const a = mount('paper');
    const b = mount('high-contrast');
    await vi.waitFor(() => expect(css(a)).toContain('theme="paper"'));
    expect(css(b)).toContain('theme="high-contrast"');
    expect(parts.themesPart.status()).toBe('ready');
    const c = mount('compact-terminal');
    expect(css(c)).toContain('theme="compact-terminal"');
  });

  it('picks up a theme changed at run time', async () => {
    const { mount, css } = await fresh();
    const el = mount();
    el.setAttribute('theme', 'liquid-glass');
    await vi.waitFor(() => expect(css(el)).toContain('theme="liquid-glass"'));
  });

  it('adds its CSS only once', async () => {
    const { mount, css } = await fresh();
    const el = mount('paper');
    await vi.waitFor(() => expect(css(el)).toContain('theme="paper"'));
    el.setAttribute('theme', 'midnight');
    el.setAttribute('theme', 'paper');
    expect(css(el).split(':host([theme="paper"])').length).toBe(2);
  });

  it('preload loads the themes part', async () => {
    const { parts, lib } = await fresh();
    await lib.preload('themes');
    expect(parts.themesPart.status()).toBe('ready');
  });

  it('leaves the default theme, without a throw, when the part cannot load', async () => {
    const { parts, mount, css } = await fresh(true);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const el = mount('paper');
    await vi.waitFor(() => expect(parts.themesPart.status()).toBe('failed'));
    expect(css(el)).not.toContain('theme="paper"');
    expect(css(el)).toContain(':host{');
    expect(error).toHaveBeenCalled();
  });
});

describe('the list of themes that load later', () => {
  it('names exactly the themes in the late part', async () => {
    const { LATE_THEMES } = await import('../styles');
    const { LATE_THEME_VARS } = await import('../theme-vars-late');
    expect([...LATE_THEMES].sort()).toEqual(Object.keys(LATE_THEME_VARS).sort());
  });
});
