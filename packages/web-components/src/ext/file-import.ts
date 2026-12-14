import { exportMorePart } from '../parts.js';
import type { ElementPart } from './host.js';

// `fileImport`: a file dropped on the element is imported. The code of the import is in the export part, which loads here.
const part: ElementPart = {
  install(cx) {
    const host = { el: cx.el, notify: cx.notify } as never;
    const watch = () => void exportMorePart.load().then((m) => m?.watchDrops(host), () => cx.notify(cx.ctx.t('loadFailed')));
    watch();
    return { update: watch, dispose: () => exportMorePart.get()?.unwatchDrops(cx.el) };
  },
};
export default part;
