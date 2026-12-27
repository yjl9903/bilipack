import type { PageAdapter, PageContext } from '../workflow/port';
/** Read at low frequency, including SPA URL changes; no history monkey-patching. */
export function observePage(adapter: PageAdapter, change: (context: PageContext) => void) {
  let previous = '';
  const tick = () => {
    const context = adapter.context(),
      key = JSON.stringify(context);
    if (key !== previous) {
      previous = key;
      change(context);
    }
  };
  const timer = setInterval(tick, 1000);
  window.addEventListener('popstate', tick);
  window.addEventListener('hashchange', tick);
  tick();
  return () => {
    clearInterval(timer);
    window.removeEventListener('popstate', tick);
    window.removeEventListener('hashchange', tick);
  };
}

/** Text inputs can change without DOM mutations. Tags and custom switches can
 * change without input events. Batch both, even while typing continuously. */
export function observeFields(form: Element, changed: () => void) {
  let timer: number | undefined;
  const schedule = () => {
    if (timer !== undefined) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      changed();
    }, 150);
  };
  // The first interaction with a freshly expanded section can precede its
  // batched read. Capture the defaults before the native control is changed.
  const flush = () => {
    if (timer === undefined) return;
    window.clearTimeout(timer);
    timer = undefined;
    changed();
  };
  const observer = new MutationObserver((records) => {
    // Ignore unrelated animation and upload-progress style changes.
    if (
      records.some(
        (record) =>
          record.attributeName !== 'style' ||
          /(?:^|;)\s*(?:display|visibility)\s*:/.test(record.oldValue ?? '') ||
          /(?:^|;)\s*(?:display|visibility)\s*:/.test(
            (record.target as Element).getAttribute('style') ?? ''
          )
      )
    )
      schedule();
  });
  observer.observe(form, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeOldValue: true,
    attributeFilter: [
      'class',
      'aria-checked',
      'aria-expanded',
      'aria-selected',
      'checked',
      'value',
      'hidden',
      'style'
    ]
  });
  form.addEventListener('pointerdown', flush, true);
  form.addEventListener('focusin', flush, true);
  const events = ['input', 'change', 'compositionend', 'click'];
  for (const event of events) form.addEventListener(event, schedule, true);
  return () => {
    observer.disconnect();
    form.removeEventListener('pointerdown', flush, true);
    form.removeEventListener('focusin', flush, true);
    window.clearTimeout(timer);
    for (const event of events) form.removeEventListener(event, schedule, true);
  };
}

// The editor can mount after the upload starts. Listen on its document, but
// only sample gestures inside the form. Scripted input/click and background
// DOM mutations must not start an edit. Let native handlers and Vue settle.
export function observeInteractions<Field extends string>(
  doc: Document,
  form: string,
  identify: (target: Element) => Field | undefined,
  before: (field: Field) => void,
  after: () => boolean
) {
  let timer: number | undefined;
  let stopped = false;
  // Some pickers commit after their transition. Retry only unresolved gestures.
  const sample = (attempt = 0) => {
    timer = undefined;
    if (stopped || !after()) return;
    if (!stopped && attempt < 3)
      timer = window.setTimeout(() => sample(attempt + 1), [32, 120, 450][attempt]);
  };
  const start = (event: Event) => {
    if (!event.isTrusted || !(event.target instanceof Element) || !event.target.closest(form))
      return;
    // Native toggles change before click dispatch, on mouse or space release.
    if (
      (event.type === 'pointerup' || event.type === 'keyup') &&
      !event.target.matches('input[type=checkbox], input[type=radio]')
    )
      return;
    if (
      event instanceof KeyboardEvent &&
      !['Enter', ' ', 'Backspace', 'Delete'].includes(event.key)
    )
      return;
    const field = identify(event.target);
    if (!field) return;
    before(field);
    window.clearTimeout(timer);
    timer = window.setTimeout(sample, 0);
  };
  const events = ['beforeinput', 'pointerup', 'keydown', 'keyup', 'click'];
  for (const event of events) doc.addEventListener(event, start, true);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    for (const event of events) doc.removeEventListener(event, start, true);
  };
}
