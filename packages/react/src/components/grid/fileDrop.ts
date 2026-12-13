import { useEffect, useRef } from 'react';

const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');

/**
 * Hands the first file dropped on `root` to `onFile`. While a file is over the grid it has the class `cg-file-over`.
 * A drag that holds no file, such as a column or a row, is left alone.
 */
export function useFileDrop(root: { current: HTMLElement | null }, enabled: boolean, onFile: (file: File) => void): void {
  const handler = useRef(onFile);
  handler.current = onFile;
  useEffect(() => {
    const el = root.current;
    if (!enabled || !el) return;
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      el.classList.add('cg-file-over');
    };
    const leave = (e: DragEvent) => {
      if (!(e.relatedTarget instanceof Node) || !el.contains(e.relatedTarget)) el.classList.remove('cg-file-over');
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      el.classList.remove('cg-file-over');
      const file = e.dataTransfer?.files?.[0];
      if (file) handler.current(file);
    };
    el.addEventListener('dragenter', over);
    el.addEventListener('dragover', over);
    el.addEventListener('dragleave', leave);
    el.addEventListener('drop', drop);
    return () => {
      el.removeEventListener('dragenter', over);
      el.removeEventListener('dragover', over);
      el.removeEventListener('dragleave', leave);
      el.removeEventListener('drop', drop);
      el.classList.remove('cg-file-over');
    };
  }, [root, enabled]);
}
