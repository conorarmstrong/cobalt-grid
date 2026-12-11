import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();

type Row = Record<string, unknown>;
const tick = () => new Promise((r) => setTimeout(r, 5));
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const overlay = (el: CobaltGridElement) => el.shadowRoot!.querySelector('.overlay')!.textContent;

function mount(src?: string): { el: CobaltGridElement<Row>; errors: CustomEvent[]; loads: CustomEvent[] } {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  const errors: CustomEvent[] = [];
  const loads: CustomEvent[] = [];
  el.addEventListener('cobalt-load-error', (e) => errors.push(e as CustomEvent));
  el.addEventListener('cobalt-load', (e) => loads.push(e as CustomEvent));
  if (src) el.setAttribute('src', src);
  document.body.appendChild(el);
  return { el, errors, loads };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('load errors', () => {
  it.each([
    ['the network fails', () => Promise.reject(new Error('offline')), 'offline'],
    ['the server answers 500', () => Promise.resolve(reply([], 500)), 'The server answered 500'],
    ['the reply has no rows', () => Promise.resolve(reply({ data: [] })), 'Expected an array'],
    ['the reply is null', () => Promise.resolve(reply(null)), 'Expected an array'],
    ['the reply is not JSON', () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('bad')) }), 'bad'],
  ])('are reported when %s', async (_name, fetchImpl, message) => {
    vi.stubGlobal('fetch', vi.fn(fetchImpl));
    const { el, errors } = mount('/rows');
    await tick();
    expect(errors).toHaveLength(1);
    expect(errors[0].detail).toMatchObject({ url: '/rows' });
    expect(errors[0].detail.message).toContain(message);
    expect(el.loadError?.message).toContain(message);
    expect(overlay(el)).toBe('Could not load rows');
  });

  it('keep the rows already shown, and clear on the next good load of the same address', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply([{ id: 1, a: 'x' }]))
      .mockResolvedValueOnce(reply([], 503))
      .mockResolvedValueOnce(reply([{ id: 1, a: 'y' }, { id: 2, a: 'z' }]));
    vi.stubGlobal('fetch', fetchMock);
    const { el, loads } = mount();
    expect(await el.loadFromUrl('/rows')).toBe(true);
    expect(loads[0].detail).toEqual({ url: '/rows', rowCount: 1 });
    expect(await el.loadFromUrl('/rows')).toBe(false);
    expect(el.rows).toHaveLength(1);
    expect(await el.loadFromUrl('/rows')).toBe(true);
    expect(el.loadError).toBeNull();
    expect(el.rows).toHaveLength(2);
  });

  it('do not let a slow answer replace a newer one', async () => {
    let release: (v: unknown) => void = () => undefined;
    const slow = new Promise((r) => (release = r));
    vi.stubGlobal('fetch', vi.fn((u: string) => (u === '/old' ? slow : Promise.resolve(reply([{ id: 2 }])))));
    const { el, errors } = mount();
    const old = el.loadFromUrl('/old');
    await el.loadFromUrl('/new');
    release(reply([{ id: 1 }, { id: 3 }]));
    expect(await old).toBe(false);
    expect(el.rows.map((r) => r.id)).toEqual([2]);
    expect(errors).toEqual([]);
  });

  it('report inline JSON that does not parse', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    const errors: CustomEvent[] = [];
    el.addEventListener('cobalt-load-error', (e) => errors.push(e as CustomEvent));
    el.innerHTML = '<script type="application/json">{oops</script>';
    document.body.appendChild(el);
    expect(errors).toHaveLength(1);
    expect(errors[0].detail.url).toBeNull();
  });
});

describe('locale and currency attributes', () => {
  it('format the whole grid and follow changes', () => {
    const { el } = mount();
    el.columns = [{ key: 'p', title: 'P', dataType: 'currency' }];
    el.rows = [{ id: 1, p: 1234.5 }];
    const text = () => el.shadowRoot!.querySelector('[role="gridcell"]')!.textContent!.replace(/\s/g, ' ');
    expect(text()).toBe('$1,234.50');
    el.setAttribute('currency', 'EUR');
    el.setAttribute('locale', 'en-IE');
    expect(text()).toBe('€1,234.50');
    el.removeAttribute('locale');
    el.removeAttribute('currency');
    expect(text()).toBe('$1,234.50');
  });
});
