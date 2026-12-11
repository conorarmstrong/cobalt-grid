/**
 * Adds CSS to a shadow root so that a strict `style-src` policy accepts it. A constructable style sheet
 * is not an inline style, so it needs no allowance. Where the browser lacks them, a `<style>` element
 * is added, with the page's `nonce` so a policy that lists it lets the element through.
 */
export function addShadowCss(shadow: ShadowRoot, css: string, nonce?: string): void {
  const Sheet = typeof CSSStyleSheet === 'undefined' ? undefined : CSSStyleSheet;
  if (Sheet && 'adoptedStyleSheets' in shadow && typeof Sheet.prototype.replaceSync === 'function') {
    try {
      const sheet = new Sheet();
      sheet.replaceSync(css);
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
      return;
    } catch {
      // A sheet the browser will not take falls through to the element
    }
  }
  const style = document.createElement('style');
  if (nonce) style.setAttribute('nonce', nonce);
  style.textContent = css;
  shadow.appendChild(style);
}
