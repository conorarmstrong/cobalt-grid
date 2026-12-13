# Contributing to Cobalt Grid

Thanks for helping. This page covers how to set up, what a good change looks like, and how to send it.

## Setup

```bash
npm install
npm run dev        # demo site at http://localhost:5173
npm test           # Vitest
npm run typecheck  # strict TypeScript, every package
```

You need Node 20.19, 22.13, or 24 and later. The browser tests need 22.13 or later.

## Layout

| Path | Contents |
| --- | --- |
| `packages/core` | The engine. No dependencies, no DOM. |
| `packages/react` | The React component, hook, themes and charts. |
| `packages/web-components` | The `<cobalt-grid>` custom element. |
| `apps/demos` | The demo site. |
| `docs` | Guides and references. |
| `scripts/benchmark.mjs` | Engine benchmarks. |

## Ground rules

1. **The core stays dependency-free.** `@cobalt-grid/core` must not import any package or touch the DOM. Use `.js` extensions on relative imports so it runs as native ESM.
2. **Core first.** Put logic in the core, then expose it from the React component and the custom element.
3. **Tests come with the change.** A bug fix needs a test that fails without it. A feature needs tests for its edge cases. Tests live in `packages/*/src/__tests__`.
4. **Measure performance claims.** If a change is about speed, include `npm run bench` numbers before and after.
5. **Keep the grid accessible.** New interactive UI needs keyboard support and ARIA roles. Do not remove focus styles.
6. **Every string through `localeText`.** User-visible text goes in the locale catalogue in `packages/react/locales-src`. See [Locale catalogue](#locale-catalogue).
7. **Small pull requests.** One change per pull request. Do not reformat code you are not changing.

## Sending a change

1. Open an issue first for anything large, so the approach can be agreed.
2. Branch from `main`.
3. Run `npm run typecheck && npm test && npm run build`.
4. Add a line to `CHANGELOG.md` under "Unreleased".
5. Open the pull request and fill in the template.

## Reporting bugs

Use the bug report template. A minimal reproduction, such as a short snippet or a failing test, gets a fix fastest.

By contributing you agree that your work is released under the [MIT licence](LICENSE).

## Locale catalogue

`packages/react/locales-src` is the only place to edit UI strings. `keys.json` lists the keys and `en.json` holds the English text. There is one more file per language, such as `de.json`. Placeholders such as `{count}` stay as they are in every language. `npm run locales` writes `localeCore.ts`, `localeLazy.ts`, the packs in `packages/react/src/locales`, and the element default `packages/web-components/src/localeDefault.ts`. Never edit those by hand. A test fails if they are out of date.

- **Add a key.** Add it to `core` in `keys.json` when the grid itself shows it, or to `lazy` when only a lazy part or another component shows it. Core strings load first, so keep them few. Add the key to `en.json` and to every language file. Add it to `element.keys` in `keys.json` only if the custom element shows it. Run `npm run locales`.
- **Add a language.** Copy `en.json` to `<code>.json` and translate the values. Add `"<code>": "English name (Native name)"` to `languages.json`. Add the `./locales/<code>` export to `packages/react/package.json`. Run `npm run locales`.
