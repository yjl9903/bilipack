import type { AttachmentEdit, AttachmentWatch } from '../workflow/attachments';
import { visible } from './controls';

const aliases = new Map([
  ['En', '英语'],
  ['English', '英语'],
  ['日本', '日语'],
  ['日本語', '日语']
]);
const language = (label: string) => aliases.get(label.trim()) ?? label.trim();
type Languages = Set<string>;

export function subtitleSummary(text: string): Languages | undefined {
  const result: Languages = new Set();
  for (const match of text.matchAll(/【([^】]+)】/g)) {
    for (const label of match[1].split(/[、,，]/)) {
      const key = language(label);
      if (key) result.add(key);
    }
  }
  return result.size ? result : undefined;
}

function readSummary(root: Element): Languages | undefined {
  const section = root.querySelector('.subtitle-setting-wrp');
  if (!section || !visible(section)) return;
  const summary = section.querySelector('.subtitle-list');
  if (summary && visible(summary)) {
    const languages = subtitleSummary(summary.textContent ?? '');
    if (languages) return languages;
  }
  if (
    Array.from(section.querySelectorAll('button')).some(
      (button) => visible(button) && button.textContent?.trim() === '上传字幕'
    )
  )
    return new Set();
}

function dialogRows(dialog: Element): Languages {
  const result: Languages = new Set();
  for (const row of dialog.querySelectorAll('.modal-content-file-list-item')) {
    const key = language(row.querySelector('.type')?.textContent ?? '');
    if (key) result.add(key);
  }
  return result;
}

// Removing a language makes it dirty on confirmation, even if it was re-added.
export function trackSubtitles(notify: (edit: AttachmentEdit) => void) {
  let previous: Languages | undefined;
  let draft: Languages | undefined;
  const removed = new Set<string>();
  let confirmed = false;
  let awaitingSummary = false;
  function commit(next: Languages) {
    if (previous) {
      for (const key of previous) {
        if (!next.has(key)) notify({ kind: 'subtitle', language: key, action: 'removed' });
        else if (removed.has(key)) notify({ kind: 'subtitle', language: key, action: 'replaced' });
      }
      for (const key of next) {
        if (!previous.has(key)) notify({ kind: 'subtitle', language: key, action: 'added' });
      }
    }
    previous = next;
  }
  return {
    dialog(rows: Languages, confirm = false) {
      if (confirmed) return;
      previous ??= rows;
      awaitingSummary = false;
      if (draft) {
        for (const key of draft) if (!rows.has(key)) removed.add(key);
      }
      draft = rows;
      confirmed = confirm;
    },
    closed(summary: Languages | undefined) {
      // A confirmed dialog is authoritative even when the surrounding settings
      // are collapsed or their language markers update one render later.
      if (confirmed && draft) {
        commit(draft);
        awaitingSummary = true;
      }
      draft = undefined;
      removed.clear();
      confirmed = false;
      if (!summary) return;
      if (
        awaitingSummary &&
        previous &&
        (summary.size !== previous.size || [...previous].some((key) => !summary.has(key)))
      )
        return;
      awaitingSummary = false;
      commit(summary);
    }
  };
}

function coverImage(root: Element) {
  const slot = root.querySelector<HTMLElement>('.cover-module-main .cover-img');
  if (slot && visible(slot)) {
    const image = slot.style.backgroundImage;
    return image && image !== 'none' ? image : undefined;
  }
  const empty = root.querySelector('.cover-module-main .cover-empty');
  return empty && visible(empty) ? null : undefined;
}

// Wait for a committed preview. Selecting a file, closing the editor or losing
// sight of the slot while the page re-renders is insufficient on its own.
export function trackCover(mode: AttachmentWatch['cover'], notify: (edit: AttachmentEdit) => void) {
  let previous: string | null | undefined;
  let pending: 'crop' | 'replace' | 'change' | undefined;
  return {
    confirm(selected: boolean) {
      pending = selected ? 'replace' : mode === 'single' ? 'crop' : 'change';
    },
    reset() {
      pending = undefined;
    },
    read(next: string | null | undefined) {
      if (next === undefined || previous === next) return;
      if (previous !== undefined && (pending || mode)) {
        if (!next) notify({ kind: 'cover', action: 'removed' });
        else if (!previous) notify({ kind: 'cover', action: 'added' });
        else if (pending !== 'crop')
          notify({ kind: 'cover', action: pending === 'replace' ? 'replaced' : 'changed' });
      }
      pending = undefined;
      previous = next;
    }
  };
}

export function observeAttachments(
  doc: Document,
  root: Element,
  options: AttachmentWatch,
  notify: (edit: AttachmentEdit) => void
) {
  const subtitles = trackSubtitles(notify);
  const cover = trackCover(options.cover, notify);
  let fileSelected = false;
  let timeout: number | undefined;
  const dialog = () =>
    Array.from(doc.querySelectorAll('.subtitle-upload .bcc-dialog')).find(visible);
  function click(event: Event) {
    if (!(event.target instanceof Element)) return;
    const target = event.target;
    const modal = options.subtitles && target.closest('.subtitle-upload .bcc-dialog');
    if (modal) {
      const button = target.closest('.modal-footer-button');
      if (button?.matches(':disabled,.is-disabled')) return;
      subtitles.dialog(dialogRows(modal), button?.textContent?.trim() === '确认');
    }
    const button = target.closest('.cover-editor-button .button, .cover-editor-button .submit');
    if (!button || button.matches('.disabled,:disabled')) return;
    window.clearTimeout(timeout);
    if (button.matches('.submit')) {
      cover.confirm(fileSelected);
      timeout = window.setTimeout(cover.reset, 30000);
    } else cover.reset();
    fileSelected = false;
  }
  function change(event: Event) {
    const field = event.target;
    if (
      field instanceof HTMLInputElement &&
      field.type === 'file' &&
      field.files?.length &&
      field.closest('.cover-editor')
    )
      fileSelected = true;
  }
  function scan() {
    if (options.subtitles) {
      const modal = dialog();
      if (modal) subtitles.dialog(dialogRows(modal));
      else subtitles.closed(readSummary(root));
    }
    if (Array.from(doc.querySelectorAll('.cover-editor')).some(visible)) return;
    fileSelected = false;
    cover.read(coverImage(root));
  }
  scan();
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        ({ type, target }) =>
          type === 'childList' ||
          (target instanceof Element ? target : target.parentElement)?.closest(
            '.subtitle-upload, .subtitle-setting-wrp, .cover-module-main, .cover-editor'
          )
      )
    )
      scan();
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'style']
  });
  doc.addEventListener('click', click, true);
  doc.addEventListener('change', change, true);
  return () => {
    observer.disconnect();
    window.clearTimeout(timeout);
    doc.removeEventListener('click', click, true);
    doc.removeEventListener('change', change, true);
  };
}
