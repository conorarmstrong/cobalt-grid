import { describe, expect, it, vi } from 'vitest';
import type { RenderFeature } from '@cobalt-grid/dom/internal';
import { EditorSetup, type EditorSetupHost } from '../editor-setup';
import { editorHostPart } from '../parts';

describe('EditorSetup', () => {
  it('puts no editor feature in the view when it was dropped before the editors had loaded', async () => {
    const mod = await editorHostPart.load();
    vi.spyOn(mod!, 'createElementEditorHost').mockReturnValue({ feature: { id: 'editors' }, begin: () => true, keys: {} } as never);
    let features: Array<RenderFeature<Record<string, unknown>>> = [];
    const host = {
      engine: { getState: () => ({ visibleColumns: [] }) },
      view: () => ({}),
      features: { get: () => features, set: (next: typeof features) => (features = next) },
      addCss: () => undefined,
      isEditing: () => false,
    } as unknown as EditorSetupHost<Record<string, unknown>>;
    // The editors have not loaded when the setups are made
    const get = vi.spyOn(editorHostPart, 'get').mockReturnValue(null);
    const stale = new EditorSetup(host);
    const live = new EditorSetup(host);
    stale.drop();
    get.mockReturnValue(mod);
    // They arrive after the element took another engine: only the live setup may add its feature
    stale.sync({ visibleColumns: [] } as never);
    expect(features).toHaveLength(0);
    live.sync({ visibleColumns: [] } as never);
    expect(features).toHaveLength(1);
    get.mockRestore();
  });
});
