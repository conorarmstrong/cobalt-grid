import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useClipboardKeys, type ClipboardKeyHandlers } from '../components/grid/clipboardKeys.js';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

function setup(handlers: ClipboardKeyHandlers) {
  let api!: ReturnType<typeof useClipboardKeys>;
  const Probe = () => {
    api = useClipboardKeys(handlers);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  return api;
}

describe('clipboard key fallback', () => {
  const writeText = vi.fn(() => Promise.resolve());
  const readText = vi.fn(() => Promise.resolve('pasted'));

  beforeAll(() => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText, readText }, configurable: true });
  });
  afterEach(() => {
    vi.clearAllTimers();
    writeText.mockClear();
    readText.mockClear();
  });

  const handlers = () => ({ read: () => ({ text: 'a', html: '<table></table>' }), onCut: vi.fn(), onPasteText: vi.fn() });

  it('writes through the async API when no copy event arrives', async () => {
    const h = handlers();
    setup(h).arm('c');
    await vi.advanceTimersByTimeAsync(50);
    expect(writeText).toHaveBeenCalledWith('a');
    expect(h.onCut).not.toHaveBeenCalled();
  });

  it('does nothing when the copy event arrives', async () => {
    const h = handlers();
    const k = setup(h);
    k.arm('c');
    k.disarm('c');
    await vi.advanceTimersByTimeAsync(50);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('cut clears after the write', async () => {
    const h = handlers();
    setup(h).arm('x');
    await vi.advanceTimersByTimeAsync(50);
    expect(h.onCut).toHaveBeenCalledTimes(1);
  });

  it('paste reads the clipboard, and a quick paste keeps a pending copy', async () => {
    const h = handlers();
    const k = setup(h);
    k.arm('c');
    k.arm('v');
    await vi.advanceTimersByTimeAsync(50);
    expect(writeText).toHaveBeenCalled();
    expect(h.onPasteText).toHaveBeenCalledWith('pasted');
  });
});
