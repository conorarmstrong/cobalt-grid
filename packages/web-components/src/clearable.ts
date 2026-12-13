import { el } from './dom.js';

/**
 * Wraps a text box with a small button that empties it, and returns the wrapper. The box needs a placeholder: the button is hidden by
 * CSS while the placeholder shows, so it follows the text however it was set. `clear` runs when the button is pressed. The styles
 * are `.clr` in the part that calls this.
 */
export function clearable(input: HTMLInputElement, label: string, clear: () => void): HTMLElement {
  const wrap = el('span', 'clr');
  const btn = el('button', 'clr-btn', { type: 'button', 'aria-label': label, title: label, tabindex: '-1' });
  btn.textContent = '×';
  input.replaceWith(wrap);
  wrap.append(input, btn);
  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', clear);
  return wrap;
}
