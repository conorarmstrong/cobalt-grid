/**
 * Copies text with a hidden textarea and `document.execCommand('copy')`, for pages that have no
 * async clipboard, such as an http page. Must run inside a user gesture. Returns whether it worked.
 */
export function copyWithTextarea(text: string): boolean {
  if (typeof document === 'undefined' || !document.body || typeof document.execCommand !== 'function') return false;
  const previous = document.activeElement as HTMLElement | null;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.tabIndex = -1;
  area.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;pointer-events:none;';
  document.body.appendChild(area);
  let ok: boolean;
  try {
    area.select();
    area.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  previous?.focus?.();
  return ok;
}

/** Writes text to the clipboard: the async API when there is one, else the textarea fallback. */
export async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused. Try the fallback below.
  }
  return copyWithTextarea(text);
}
