import { expect, it, vi } from 'vitest';
import {
  subtitleSummary,
  trackCover,
  trackSubtitles
} from '../../src/bilibili/attachment-observer';
import { recordAttachmentEdit } from '../../src/application/attachment-changes';
import type { AttachmentEdit } from '../../src/workflow/attachments';

const zh = { kind: 'subtitle', language: '中文' } as const;
const langs = (...names: string[]) => new Set(names);

it('reads supported language markers without guessing an empty list', () => {
  expect(subtitleSummary('已上传【中文】【En】【日本】字幕修改')).toEqual(
    langs('中文', '英语', '日语')
  );
  expect(subtitleSummary('【中文、English，日本語】')).toEqual(langs('中文', '英语', '日语'));
  expect(subtitleSummary('修改')).toBeUndefined();
});

it('marks a removed and re-added language dirty even with an identical final list', () => {
  const notify = vi.fn();
  const subtitles = trackSubtitles(notify);
  const both = langs('中文', '英语');
  subtitles.closed(both);
  subtitles.dialog(both);
  subtitles.dialog(langs('英语'));
  subtitles.dialog(both);
  subtitles.dialog(both, true);
  subtitles.closed(both);
  subtitles.closed(both);
  expect(notify.mock.calls).toEqual([[{ ...zh, action: 'replaced' }]]);
});

it('does not treat a hidden section, canceled changes or reopening as edits', () => {
  const notify = vi.fn();
  const subtitles = trackSubtitles(notify);
  const initial = langs('中文');
  subtitles.closed(initial);
  subtitles.closed(undefined);
  subtitles.dialog(initial);
  subtitles.dialog(langs());
  subtitles.closed(undefined);
  subtitles.closed(initial);
  subtitles.dialog(initial, true);
  subtitles.closed(initial);
  expect(notify).not.toHaveBeenCalled();
});

it('tracks a last removal, a later upload and additions per language without duplicate rows', () => {
  let changes: AttachmentEdit[] = [];
  const subtitles = trackSubtitles((edit) => {
    changes = recordAttachmentEdit(changes, edit);
  });
  subtitles.closed(langs('中文'));
  subtitles.dialog(langs('中文'));
  subtitles.dialog(langs(), true);
  subtitles.closed(undefined);
  expect(changes).toEqual([{ ...zh, action: 'removed' }]);
  subtitles.closed(langs('中文'));
  subtitles.closed(langs());
  expect(changes).toEqual([{ ...zh, action: 'removed' }]);
  subtitles.closed(langs('中文'));
  subtitles.closed(langs('中文', '英语'));
  expect(changes).toEqual([
    { ...zh, action: 'replaced' },
    { kind: 'subtitle', language: '英语', action: 'added' }
  ]);
  subtitles.closed(langs('中文'));
  expect(changes).toEqual([{ ...zh, action: 'replaced' }]);
  subtitles.closed(langs());
  expect(changes).toEqual([{ ...zh, action: 'removed' }]);
});

it.each(['single', 'dual'] as const)(
  'keeps a %s crop separate from cover changes and ignores an unavailable slot',
  (mode) => {
    const notify = vi.fn();
    const cover = trackCover(mode, notify);
    cover.read('initial');
    cover.confirm(false);
    cover.read(undefined);
    cover.read('cropped');
    cover.confirm(true);
    cover.reset();
    cover.read('cropped');
    expect(notify).not.toHaveBeenCalled();
    cover.confirm(true);
    cover.read('file');
    cover.read('file');
    cover.read('recommended');
    cover.read(null);
    expect(notify.mock.calls).toEqual([
      [{ kind: 'cover', action: 'replaced' }],
      [{ kind: 'cover', action: 'changed' }],
      [{ kind: 'cover', action: 'removed' }]
    ]);
  }
);

it('ignores automatic recommendations for an unconfigured cover but detects confirmed changes', () => {
  const notify = vi.fn();
  const cover = trackCover(undefined, notify);
  cover.read(null);
  cover.read('default');
  cover.confirm(true);
  cover.read('uploaded');
  expect(notify.mock.calls).toEqual([[{ kind: 'cover', action: 'replaced' }]]);
});
