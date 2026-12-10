import { useSyncExternalStore } from 'react';
import { resolveDirection, type GridDirection, type GridDirectionProp } from '../components/grid/layout.js';

function readDocumentDir(): string | null {
  if (typeof document === 'undefined') return null;
  return document.documentElement.getAttribute('dir') || document.body?.getAttribute('dir') || null;
}

function subscribeToDocumentDir(onChange: () => void): () => void {
  if (typeof MutationObserver === 'undefined') return () => undefined;
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['dir'] });
  if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ['dir'] });
  return () => observer.disconnect();
}

const noSubscription = () => () => undefined;
const none = () => null;

/**
 * Resolves the grid's `dir` prop. `auto` follows the `dir` attribute of the
 * document and updates when it changes. A server cannot see the document, so it
 * renders `ltr`, and the browser corrects that straight after hydration.
 */
export function useDirection(prop: GridDirectionProp | undefined): GridDirection {
  const auto = prop === 'auto';
  const documentDir = useSyncExternalStore(
    auto ? subscribeToDocumentDir : noSubscription,
    auto ? readDocumentDir : none,
    none
  );
  return resolveDirection(prop, documentDir);
}
