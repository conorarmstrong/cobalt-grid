/**
 * Second mount for `cobalt-grid.interaction.test.tsx`: the same tests, driving `<cobalt-grid>` instead of `<CobaltGrid>`.
 *
 * `cobalt-grid.interaction.element.test.tsx` switches the mode on and imports the interaction file. Every test then
 * mounts the element, and the selectors the tests write for the React markup are translated to the element's markup
 * through the selector map in `e2e/element-selectors.ts`. Tests that cannot pass yet are listed in
 * `element-parity.json` and run as `it.fails`, so the suite stays green, a test that starts to pass turns red until
 * it is taken off the list, and the length of the list is the parity score. Regenerate it with
 * `node scripts/element-parity.mjs --update`.
 *
 * This folder is outside `src`, so it is neither built nor published.
 */
import { describe as baseDescribe, it as baseIt, type TestFunction } from 'vitest';
import { act } from 'react';
import { CobaltGridElement, defineCobaltGridElement } from '@cobalt-grid/web-components';
import { ELEMENT_MARKUP, REACT_MARKUP } from '../../../e2e/element-selectors';
import expectedFailures from './element-parity.json';

type Rec = Record<string, unknown>;

let strictMode = false;
let elementMode = false;
/** `record` runs every test as a plain test, so the script can see which ones fail. */
let recordMode = false;

export const driveElement = (record = false): void => {
  elementMode = true;
  recordMode = record;
};
/** Mount `<CobaltGrid>` inside `<React.StrictMode>`, so effects run twice in development. */
export const driveStrict = (): void => {
  strictMode = true;
};
export const isStrictMode = (): boolean => strictMode;
export const isElementMode = (): boolean => elementMode;

// ---------- selector translation ----------

const PAIRS: Array<[string, string]> = [
  ...(Object.keys(REACT_MARKUP) as Array<keyof typeof REACT_MARKUP>)
    .filter((k) => REACT_MARKUP[k] && ELEMENT_MARKUP[k])
    .map((k): [string, string] => [REACT_MARKUP[k], ELEMENT_MARKUP[k]]),
  ['.cg-popover', '.popover'],
].sort((a, b) => b[0].length - a[0].length) as Array<[string, string]>;

/** Rewrite the React class names in a selector to the element's. Unknown classes are left, so they match nothing. */
export function translate(sel: string): string {
  if (!elementMode) return sel;
  let out = sel;
  for (const [from, to] of PAIRS) out = out.replace(new RegExp(`${from.replace(/\./g, '\\.')}(?![\\w-])`, 'g'), to);
  return out;
}

/** The node to search. The element draws inside a shadow root, and its menus do too. */
export function scope(root: ParentNode): ParentNode {
  if (!elementMode) return root;
  const host = root instanceof Element && root.localName === 'cobalt-grid' ? root : root.querySelector?.('cobalt-grid');
  if (host?.shadowRoot) return host.shadowRoot;
  if (root === document.body || root === document) return document.querySelector('cobalt-grid')?.shadowRoot ?? root;
  return root;
}

// ---------- the element mount ----------

interface ElementMounted {
  container: HTMLDivElement;
  api: unknown;
  rerender: (next: Rec) => void;
  unmount: () => void;
}

const BOOLEAN_ATTRS: Record<string, string> = {
  enableRowSelection: 'row-selection',
  showFloatingFilters: 'floating-filters',
  showFormulaBar: 'formula-bar',
  hideHeader: 'hide-header',
};

/** Props that become element properties. Anything else has no counterpart in the element and is dropped. */
const PROPERTIES = new Set(['rows', 'columns', 'zoom']);

export function mountElement(props: Rec, defaults: Rec): ElementMounted {
  defineCobaltGridElement();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Rec>;
  // The React tests mount editable columns, so the element needs editing on
  el.setAttribute('editable', '');
  const apply = (current: Rec): void => {
    for (const [key, value] of Object.entries(current)) {
      if (BOOLEAN_ATTRS[key]) el.toggleAttribute(BOOLEAN_ATTRS[key], Boolean(value));
      else if (key === 'theme' && typeof value === 'string') el.setAttribute('theme', value);
      else if (PROPERTIES.has(key)) (el as unknown as Rec)[key] = value;
    }
  };
  let current: Rec = { ...defaults, ...props };
  act(() => {
    container.appendChild(el);
    apply(current);
  });
  const api = new Proxy(
    {
      engine: el.gridEngine,
      get canUndo() {
        return el.canUndo;
      },
      get canRedo() {
        return el.canRedo;
      },
    } as Rec,
    {
      get(target, key) {
        if (key in target) return target[key as string];
        return () => {
          throw new Error(`api.${String(key)} is not available on <cobalt-grid>`);
        };
      },
    }
  );
  (current.onGridReady as ((a: unknown) => void) | undefined)?.(api);
  return {
    container,
    api,
    rerender: (next) => {
      current = { ...current, ...next };
      act(() => apply(next));
    },
    unmount: () => act(() => el.remove()),
  };
}

// ---------- expected failures ----------

const suites: string[] = [];

type Fn = (...args: never[]) => void;

/** `describe` that tracks its own name, so a test has a full name. */
export const describe = ((name: string, fn: Fn): unknown => {
  return baseDescribe(name, () => {
    suites.push(name);
    try {
      fn();
    } finally {
      suites.pop();
    }
  });
}) as typeof baseDescribe;

/** `it` that runs as `it.fails` in element mode when the test is on the expected failure list. */
export const it = ((name: string, fn: TestFunction, timeout?: number): unknown => {
  const full = [...suites, name].join(' > ');
  if (elementMode && !recordMode && (expectedFailures as string[]).includes(full)) return baseIt.fails(name, fn, timeout);
  return baseIt(name, fn, timeout);
}) as typeof baseIt;
