// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { CobaltGridLite } from '@cobalt-grid/react/lite';

describe('CobaltGridLite on the server', () => {
  it('has no window to import or render with', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof customElements).toBe('undefined');
  });

  it('renders the host element with its attributes and no errors', () => {
    const html = renderToString(
      <CobaltGridLite columns={[{ key: 'a', title: 'A', cellRenderer: () => <b>x</b> }]} rows={[{ id: 1, a: 1 }]} theme="alpine" height={300} editable pagination={{ pageSize: 5 }} className="mine" id="g" style={{ margin: 2 }} />,
    );
    expect(html).toMatch(/^<cobalt-grid /);
    expect(html).toContain('theme="alpine"');
    expect(html).toContain('height="300px"');
    expect(html).toMatch(/ editable=""/);
    expect(html).toContain('page-size="5"');
    expect(html).toContain('class="mine"');
    expect(html).toContain('id="g"');
    expect(html).not.toContain('<b>x</b>');
    expect(html).toMatch(/<\/cobalt-grid>$/);
  });

  it('warns about nothing, in React 18 too', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderToString(<CobaltGridLite rows={[]} columns={[]} enableRowSelection />);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('renders with no props, and leaves out props that are not attributes', () => {
    const html = renderToString(<CobaltGridLite rows={[]} onRowClicked={() => {}} masterDetail={{ enabled: true }} />);
    expect(html).toBe('<cobalt-grid></cobalt-grid>');
  });
});
