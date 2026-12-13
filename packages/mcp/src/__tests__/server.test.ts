import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { DocStore, handleMessage } from '../index';

const root = mkdtempSync(path.join(tmpdir(), 'cg-mcp-'));
const docs = path.join(root, 'docs');
mkdirSync(path.join(docs, 'guides'), { recursive: true });
writeFileSync(
  path.join(docs, 'API.md'),
  [
    '# API reference',
    '',
    '## GridEngine',
    '',
    '| Item | Description |',
    '| --- | --- |',
    '| `setSortModel(model)` | Sets the sort. |',
    '| `setQuickSearch(text)` | Sets the search text. |',
    '',
    '```',
    '| `inFence` | not indexed |',
    '```',
    '',
    '## Props',
    '',
    '| Prop | Description |',
    '| --- | --- |',
    '| `enableRowSelection` | Shows checkboxes. |',
  ].join('\n'),
);
writeFileSync(path.join(docs, 'guides', 'angular.md'), '# Angular\n\nWrap the element in a component.\n');
writeFileSync(path.join(docs, 'BIG.md'), '# Big\n\n## One\n\n' + 'x '.repeat(11000) + '\n\n## Two\n\nsecond part\n');

const store = new DocStore(docs);
let n = 0;
const call = (method: string, params?: Record<string, unknown>) =>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
  handleMessage(store, { jsonrpc: '2.0', id: ++n, method, params }) as { result?: any; error?: { code: number; message: string } };
const tool = (name: string, args: Record<string, unknown> = {}) => call('tools/call', { name, arguments: args }).result;

describe('mcp server', () => {
  it('answers initialize with a version it supports', () => {
    expect(call('initialize', { protocolVersion: '2024-11-05' }).result.protocolVersion).toBe('2024-11-05');
    expect(call('initialize', { protocolVersion: '1999-01-01' }).result.protocolVersion).toBe('2025-06-18');
  });

  it('sends nothing for a notification', () => {
    expect(handleMessage(store, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeUndefined();
  });

  it('returns errors for unknown methods and bad requests', () => {
    expect(call('nope').error?.code).toBe(-32601);
    expect((handleMessage(store, { method: 'ping' }) as { error: { code: number } }).error.code).toBe(-32600);
  });

  it('lists five tools', () => {
    expect(call('tools/list').result.tools.map((t: { name: string }) => t.name)).toEqual(['list_docs', 'get_doc', 'search_docs', 'find_api', 'get_example']);
  });

  it('finds an API name exactly, before partial matches', () => {
    const out = tool('find_api', { name: 'setSortModel' }).content[0].text as string;
    expect(out).toContain('setSortModel  [API.md > API reference > GridEngine]');
    expect(tool('find_api', { name: 'set' }).content[0].text).toContain('setQuickSearch');
    expect(tool('find_api', { name: 'inFence' }).content[0].text).toContain('not in the API reference');
  });

  it('searches sections', () => {
    expect(tool('search_docs', { query: 'checkboxes' }).content[0].text).toContain('Props');
    expect(tool('search_docs', { query: 'zzzz' }).content[0].text).toBe('No section matches.');
  });

  it('returns a short doc whole, a long one as headings, and a section on request', () => {
    expect(tool('get_doc', { name: 'guides/angular.md' }).content[0].text).toContain('Wrap the element');
    expect(tool('get_doc', { name: 'BIG' }).content[0].text).toContain('Ask for a section');
    expect(tool('get_doc', { name: 'BIG.md', section: 'two' }).content[0].text).toContain('second part');
  });

  it('refuses names outside the docs folder', () => {
    const r = tool('get_doc', { name: '../../etc/passwd' });
    expect(r.isError).toBe(true);
  });

  it('reports a missing argument as a tool error', () => {
    expect(tool('find_api', {}).isError).toBe(true);
  });

  it('serves docs as resources', () => {
    const list = call('resources/list').result.resources;
    expect(list.map((r: { name: string }) => r.name)).toContain('API.md');
    expect(call('resources/read', { uri: list[0].uri }).result.contents[0].text).toBeTruthy();
    expect(call('resources/read', { uri: 'file:///etc/passwd' }).error?.code).toBe(-32002);
  });
});
