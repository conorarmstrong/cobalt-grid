import '../locale-late.js';
import type { ElementPart } from './host.js';

// `live-updates-control`: a Pause and Resume button in the toolbar for live data (WCAG 2.2.2). While paused the engine holds the updates it
// is sent, `queueTransaction`, `applyExternalUpdate` and `applyTransaction` with `live`, and the button shows how many wait.

const part: ElementPart = {
  install(cx) {
    const { engine } = cx;
    const t = (...a: Parameters<typeof cx.ctx.t>) => cx.ctx.t(...a);
    const say = (text: string) => {
      const region = cx.root.querySelector('[aria-live]');
      if (region) region.textContent = text;
    };
    const slot = cx.slot('toolbar');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn';
    const count = document.createElement('span');
    count.dataset.cgLiveWaiting = '';
    slot.append(button, count);
    let wasOn = cx.el.hasAttribute('live-updates-control');
    const draw = () => {
      // When the attribute is removed the button goes, and what it held is applied so the grid is not left paused with no
      // way to resume. Only that change resumes, so a pause made through the API later is kept.
      const on = cx.el.hasAttribute('live-updates-control');
      slot.style.display = on ? 'contents' : 'none';
      if (wasOn && !on) engine.resumeLiveUpdates();
      wasOn = on;
      const { paused, held } = engine.getLiveUpdates();
      button.textContent = paused ? t('liveUpdatesResume') : t('liveUpdatesPause');
      button.dataset.paused = String(paused);
      count.hidden = !paused;
      count.textContent = paused ? t('liveUpdatesWaiting', { count: held }) : '';
    };
    button.addEventListener('click', () => {
      if (engine.getLiveUpdates().paused) say(t('announceLiveUpdatesResumed', { count: engine.resumeLiveUpdates() }));
      else {
        engine.pauseLiveUpdates();
        say(t('announceLiveUpdatesPaused'));
      }
      draw();
    });
    // The engine raises no event for a held update, so the count is read twice a second
    const timer = setInterval(draw, 500);
    draw();
    return {
      // The attribute changed, or the grid drew again after a change of language
      update: draw,
      render: draw,
      dispose: () => clearInterval(timer),
    };
  },
};

export default part;
