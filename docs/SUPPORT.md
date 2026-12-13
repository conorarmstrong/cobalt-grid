# Support policy

This page says which versions of React, Node, browsers, TypeScript and Vue Cobalt Grid supports, and how long a major version gets fixes.

## Versions

| Area | Supported | Tested in CI |
| --- | --- | --- |
| React | 18 and 19. The peer range is `^18.0.0 \|\| ^19.0.0`. | A job on 18 and the main job on 19 |
| Node, for server rendering, core in Node, importers and tooling | 22, 24 and 26. `engines` is `>=22.0.0`. | 22, 24 and 26 |
| Browsers | The last two major versions of Chrome, Edge, Firefox, and Safari on macOS and iOS, plus the current Firefox ESR | Playwright: the latest Chromium, Firefox and WebKit |
| TypeScript, for the published types | 5.7 and later | The `^5.7.2` release installed for development |
| Vue | 3.4 and later. The peer range is `^3.4.0`. | 3.5, the version installed for development |
| Live data protocol | Version 1 for the whole 1.x line of `@cobalt-grid/sync` | The conformance kit against both reference servers |
| Reference servers | PHP 8.1 or later. Node as above. | Their own tests |

The examples are not under semantic versioning. They follow the current protocol.

## Browsers

The code targets ES2022. XLSX import also needs `DecompressionStream`, which arrived in Chrome 80, Safari 16.4 and Firefox 113. The last two versions rule sits well above these floors, and it is the rule that is tested.

Support for browsers is rolling. A change that breaks a supported browser is a bug.

## How support ends

| Area | Rule |
| --- | --- |
| React | A React major is dropped only in a Cobalt major, and no sooner than 12 months after the next React major ships. A new React major is added in a minor once CI passes on it. |
| Node | Testing on a line stops when it reaches upstream end of life. The `engines` floor is raised in the next Cobalt major. Check the dates on nodejs.org. |
| TypeScript | The floor is raised only in a major. |
| Protocol | Within a major, the protocol only gains optional, additive features. |

## Releases

| Release line | Gets |
| --- | --- |
| Latest minor of the current major | All fixes and features |
| Earlier minors of the current major | Nothing. Upgrade within the major. |
| Previous major | Security fixes and fixes for data loss, for 6 months after the next major ships |
| Older majors | Nothing |

Security reports follow [SECURITY.md](../SECURITY.md).

### Lockstep releases

The packages release together at one version. `@cobalt-grid/react`, `@cobalt-grid/sync`, `@cobalt-grid/web-components` and `@cobalt-grid/vue` import `@cobalt-grid/core/internal`, which is not public API and can change in any release. They depend on the exact core version, with no caret, and `@cobalt-grid/vue` pins `@cobalt-grid/web-components` the same way. A release bumps every package version and every one of those pins together. Mixing versions of these packages is not supported.

## Status

All packages are on npm at 2.0.0. The floors above were raised before the first publish, so they do not need a major version.
