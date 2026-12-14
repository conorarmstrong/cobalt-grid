// Decides when the touch code downloads, so the first load holds none of it: on a device with a touch screen, with the first finger or
// pen, or when an app sets `swipeActions`, `onRefresh` or `pull-to-refresh`. The selection part holds the gate, which is small.
import { lazyPart } from './parts.js';
import type { TouchHandle, TouchHost } from './touch-part.js';

const touchPart = lazyPart(() => import('./touch-part.js'));

export interface TouchGate<T extends Record<string, unknown>> {
  /** Starts the touch code if this device or these options want it, else when the first finger or pen lands. Told again when an option changes. */
  ask(host: TouchHost<T>): void;
  /** Stops the gestures, for an element that leaves the page */
  stop(): void;
}

export function createTouchGate<T extends Record<string, unknown>>(): TouchGate<T> {
  let handle: TouchHandle | null = null;
  let waiting = false;
  let round = 0;
  const go = (host: TouchHost<T>) => {
    const mine = round;
    void touchPart.load().then((m) => {
      if (!m || handle || mine !== round) return;
      host.addCss(m.TOUCH_CSS);
      handle = m.startTouch(host);
    });
  };
  return {
    ask(host) {
      if (handle) return handle.sync();
      const o = host.opts;
      if (o.swipeActions || o.onRefresh || host.attr('pull-to-refresh') || globalThis.matchMedia?.('(any-pointer: coarse)').matches) go(host);
      else if (!waiting) {
        waiting = true;
        host.viewport.addEventListener('pointerdown', (e) => e.pointerType !== 'mouse' && go(host), { passive: true });
      }
    },
    stop() {
      round++;
      handle?.stop();
      handle = null;
    },
  };
}
