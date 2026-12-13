// Not in `fullScreen.ts`, which the first load holds for `useFullScreen`: menus and tooltips load after it.

/**
 * Where menus and tooltips are drawn. In full screen the browser shows only the full screen element,
 * so they go inside it. Otherwise they go to the body.
 */
export function portalHost(): HTMLElement {
  return (typeof document !== 'undefined' && (document.fullscreenElement as HTMLElement | null)) || document.body;
}
