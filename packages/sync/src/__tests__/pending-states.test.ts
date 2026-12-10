import { describe, expect, it } from 'vitest';
import { makeHarness } from './harness.js';

const pc = (h: ReturnType<typeof makeHarness>) => h.engine.getState().pendingChanges;

describe('pending, confirmed and rejected states', () => {
  it('marks an edit pending when queued and confirms it on acknowledgement', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'name', 'Mine');
    expect(pc(h).cells['r001::name']).toBe(true);
    await h.run(10);
    expect(pc(h).cells).toEqual({});
    expect(pc(h).rejections).toEqual({});
  });

  it('keeps a cell pending while a later edit to it is still queued', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'name', 'One');
    h.edit('r001', 'name', 'Two');
    await h.run(10);
    expect(pc(h).cells).toEqual({});
    expect(h.server.rows[0].values.name).toBe('Two');
  });

  it('records the protocol code and message on a rejected edit and restores the value', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'qty', 13);
    expect(pc(h).cells['r001::qty']).toBe(true);
    await h.run(10);
    expect(h.cell('r001', 'qty')).toBe(1);
    expect(pc(h).cells).toEqual({});
    const rej = pc(h).rejections['r001::qty'];
    expect(rej).toMatchObject({ rowId: 'r001', colKey: 'qty', code: 'validation_failed' });
    expect(rej.message.length).toBeGreaterThan(0);
  });

  it('marks an added row pending and confirms it', async () => {
    const h = makeHarness();
    await h.start();
    const key = h.client.addRow({ name: 'fine' });
    expect(pc(h).rows[key]).toBe(true);
    await h.run(10);
    expect(pc(h).rows).toEqual({});
    expect(h.rowsView().map((r) => r.key)).toContain(key);
  });

  it('removes a rejected row add and surfaces the reason', async () => {
    const h = makeHarness();
    await h.start();
    const key = h.client.addRow({ name: 'x'.repeat(40) });
    expect(pc(h).rows[key]).toBe(true);
    await h.run(10);
    expect(h.rowsView().map((r) => r.key)).not.toContain(key);
    expect(pc(h).rows).toEqual({});
    expect(pc(h).rejections[key]).toMatchObject({ rowId: key, code: 'validation_failed' });
  });

  it('marks a rejected remove and brings the row back', async () => {
    const h = makeHarness();
    await h.start();
    h.server.external((api) => api.set('r003', 'note', 'changed'));
    h.client.removeRow('r003');
    await h.run(2500);
    expect(h.rowsView().map((r) => r.key)).toContain('r003');
    expect(pc(h).rejections['r003']).toMatchObject({ code: 'version_conflict' });
  });

  it('does not keep the old reason when a conflict is overwritten', async () => {
    const h = makeHarness({ client: { onConflict: () => 'overwrite' } });
    await h.start();
    h.server.external((api) => api.set('r001', 'name', 'Theirs'));
    h.edit('r001', 'name', 'Mine');
    await h.run(2500);
    expect(pc(h).rejections).toEqual({});
    expect(pc(h).cells).toEqual({});
    expect(h.server.rows[0].values.name).toBe('Mine');
  });
});
