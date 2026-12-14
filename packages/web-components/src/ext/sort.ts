import type { ElementPart } from './host.js';

// `sortTypes`, `postSort` and `sortWorker`: the engine's own sort settings, set from properties of the element. A setting that is cleared goes back to none.
const part: ElementPart = {
  install(cx) {
    const apply = () =>
      cx.engine.setSortOptions({
        sortTypes: cx.prop('sortTypes'),
        postSort: cx.prop('postSort'),
        sortWorker: cx.prop('sortWorker'),
      });
    apply();
    return { update: apply };
  },
};
export default part;
