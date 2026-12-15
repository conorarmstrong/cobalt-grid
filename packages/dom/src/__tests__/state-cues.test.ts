import { describe, expect, it } from 'vitest';
import { BODY_CSS } from '../body-css';
import { CELL_FEATURES_CSS, STATE_CUES_CSS } from '../feature-css';
import { HEADER_FEATURE_CSS } from '../header-feature-css';

// The default cues of WCAG 1.4.1 live in the lazy rules, never in the first load, and each carries the opt-out.
describe('default state cues in the generated css', () => {
  it('holds a cue for invalid, rejected, warning, pending and selected rows', () => {
    expect(STATE_CUES_CSS).toMatch(/\.cg-cell-invalid \.cg-cell-text[^{]*\{[^}]*underline wavy/);
    expect(STATE_CUES_CSS).toMatch(/\.cg-cell-rejected \.cg-cell-text[^{]*\{[^}]*underline wavy/);
    expect(STATE_CUES_CSS).toMatch(/\.cg-cell-warning \.cg-cell-text[^{]*\{[^}]*underline dotted/);
    expect(STATE_CUES_CSS).toMatch(/\.cg-cell-pending \.cg-cell-text[^{]*\{[^}]*font-style:italic/);
    expect(STATE_CUES_CSS).toMatch(/\.cg-row-selected[^{]*>\.cg-cell:first-child\{[^}]*inset/);
  });

  it('holds the flash arrows with the cells and the filter line with the header features', () => {
    expect(CELL_FEATURES_CSS).toContain(".cg-flash-up:where(:not(.cg-no-cues *))::before{content:'\\25B2'}");
    expect(CELL_FEATURES_CSS).toContain(".cg-flash-down:where(:not(.cg-no-cues *))::before{content:'\\25BC'}");
    expect(HEADER_FEATURE_CSS).toMatch(/\.cg-header-btn-active:where\(:not\(\.cg-no-cues \*\)\)\{box-shadow:inset 0 -2px 0 currentColor\}/);
  });

  it('keeps them out of the first load and behind cg-no-cues', () => {
    expect(BODY_CSS).not.toContain('cg-no-cues');
    for (const sel of STATE_CUES_CSS.split('{').filter((_, i, a) => i < a.length - 1).map((c) => c.split('}').pop()!)) expect(sel).toContain('.cg-no-cues');
  });
});
