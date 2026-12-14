import { useState } from 'react';
import { pipelinePart } from '@cobalt-grid/core/internal';

/**
 * For a grid that hydrates server markup. The server writes on the grid root, after its id, whether the filter and sort part laid out its
 * rows. The first render here must lay them out the same way, whatever has loaded in this page. When the server used the part and this
 * page lacks it, the render suspends and the markup stays as it is until the part arrives. When this page has it and the server did not
 * use it, the rows start pending as the server wrote them, and the engine lets them go after hydration. A part that cannot be loaded
 * stops the wait.
 */
export function useServerParts(id: string): { parts: string | null; held: boolean } {
  return useState(() => {
    const root = typeof document === 'undefined' ? null : document.querySelector(`[data-cg-parts~="${id}"]`);
    const parts = root?.getAttribute('data-cg-parts') ?? null;
    const used = parts?.endsWith('pipeline');
    if (used && !pipelinePart.get() && pipelinePart.status() !== 'failed') throw pipelinePart.load();
    return { parts, held: parts !== null && !used && !!pipelinePart.get() };
  })[0];
}
