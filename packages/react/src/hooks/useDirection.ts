import { useEffect, useState } from 'react';
import { resolveDirection, type GridDirection, type GridDirectionProp } from '../components/grid/layout.js';

function readDocumentDir(): string | null {
  if (typeof document === 'undefined') return null;
  return document.documentElement.getAttribute('dir') || document.body?.getAttribute('dir') || null;
}

/**
 * Resolves the grid's `dir` prop. `auto` follows the `dir` attribute of the
 * document and updates when it changes.
 */
export function useDirection(prop: GridDirectionProp | undefined): GridDirection {
  const [documentDir, setDocumentDir] = useState<string | null>(() => (prop === 'auto' ? readDocumentDir() : null));

  useEffect(() => {
    if (prop !== 'auto' || typeof MutationObserver === 'undefined') return;
    const sync = () => setDocumentDir(readDocumentDir());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['dir'] });
    if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ['dir'] });
    return () => observer.disconnect();
  }, [prop]);

  return resolveDirection(prop, documentDir);
}
