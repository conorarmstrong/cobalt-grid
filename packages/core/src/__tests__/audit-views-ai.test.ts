
describe('audit: NL clear limit', () => {
  it('leaves user pagination alone when no NL limit was applied', () => {
    const e = new GridEngine<R>({
      rows,
      columns: cols,
      pagination: { enabled: true, pageSize: 2, pageIndex: 1 },
    } as never);
    applyNaturalLanguageQuery(e, 'clear limit');
    expect(e.getState().pagination).toMatchObject({ enabled: true, pageSize: 2, pageIndex: 1 });
  });
});
