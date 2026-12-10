import { describe, it, expect } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

describe('<cobalt-grid theme="auto">', () => {
  it('styles the host for the light scheme with a media query, so it follows the system', () => {
    defineCobaltGridElement();
    const el = document.createElement('cobalt-grid') as CobaltGridElement;
    el.setAttribute('theme', 'auto');
    document.body.appendChild(el);
    const css = Array.from(el.shadowRoot!.querySelectorAll('style')).map((s) => s.textContent).join('');
    expect(css).toMatch(/@media \(prefers-color-scheme: light\)\s*\{\s*:host\(\[theme="auto"\]\)/);
    expect(el.getAttribute('theme')).toBe('auto');
    el.remove();
  });
});
