# vanilla-web-component

Plain HTML and the `<cobalt-grid>` element. No framework.

```bash
npm install
npm run dev
```

The packages are not on npm yet, so `npm install` works only after the first release. The code is in `index.html` and `src/main.js`.

The page imports `@cobalt-grid/web-components/bundle`. That file registers the element and has `@cobalt-grid/core` built in. Set `columns` and `rows` as properties, and write `height` as a CSS length such as `360px`. The element reports edits with the `cobalt-cell-edit` event.

The element has its own simpler renderer and no virtualisation. See [the custom element](../../../docs/GETTING_STARTED.md#the-custom-element) for what it covers.
