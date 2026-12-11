/**
 * Copies text with a hidden textarea and `document.execCommand('copy')`, for pages that have no
 * async clipboard, such as an http page. Must run inside a user gesture. Returns whether it worked.
 */
function copyWithTextarea(text: string): boolean {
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

export interface ClipboardKeyHandlers {
  /** Plain text and HTML for the selection, or null when there is nothing to copy */
  read(): { text: string; html: string } | null;
  /** Called after a cut has reached the clipboard */
  onCut(): void;
  onPasteText(text: string): void;
  /** The browser refused, or has no clipboard to offer */
  onFail(): void;
}

type Kind = 'c' | 'x' | 'v';

const WAIT_MS = 10;

/**
 * Firefox fires copy, cut and paste only when text is selected or an editable element has focus, so
 * the grid never sees them. The keydown path arms this fallback for Mod+C, Mod+X and Mod+V. If the
 * browser then delivers the clipboard event, `disarm` cancels it. If it does not, the fallback runs
 * through the async Clipboard API.
 */
export class ClipboardKeys {
  private timers: Partial<Record<Kind, ReturnType<typeof setTimeout>>> = {};

  constructor(private handlers: ClipboardKeyHandlers) {}

  public disarm(...kinds: Kind[]): void {
    for (const k of kinds) {
      clearTimeout(this.timers[k]);
      delete this.timers[k];
    }
  }

  public arm(kind: Kind): void {
    this.disarm(kind);
    this.timers[kind] = setTimeout(() => {
      delete this.timers[kind];
      const h = this.handlers;
      const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
      if (!clip) {
        h.onFail();
        return;
      }
      if (kind === 'v') {
        clip.readText().then((text) => h.onPasteText(text), () => h.onFail());
        return;
      }
      const data = h.read();
      if (!data) return;
      const plain = () => clip.writeText(data.text);
      const Item = typeof ClipboardItem === 'undefined' ? undefined : ClipboardItem;
      const rich = Item
        ? clip.write([
            new Item({
              'text/plain': new Blob([data.text], { type: 'text/plain' }),
              'text/html': new Blob([data.html], { type: 'text/html' }),
            }),
          ])
        : plain();
      // Clear on cut only once the clipboard holds the data
      rich
        .catch(plain)
        .then(() => {
          if (kind === 'x') h.onCut();
        })
        .catch(() => h.onFail());
    }, WAIT_MS);
  }
}
