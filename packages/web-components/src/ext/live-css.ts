import type { PartCx } from './host.js';

/**
 * A style sheet of the part's own that it can write again, for rules that follow the layout. A constructable sheet needs no allowance in a strict
 * `style-src` policy. Where the browser has none, a `<style>` element takes its place, with the element's `nonce`.
 */
export function liveCss(cx: PartCx): { set(css: string): void; remove(): void } {
  let sheet: CSSStyleSheet | null = null;
  let style: HTMLStyleElement | null = null;
  const root = cx.root;
  return {
    set(css) {
      if (!sheet && !style) {
        try {
          if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in root && typeof CSSStyleSheet.prototype.replaceSync === 'function') {
            sheet = new CSSStyleSheet();
            root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
          }
        } catch {
          sheet = null;
        }
        if (!sheet) {
          style = document.createElement('style');
          const nonce = cx.el.getAttribute('nonce');
          if (nonce) style.setAttribute('nonce', nonce);
          root.append(style);
        }
      }
      if (sheet) sheet.replaceSync(css);
      else style!.textContent = css;
    },
    remove() {
      if (sheet) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
      style?.remove();
      sheet = null;
      style = null;
    },
  };
}
