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
6. **Every string through `localeText`.** User-visible text in the React grid goes in `packages/react/src/components/grid/locale.ts`.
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
