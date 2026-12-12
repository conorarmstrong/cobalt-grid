import { useCallback, useEffect, useRef } from 'react';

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

const WAIT_MS = 10;

type Kind = 'c' | 'x' | 'v';

export function useClipboardKeys(handlers: ClipboardKeyHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  // One timer per chord, so a quick paste does not cancel a pending copy
  const timers = useRef<Partial<Record<Kind, ReturnType<typeof setTimeout>>>>({});

  /** Call from the copy, cut or paste event handler. Copy and cut share a timer slot with their key. */
  const disarm = useCallback((...kinds: Kind[]) => {
    for (const k of kinds) {
      clearTimeout(timers.current[k]);
      delete timers.current[k];
    }
  }, []);

  useEffect(() => () => disarm('c', 'x', 'v'), [disarm]);

  /** Call from keydown for a Mod+C, Mod+X or Mod+V chord. Does not prevent the default action. */
  const arm = useCallback(
    (kind: Kind) => {
      disarm(kind);
      timers.current[kind] = setTimeout(() => {
        delete timers.current[kind];
        const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
        if (!clip) {
          ref.current.onFail();
          return;
        }
        if (kind === 'v') {
          clip
            .readText()
            .then((text) => ref.current.onPasteText(text))
            .catch(() => ref.current.onFail());
          return;
        }
        const data = ref.current.read(kind);
        if (!data) return;
        const plain = () => clip.writeText(data.text);
        const Item = typeof ClipboardItem === 'undefined' || data.html === null ? undefined : ClipboardItem;
        const rich = Item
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
            if (kind === 'x') ref.current.onCut();
          })
          .catch(() => ref.current.onFail());
      }, WAIT_MS);
    },
    [disarm]
  );

  return { arm, disarm };
}
