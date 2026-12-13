/**
 * Firefox fires copy, cut and paste only when text is selected or an editable element has focus, so the grid
 * body never sees them. The keydown path arms this fallback for Mod+C, Mod+X and Mod+V. If the browser then
 * delivers the clipboard event, the event handler calls `disarm` and nothing else happens. If it does not,
 * the fallback runs through the async Clipboard API once the event has had its chance.
 */
export interface ClipboardKeyHandlers {
  /** Plain text and HTML for the current selection, or null when there is nothing to copy. `kind` is `'x'` for a cut. */
  read: (kind: 'c' | 'x') => { text: string; html: string | null } | null;
  /** Called after a cut has reached the clipboard. */
  onCut: () => void;
  onPasteText: (text: string) => void;
  /** The browser refused, or has no clipboard to offer. */
  onFail: () => void;
}

export type ClipboardKeyKind = 'c' | 'x' | 'v';

const WAIT_MS = 10;

export class ClipboardKeys {
  // One timer per chord, so a quick paste does not cancel a pending copy
  #timers: Partial<Record<ClipboardKeyKind, ReturnType<typeof setTimeout>>> = {};

  #handlers: () => ClipboardKeyHandlers;

  /** Takes a function that returns the current handlers, which may change between calls */
  constructor(handlers: () => ClipboardKeyHandlers) {
    this.#handlers = handlers;
  }

  /** Call from the copy, cut or paste event handler. Copy and cut share a timer slot with their key. */
  public disarm(...kinds: ClipboardKeyKind[]): void {
    for (const k of kinds) {
      clearTimeout(this.#timers[k]);
      delete this.#timers[k];
    }
  }

  /** Call from keydown for a Mod+C, Mod+X or Mod+V chord. Does not prevent the default action. */
  public arm(kind: ClipboardKeyKind): void {
    this.disarm(kind);
    this.#timers[kind] = setTimeout(() => {
      delete this.#timers[kind];
      const h = this.#handlers();
      const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
      if (!clip) {
        h.onFail();
        return;
      }
      if (kind === 'v') {
        clip
          .readText()
          .then((text) => this.#handlers().onPasteText(text))
          .catch(() => this.#handlers().onFail());
        return;
      }
      const data = h.read(kind);
      if (!data) return;
      const plain = () => clip.writeText(data.text);
      const Item = typeof ClipboardItem === 'undefined' ? undefined : ClipboardItem;
      const rich =
        Item && data.html !== null
          ? clip.write([
              new Item({
                'text/plain': new Blob([data.text], { type: 'text/plain' }),
                'text/html': new Blob([data.html ?? ''], { type: 'text/html' }),
              }),
            ])
          : plain();
      // Clear on cut only once the clipboard holds the data
      rich
        .catch(plain)
        .then(() => {
          if (kind === 'x') this.#handlers().onCut();
        })
        .catch(() => this.#handlers().onFail());
    }, WAIT_MS);
  }
}
