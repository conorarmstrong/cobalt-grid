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
  #timers: Partial<Record<Kind, ReturnType<typeof setTimeout>>> = {};

  #handlers: ClipboardKeyHandlers;

  constructor(handlers: ClipboardKeyHandlers) {
    this.#handlers = handlers;
  }

  public disarm(...kinds: Kind[]): void {
    for (const k of kinds) {
      clearTimeout(this.#timers[k]);
      delete this.#timers[k];
    }
  }

  public arm(kind: Kind): void {
    this.disarm(kind);
    this.#timers[kind] = setTimeout(() => {
      delete this.#timers[kind];
      const h = this.#handlers;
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
