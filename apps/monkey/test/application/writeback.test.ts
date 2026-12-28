import { expect, it, vi } from 'vitest';
import { createTestController } from '../support/controller';
import { fakeAdapter } from '../support/page-adapter';
import type { FieldTarget } from 'bilipack';
import type { ViewState } from '../../src/application/types';
import { file } from '../support/fixtures';
import type { AttachmentEdit } from '../../src/workflow/attachments';
import type { CoverReadings } from '../../src/workflow/port';
import type { CoverImage } from '../../src/input/types';

async function setup(withCover: boolean | 'dual' = false) {
  let covers!: () => readonly CoverImage[];
  let attachment!: (edit: AttachmentEdit) => void;
  const stopAttachments = vi.fn();
  let crop!: (values: CoverReadings) => void;
  const stopCover = vi.fn();
  let disk = '# keep\n[info]\ntitle = "old" # title\n[interaction]\ncomments = true';
  if (withCover === 'dual')
    disk += '\n[cover]\nmode="dual"\nwide_file="one.png"\nstandard_file="two.png" # keep';
  else if (withCover) disk += '\n[cover]\nfile="one.png"\nstandard_position=[65,50] # keep';
  const values: Record<string, unknown> = {
    'info.title': 'old',
    'info.category': '其他',
    'interaction.comments': true
  };
  let changed!: () => void;
  const stop = vi.fn();
  const adapter = fakeAdapter({
    observeAttachments: (_, notify) => {
      attachment = notify;
      return stopAttachments;
    },
    observeCoverPositions: (read, notify) => {
      covers = read;
      crop = notify;
      return stopCover;
    },
    readField: (field) => values[field],
    observeFields: (listener) => {
      changed = listener;
      return stop;
    }
  });
  const controller = createTestController(adapter);
  let state!: ViewState;
  controller.subscribe((v) => (state = v));
  let staged = '';
  const stream = {
    write: vi.fn(async (text: string) => {
      staged = text;
    }),
    abort: vi.fn(async () => {}),
    close: vi.fn(async () => {
      disk = staged;
    })
  };
  const handle = {
    kind: 'file',
    name: 'bilipack.toml',
    getFile: async () => {
      const f = new File([disk], 'bilipack.toml');
      const bytes = new TextEncoder().encode(disk);
      return Object.assign(f, {
        text: async () => new TextDecoder().decode(bytes),
        arrayBuffer: async () => bytes.buffer
      });
    },
    createWritable: vi.fn(async () => stream)
  };
  const picker = vi.fn(async () => ({
    name: 'pack',
    kind: 'directory',
    async *values() {
      yield handle;
      if (withCover)
        yield {
          kind: 'file',
          name: 'one.png',
          getFile: async () => new File(['image'], 'one.png')
        };
      if (withCover === 'dual')
        yield {
          kind: 'file',
          name: 'two.png',
          getFile: async () => new File(['second'], 'two.png')
        };
    }
  }));
  vi.stubGlobal('showDirectoryPicker', picker);
  const job = controller.importDirectory();
  expect(picker).toHaveBeenCalledOnce();
  await job;
  expect(state.local?.direct).toBe(true);
  expect(handle.createWritable).not.toHaveBeenCalled();
  return {
    controller,
    changed: () => changed(),
    crop,
    covers,
    attachment: (edit: AttachmentEdit) => attachment(edit),
    stopAttachments,
    stopCover,
    stop,
    adapter,
    values,
    stream,
    handle,
    state: () => state,
    disk: () => disk,
    external: () => {
      disk += '# external';
    }
  };
}

it('suggests only post-handover changes, writes a selection, then reuses the new baseline', async () => {
  const { controller, values, changed, adapter, stream, state, disk } = await setup();
  values['info.title'] = 'new';
  values['interaction.comments'] = false;
  changed();
  expect(state().local?.current.changes.map((c) => c.target.field)).toEqual([
    'info.title',
    'interaction.comments'
  ]);
  expect(state().local?.current.skipped.some((s) => s.field === 'info.tags')).toBe(true);
  expect(stream.write).not.toHaveBeenCalled();
  changed();
  await controller.saveLocal(['info.title']);
  expect(disk()).toContain('title = "new" # title');
  expect(disk()).toContain('comments = true');
  expect(state().raw).toBe(disk());
  changed();
  expect(state().local?.current.changes.some((c) => c.target.field === 'info.title')).toBe(false);
  await controller.saveLocal(['interaction.comments']);
  expect(disk()).toContain('comments = false');
  expect(adapter.applyField).not.toHaveBeenCalled();
  await controller.writeConfiguration();
  expect(adapter.applyField).toHaveBeenCalledWith(
    { field: 'info.title', value: 'new' },
    expect.anything(),
    expect.anything()
  );
});

it.each(['disk', 'page', 'dispose', 'edit', 'submission', 'permission'])(
  'never commits a stale or unauthorized preview (%s)',
  async (cause) => {
    const { controller, values, changed, adapter, stream, handle, state, disk, external } =
      await setup();
    values['info.title'] = 'new';
    changed();
    if (cause === 'disk') external();
    if (cause === 'edit') values['info.title'] = 'later';
    if (cause === 'permission')
      handle.createWritable.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    stream.write.mockImplementationOnce(async () => {
      if (cause === 'page') controller.updatePage({ ...adapter.context(), generation: 2 });
      if (cause === 'submission')
        controller.updatePage({ ...adapter.context(), submissionWaiting: true });
      if (cause === 'dispose') controller.dispose();
    });
    await controller.saveLocal(['info.title']);
    expect(stream.close).not.toHaveBeenCalled();
    expect(disk()).toContain('"old"');
    if (['page', 'submission', 'dispose'].includes(cause))
      expect(stream.abort).toHaveBeenCalledOnce();
    else expect(state().local?.message).toMatch(/变化|权限/);
  }
);

it('never writes or downloads when a directory lacks a file handle', async () => {
  let changed!: () => void;
  let title = 'old';
  const controller = createTestController(
    fakeAdapter({
      observeFields: (fn) => {
        changed = fn;
        return () => {};
      },
      readField: (f) => (f === 'info.title' ? title : undefined)
    })
  );
  const original = '[info]\ntitle="old"';
  await controller.importDirectory(async () => [file('pack/bilipack.toml', original)]);
  let state!: ViewState;
  controller.subscribe((v) => (state = v));
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  title = 'new';
  changed();
  await controller.saveLocal(['info.title']);
  expect(download).not.toHaveBeenCalled();
  expect(state.raw).toBe(original);
  expect(state.local?.message).toBeUndefined();
  expect(state.local?.current.changes).toHaveLength(1);
});

it('keeps user edits made during video observation and discards the preview on submission', async () => {
  let changed!: () => void;
  const adapter = fakeAdapter({
    observeFields: (fn) => {
      changed = fn;
      return () => {};
    }
  });
  let page = { ...adapter.context(), video: 'absent' as const, count: 0 } as ReturnType<
    typeof adapter.context
  >;
  adapter.context = () => ({ ...page });
  adapter.uploadVideos = async () => {
    page = { ...page, count: 1, video: 'uploading' };
  };
  let finish!: () => void;
  adapter.waitVideo = () =>
    new Promise<void>((resolve) => {
      finish = resolve;
    });
  const controller = createTestController(adapter);
  let state!: ViewState;
  controller.subscribe((v) => (state = v));
  const job = controller.importDirectory(async () => [
    file('包/bilipack.toml', '[video]\nfile="v.mp4"\n[info]\ntitle="填写"'),
    file('包/v.mp4')
  ]);
  await vi.waitFor(() => expect(state.panelStatus).toBe('video-wait'));
  adapter.readField = () => '已修改';
  changed();
  expect(state.local?.current.changes).toContainEqual({
    target: { field: 'info.title', value: '已修改' },
    before: '填写'
  });
  page = { ...page, video: 'ready' };
  finish();
  await job;
  expect(state.local?.current).toBeDefined();
  controller.updatePage({ ...page, submissionWaiting: true });
  expect(state.local).toBeUndefined();
});

it('tracks only the active form, preserves execution evidence and rebases saved fields', async () => {
  const { controller, values, state, changed, stop, handle, disk } = await setup();
  const { results } = state();
  values['info.title'] = '修改';
  values['interaction.comments'] = false;
  changed();
  expect(state().local?.current.results.filter((r) => r.status === 'different')).toHaveLength(2);
  expect(handle.createWritable).not.toHaveBeenCalled();
  changed();
  await controller.saveLocal(['info.title']);
  expect(state().results).toBe(results);
  expect(state().raw).toBe(disk());
  const rows = state().local?.current.results;
  expect(rows?.find((r) => r.id === 'info.title')).toMatchObject({
    status: 'verified',
    expected: '修改',
    actual: '修改'
  });
  expect(rows?.find((r) => r.id === 'interaction.comments')).toMatchObject({
    status: 'different',
    expected: true,
    actual: false
  });
  controller.clearSelection();
  expect(stop).toHaveBeenCalledOnce();
  changed();
  expect(state().local).toBeUndefined();
});

it('keeps the confirmed values fixed during asynchronous file writes', async () => {
  const { controller, values, state, changed, stream, disk } = await setup();
  values['info.title'] = '确认时';
  changed();
  stream.write.mockImplementationOnce(async () => {
    values['info.title'] = '写入时';
    changed();
    expect(state().local?.current.changes[0].target.value).toBe('确认时');
  });
  await controller.saveLocal(['info.title']);
  expect(stream.abort).toHaveBeenCalledOnce();
  expect(disk()).toContain('"old"');
  expect(state().local?.message).toContain('变化');
  expect(state().local?.current.changes[0].target.value).toBe('写入时');
});

it('restores the last saved value without replaying media or overwriting the file', async () => {
  const { controller, adapter, values, changed, state, disk, handle } = await setup();
  const apply = adapter.applyField;
  adapter.applyField = vi.fn(async (target, signal, page) => {
    await apply(target, signal, page);
    values[target.field] = target.value;
  });
  await controller.writeConfiguration();
  values['info.title'] = 'saved';
  changed();
  await controller.saveLocal(['info.title']);
  expect(state().canWrite).toBe(false);
  values['info.title'] = 'temporary';
  values['interaction.comments'] = false;
  changed();
  expect(state().canWrite).toBe(true);
  await controller.writeConfiguration();
  expect(values['info.title']).toBe('saved');
  expect(values['interaction.comments']).toBe(true);
  expect(state().canWrite).toBe(false);
  expect(state().local?.current.changes).toEqual([]);
  expect(disk()).toContain('"saved"');
  expect(handle.createWritable).toHaveBeenCalledOnce();
  expect(adapter.waitVideo).toHaveBeenCalledOnce();
  expect(adapter.uploadVideos).not.toHaveBeenCalled();
  expect(adapter.applyCovers).not.toHaveBeenCalled();
  expect(adapter.applySubtitle).not.toHaveBeenCalled();
  values['info.title'] = 'other';
  changed();
  controller.updatePage({ ...adapter.context(), generation: 2 });
  expect(state().canWrite).toBe(false);
  await controller.writeConfiguration();
  expect(values['info.title']).toBe('other');
});

function mockCoverFiles() {
  vi.stubGlobal('createImageBitmap', async (file: File) => ({
    width: file.name === 'two.png' ? 960 : 1280,
    height: 720,
    close: vi.fn()
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn()
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((fn) => fn(new Blob(['png'])));
  const revoke = vi.fn();
  let next = 0;
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = () => 'blob:cover-' + ++next;
      static revokeObjectURL = revoke;
    }
  );
  return revoke;
}

it('writes and undoes one dual crop while keeping independent originals and a current observation baseline', async () => {
  mockCoverFiles();
  const { controller, crop, covers, state, disk } = await setup('dual');
  const original = disk();
  const fields = ['cover.standard_position', 'cover.standard_zoom'];
  const changes = () => state().local?.current.changes.map((c) => c.target.field);
  crop({
    'cover.wide_position': [50, 50],
    'cover.wide_zoom': 1,
    'cover.standard_position': [12.3, 45],
    'cover.standard_zoom': 2
  });
  expect(changes()).toEqual(fields);
  await controller.saveLocal(fields);
  expect(disk()).toContain('standard_file="two.png" # keep');
  expect(disk()).toContain('standard_zoom = 2');
  expect(disk()).not.toMatch(/wide_(position|zoom)/);
  expect(covers().map((c) => c.source.file.name)).toEqual(['one.png', 'two.png']);
  expect(covers()[1].source).toMatchObject({ position: [12.3, 45], zoom: 2 });
  expect(changes()).toEqual([]);
  await controller.undoLocal();
  expect(disk()).toBe(original);
  expect(covers()[1].source.position).toEqual([50, 50]);
  expect(covers()[1].source.zoom).toBeUndefined();
  expect(changes()).toEqual(fields);
  controller.clearSelection();
});

it('writes only confirmed cover coordinates, replaces previews and ignores stale confirmations', async () => {
  const revoke = mockCoverFiles();
  const { controller, crop, attachment, stopCover, state, disk, handle } = await setup(true);
  const field = 'cover.standard_position';
  crop({ [field]: [65, 50] });
  expect(state().local?.current.changes).toEqual([]);
  crop({ [field]: [90, 50], 'cover.standard_zoom': 1.5 });
  expect(state().local?.current.results).toContainEqual(
    expect.objectContaining({
      id: field,
      status: 'different',
      expected: [65, 50],
      actual: [90, 50]
    })
  );
  expect(state().local?.current.results.filter((r) => r.id === field)).toMatchObject([
    { cropZoom: { expected: 1, actual: 1.5 } }
  ]);
  await controller.saveLocal([field, 'cover.standard_zoom', 'info.category']);
  expect(disk()).toContain('standard_zoom = 1.5');
  expect(disk()).toContain('standard_position=[90,50] # keep');
  expect(disk()).not.toContain('category');
  expect(revoke).toHaveBeenCalledTimes(2);
  expect(state().local?.current.changes).toEqual([]);
  crop({ [field]: '无法匹配' });
  expect(state().local?.current.skipped).toContainEqual({ field, reason: '无法匹配' });
  await controller.saveLocal([field]);
  expect(handle.createWritable).toHaveBeenCalledOnce();
  crop({ [field]: [20, 50] });
  expect(state().local?.current.changes).toHaveLength(1);
  attachment({ kind: 'cover', action: 'replaced' });
  crop({ [field]: [35, 50] });
  expect(state().local?.current.changes).toEqual([]);
  expect(state().attachmentChanges?.[0].id).toBe('cover');
  await controller.saveLocal([field]);
  expect(handle.createWritable).toHaveBeenCalledOnce();
  await controller.undoLocal();
  expect(disk()).toContain('standard_position=[65,50] # keep');
  expect(disk()).not.toContain('standard_zoom');
  expect(revoke).toHaveBeenCalledTimes(4);
  expect(state().attachmentChanges?.[0].id).toBe('cover');
  controller.clearSelection();
  expect(stopCover).toHaveBeenCalledOnce();
  crop({ [field]: [20, 50] });
  expect(state().local).toBeUndefined();
});

it('tracks switches and choices omitted by TOML on first reveal, undo and writeback', async () => {
  const { controller, values, changed, state, disk } = await setup();
  const initial = {
    'display.watermark': false,
    'display.visibility': '公开可见',
    'display.hide_from_profile': false,
    'rights.allow_recreation': false,
    'commercial.enabled': false,
    'media.dolby_audio': false,
    'media.hires_audio': false,
    'interaction.danmaku': true,
    'interaction.selected_comments': false
  };
  Object.assign(values, initial);
  changed();
  expect(state().local?.current.changes).toEqual([]);
  for (const [field, value] of Object.entries(initial)) {
    values[field] = typeof value === 'boolean' ? !value : '仅自己可见';
    changed();
    expect(state().local?.current.changes).toEqual([
      { target: { field, value: values[field] }, before: undefined }
    ]);
    expect(state().local?.current.results).toContainEqual(
      expect.objectContaining({ id: field, status: 'different', actual: values[field] })
    );
    values[field] = value;
    changed();
    expect(state().local?.current.changes).toEqual([]);
  }
  values['interaction.danmaku'] = false;
  values['display.watermark'] = true;
  changed();
  await controller.saveLocal(['interaction.danmaku', 'display.watermark']);
  expect(disk()).toContain('danmaku = false');
  expect(disk()).toContain('watermark = true');
  expect(disk()).not.toMatch(/visibility|dolby_audio|category/);
  expect(state().local?.current.changes).toEqual([]);
});

it('pairs newly revealed values with their controls and removes invalidated keys on reversal', async () => {
  const { controller, values, changed, state, disk } = await setup();
  const edits = () => state().local!.current.changes.map((c) => c.target);
  const save = () => controller.saveLocal(edits().map((t) => t.field));
  Object.assign(values, {
    'publish.scheduled': false,
    'publish.collection': '',
    'info.declaration': '内容无需标注'
  });
  changed();
  expect(edits()).toEqual([]);
  const next = {
    'publish.scheduled': true,
    'publish.at': '2027-01-01T00:00:00.000Z',
    'info.declaration': '内容为转载',
    'info.source': 'https://example.com/original',
    'publish.collection': '合集',
    'publish.collection_update_push': false
  };
  Object.assign(values, next);
  changed();
  expect(Object.fromEntries(edits().map((t) => [t.field, t.value]))).toEqual(next);
  await save();
  expect(disk()).toContain('collection_update_push = false');
  expect(edits()).toEqual([]);
  Object.assign(values, {
    'publish.scheduled': false,
    'publish.collection': '',
    'info.declaration': '内容无需标注'
  });
  for (const key of ['publish.at', 'info.source', 'publish.collection_update_push'])
    delete values[key];
  changed();
  expect(edits().filter((t) => t.value === null)).toHaveLength(3);
  await save();
  expect(disk()).toContain('scheduled = false');
  expect(disk()).not.toMatch(/at = |source = |collection_update_push/);
  expect(edits()).toEqual([]);
});

it('keeps attachment changes separate from local writes and field restoration', async () => {
  const { controller, adapter, state, attachment, values, changed, handle, disk } = await setup();
  await controller.writeConfiguration();
  attachment({ kind: 'subtitle', language: '中文', action: 'removed' });
  expect(state().local?.current.changes).toEqual([]);
  expect(state().canWrite).toBe(false);
  await controller.saveLocal(['subtitles.中文']);
  expect(handle.createWritable).not.toHaveBeenCalled();
  values['info.title'] = '保存';
  changed();
  await controller.saveLocal(['info.title']);
  expect(state().attachmentChanges?.[0].message).toContain('已删除');
  expect(disk()).not.toContain('subtitles');
  values['info.title'] = '恢复';
  changed();
  await controller.writeConfiguration();
  expect(state().attachmentChanges?.[0].message).toContain('已删除');
  expect(adapter.applySubtitle).not.toHaveBeenCalled();
  attachment({ kind: 'subtitle', language: '中文', action: 'added' });
  expect(state().attachmentChanges).toHaveLength(1);
  expect(state().attachmentChanges?.[0].message).toContain('重新上传');
});

it.each([1, 2])('stops a changed video session with %i parts', async (count) => {
  const { controller, state, adapter, stopAttachments, attachment, handle } = await setup();
  await controller.writeConfiguration();
  controller.updatePage({ ...adapter.context(), count, generation: 2 });
  attachment({ kind: 'subtitle', language: '中文', action: 'removed' });
  expect(stopAttachments).toHaveBeenCalledTimes(2);
  expect(state().panelStatus).toBe('interrupted');
  expect(state().attachmentChanges?.map((row) => row.id)).toEqual(['video']);
  expect(state().local).toBeUndefined();
  expect(state().canWrite).toBe(false);
  await controller.saveLocal(['info.title']);
  expect(handle.createWritable).not.toHaveBeenCalled();
});

it('keeps the native schedule offset on screen and the same UTC instant through saving', async () => {
  const { values, changed, state, controller, disk, adapter } = await setup();
  adapter.matchesField = (field, a, b) =>
    field === 'publish.at' ? Date.parse(String(a)) === Date.parse(String(b)) : a === b;
  values['publish.scheduled'] = false;
  changed();
  values['publish.scheduled'] = true;
  values['publish.at'] = '2026-12-28T14:30:00+08:00';
  changed();
  const time = () => state().local!.current.results.find((row) => row.id === 'publish.at');
  expect(time()?.actual).toBe('2026-12-28T14:30:00+08:00');
  await controller.saveLocal(['publish.scheduled', 'publish.at']);
  expect(disk()).toContain('2026-12-28T06:30:00.000Z');
  expect(time()?.status).toBe('verified');
  values['publish.at'] = '2026-12-28T03:00:00-03:30';
  changed();
  expect(time()?.actual).toBe('2026-12-28T03:00:00-03:30');
  expect(state().local?.current.changes).toEqual([]);
});

it('undo restores the exact local text and baseline without touching newer page edits', async () => {
  const { controller, values, changed, state, disk, adapter, handle } = await setup();
  const original = disk();
  values['info.title'] = '第一次';
  changed();
  await controller.saveLocal(['info.title']);
  expect(state().local?.canUndo).toBe(true);
  values['info.title'] = '第二次';
  values['interaction.comments'] = false;
  changed();
  expect(state().local?.canUndo).toBe(true);
  await Promise.all([controller.undoLocal(), controller.undoLocal()]);
  expect(state().local?.canUndo).toBe(false);
  expect(disk()).toBe(original);
  expect(state().raw).toBe(original);
  expect(state().local?.current.changes.map((c) => c.target.value)).toEqual(['第二次', false]);
  expect(state().local?.current.changes[0].before).toBe('old');
  expect(adapter.applyField).not.toHaveBeenCalled();
  await controller.undoLocal();
  expect(handle.createWritable).toHaveBeenCalledTimes(2);
});

it('only undoes the latest write and reopens both schedule edits as a pair', async () => {
  const { controller, values, changed, state, disk } = await setup();
  values['publish.scheduled'] = false;
  values['info.title'] = '保存的标题';
  changed();
  await controller.saveLocal(['info.title']);
  const first = disk();
  values['publish.scheduled'] = true;
  values['publish.at'] = '2026-12-28T03:43:00+08:00';
  changed();
  await controller.saveLocal(['publish.scheduled', 'publish.at']);
  expect(disk()).toContain('[publish]');
  await controller.undoLocal();
  expect(disk()).toBe(first);
  expect(state().local?.current.changes.map((c) => c.target.field)).toEqual([
    'publish.scheduled',
    'publish.at'
  ]);
  await controller.undoLocal();
  expect(disk()).toBe(first);
});

it.each(['external', 'during', 'clear', 'switch', 'permission'])(
  'does not overwrite changed files or use stale undo state (%s)',
  async (reason) => {
    const { controller, values, changed, state, disk, stream, handle, adapter, external } =
      await setup();
    values['info.title'] = '更新';
    changed();
    await controller.saveLocal(['info.title']);
    const saved = disk();
    if (reason === 'external') external();
    if (reason === 'during') stream.write.mockImplementationOnce(async () => external());
    if (reason === 'clear') controller.clearSelection();
    if (reason === 'switch') controller.updatePage({ ...adapter.context(), generation: 2 });
    if (reason === 'permission')
      handle.createWritable.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    await controller.undoLocal();
    expect(stream.close).toHaveBeenCalledTimes(1);
    if (reason === 'clear' || reason === 'switch') {
      expect(handle.createWritable).toHaveBeenCalledOnce();
      expect(state().local).toBeUndefined();
    } else {
      expect(state().local?.failed).toBe(true);
      expect(state().raw).toBe(saved);
      expect(state().local?.message).toMatch(/变化|权限/);
    }
    expect(disk()).toBe(['external', 'during'].includes(reason) ? saved + '# external' : saved);
    if (reason === 'permission') {
      await controller.undoLocal();
      expect(disk()).toContain('"old"');
    }
  }
);

it('keeps edits while other fields run, including the last edit just before video observation', async () => {
  const { controller, adapter, values, state, disk, stream } = await setup();
  let begin!: (field: FieldTarget['field']) => void;
  let end!: () => void;
  const stop = vi.fn();
  adapter.observeInteractions = (start, finish) => {
    begin = start;
    end = finish;
    return stop;
  };
  const apply = adapter.applyField;
  values['info.title'] = 'initial mismatch';
  values['interaction.comments'] = false;
  adapter.applyField = async (target, signal, page) => {
    await apply(target, signal, page);
    values[target.field] = target.value;
    if (target.field !== 'interaction.comments') return;
    begin('info.title');
    values['info.category'] = '平台推荐';
    values['info.title'] = 'manual';
    values['media.hires_audio'] = false; // first visible default
    end();
    expect(state().panelStatus).toBe('executing');
    expect(state().local?.current.changes.map((c) => c.target.field)).toEqual(['info.title']);
    await controller.saveLocal(['info.title']);
    expect(stream.write).not.toHaveBeenCalled();
    begin('info.title');
    values['info.title'] = 'old';
    end();
    expect(state().local?.current.changes).toEqual([]);
    begin('info.title');
    begin('media.hires_audio');
    values['info.title'] = 'final';
    values['media.hires_audio'] = true;
    // The workflow finishes before the gesture's delayed callback.
  };
  await controller.writeConfiguration();
  end();
  expect(stop).toHaveBeenCalledOnce();
  expect(state().local?.current.changes.map((c) => c.target)).toEqual([
    { field: 'info.title', value: 'final' },
    { field: 'media.hires_audio', value: true }
  ]);
  await controller.saveLocal(['info.title', 'media.hires_audio']);
  expect(disk()).toContain('title = "final" # title');
  expect(disk()).toMatch(/hires_audio\s*=\s*true/);
  expect(disk()).not.toContain('category');
  await controller.undoLocal();
  expect(disk()).toContain('title = "old"');
  expect(state().local?.current.changes).toHaveLength(2);
});

it('does not claim superseded edits or unrelated platform defaults as manual edits', async () => {
  const { controller, adapter, values, state } = await setup();
  let edit!: (action: () => void) => void;
  adapter.observeInteractions = (before, after) => {
    edit = (action) => {
      before('info.title');
      action();
      after();
    };
    return () => {};
  };
  adapter.waitEditor = async () => {
    edit(() => {
      values['info.title'] = 'manual';
    });
    values['info.title'] = 'platform';
    values['info.category'] = '推荐';
  };
  await controller.writeConfiguration();
  expect(state().local?.current.changes).toEqual([]);
  expect(state().local?.current.results).toContainEqual(
    expect.objectContaining({ id: 'info.title', status: 'different', actual: 'platform' })
  );
});

it('keeps a manual edit made during initial comparison without including the initial mismatch', async () => {
  const values: Record<string, unknown> = { 'info.title': 'existing', 'info.category': '音乐' };
  let edit!: () => void;
  const adapter = fakeAdapter({
    readField: (field) => values[field],
    observeInteractions: (before, after) => {
      edit = () => {
        before('info.category');
        values['info.category'] = '动画';
        after();
      };
      return () => {};
    },
    verifyField: async () => {
      edit();
      return { matches: false, actual: 'existing', message: 'different' };
    }
  });
  const controller = createTestController(adapter);
  let state!: ViewState;
  controller.subscribe((s) => (state = s));
  await controller.importDirectory(async () => [file('p/bilipack.toml', '[info]\ntitle="local"')]);
  const pending = () => state.local?.current.changes.map((c) => c.target);
  expect(pending()).toEqual([{ field: 'info.category', value: '动画' }]);
  adapter.verifyField = async () => ({ matches: true, message: 'ok' });
  adapter.applyField = async (target) => {
    values[target.field] = target.value;
  };
  await controller.writeConfiguration();
  expect(values['info.title']).toBe('local');
  expect(pending()).toEqual([{ field: 'info.category', value: '动画' }]);
});

it('drops in-flight previews and detaches the gesture observer when the page changes', async () => {
  const { controller, adapter, values, state, stream } = await setup();
  let begin!: (field: FieldTarget['field']) => void;
  let end!: () => void;
  const stop = vi.fn();
  adapter.observeInteractions = (before, after) => {
    begin = before;
    end = after;
    return stop;
  };
  adapter.waitEditor = async () => {
    begin('info.title');
    values['info.title'] = 'draft';
    end();
    expect(state().local?.current.changes).toHaveLength(1);
    controller.updatePage({ ...adapter.context(), generation: 2 });
    expect(stop).toHaveBeenCalledOnce();
  };
  await controller.writeConfiguration();
  begin('info.title');
  values['info.title'] = 'another video';
  end();
  expect(state().panelStatus).toBe('interrupted');
  expect(state().local).toBeUndefined();
  await controller.saveLocal(['info.title']);
  expect(stream.write).not.toHaveBeenCalled();
});

function interactions(adapter: ReturnType<typeof fakeAdapter>) {
  let begin!: (field: FieldTarget['field']) => void;
  let flush!: () => boolean;
  adapter.observeInteractions = (before, after) => {
    begin = before;
    flush = after;
    return () => {};
  };
  return {
    begin: (field: FieldTarget['field']) => begin(field),
    flush: () => flush(),
    edit(field: FieldTarget['field'], change: () => void) {
      begin(field);
      change();
      flush();
    }
  };
}

it('limits a title gesture to two title reads even if unrelated tags disappear', async () => {
  const { controller, adapter, state, values, disk } = await setup();
  const user = interactions(adapter);
  const read = vi.fn(adapter.readField);
  adapter.readField = read;
  let calls: string[] = [];
  adapter.waitEditor = async () => {
    values['info.tags'] = ['音乐'];
    read.mockClear();
    user.edit('info.title', () => {
      values['info.title'] = 'new';
      values['info.tags'] = [];
    });
    calls = read.mock.calls.map(([field]) => field);
  };
  await controller.writeConfiguration();
  expect(calls).toEqual(['info.title', 'info.title']);
  const fields = state().local!.current.changes.map(({ target }) => target.field);
  expect(fields).toEqual(['info.title']);
  await controller.saveLocal(fields);
  expect(disk()).toContain('title = "new"');
  expect(disk()).not.toContain('tags');
});

it('keeps a switch toggled immediately before writing even before the batched read', async () => {
  const { controller, state, values, changed } = await setup();
  values['media.hires_audio'] = false;
  changed();
  values['media.hires_audio'] = true;
  await controller.writeConfiguration();
  expect(state().local?.current.changes.map(({ target }) => target)).toEqual([
    { field: 'media.hires_audio', value: true }
  ]);
});

it.each([true, false])(
  'rechecks a hidden edit upon expansion (still edited: %s)',
  async (stillEdited) => {
    const { controller, adapter, state, values, changed } = await setup();
    const user = interactions(adapter);
    adapter.waitEditor = async () => {
      values['media.hires_audio'] = false;
      user.edit('media.hires_audio', () => {
        values['media.hires_audio'] = true;
      });
      delete values['media.hires_audio'];
    };
    await controller.writeConfiguration();
    expect(state().local?.current.changes).toEqual([]);
    values['media.hires_audio'] = stillEdited;
    changed();
    expect(state().local?.current.changes.map(({ target }) => target)).toEqual(
      stillEdited ? [{ field: 'media.hires_audio', value: true }] : []
    );
  }
);

it('keeps a delayed toggle while ignoring an unrelated platform change', async () => {
  const { controller, adapter, values, state } = await setup();
  const user = interactions(adapter);
  const pendingReads: boolean[] = [];
  adapter.waitEditor = async () => {
    values['media.hires_audio'] = false;
    user.begin('media.hires_audio');
    pendingReads.push(user.flush());
    values['info.category'] = '推荐';
    values['media.hires_audio'] = true;
    pendingReads.push(user.flush());
  };
  await controller.writeConfiguration();
  expect(pendingReads).toEqual([true, false]);
  expect(state().local?.current.changes.map(({ target }) => target)).toEqual([
    { field: 'media.hires_audio', value: true }
  ]);
});

it('drops a superseded preview before verification and restarts tracking from the script value', async () => {
  const { controller, adapter, values, state } = await setup();
  const user = interactions(adapter);
  let atVerification: unknown;
  adapter.waitEditor = async () => {
    values['info.title'] = 'A';
    user.edit('info.title', () => {
      values['info.title'] = 'B';
    });
  };
  adapter.applyField = async (target) => {
    values[target.field] = target.value;
  };
  adapter.verifyField = async (target) => {
    if (target.field === 'info.title') {
      atVerification = state().local?.current.changes;
      user.edit('info.title', () => {
        values['info.title'] = 'A';
      });
    }
    return { matches: true, message: 'ok' };
  };
  await controller.writeConfiguration();
  expect(atVerification).toEqual([]);
  expect(state().local?.current.changes.map(({ target }) => target)).toEqual([
    { field: 'info.title', value: 'A' }
  ]);
});

it('does not offer write actions when the editor disappears during comparison', async () => {
  const adapter = fakeAdapter();
  const user = interactions(adapter);
  const page = adapter.context();
  const controller = createTestController(adapter);
  let state!: ViewState;
  controller.subscribe((s) => (state = s));
  let title = 'initial';
  adapter.context = () => ({ ...page });
  adapter.readField = (field) => (field === 'info.title' ? title : undefined);
  adapter.verifyField = async () => {
    user.edit('info.title', () => {
      title = 'manual';
    });
    page.submissionWaiting = true;
    page.editor = false;
    controller.updatePage(page);
    return { matches: false, message: 'waiting' };
  };
  await controller.importDirectory(async () => [file('p/bilipack.toml', '[info]\ntitle="local"')]);
  expect(state.local).toBeUndefined();
  expect(state.canWrite).toBe(false);
  expect(state.panelStatus).toBe('video-wait');
  await controller.writeConfiguration();
  expect(adapter.applyField).not.toHaveBeenCalled();
});

it('invalidates the compared page before writing if submission starts between observations', async () => {
  const { controller, state, adapter } = await setup();
  const page = { ...adapter.context(), submissionWaiting: true, editor: false };
  adapter.context = () => page;
  await controller.writeConfiguration();
  expect(state().panelStatus).toBe('video-wait');
  expect(state().local).toBeUndefined();
  expect(state().canWrite).toBe(false);
  expect(adapter.applyField).not.toHaveBeenCalled();
  expect(adapter.waitVideo).not.toHaveBeenCalled();
});

it('limits a scheduled gesture to the switch and the newly revealed time', async () => {
  const { controller, state, adapter, values } = await setup();
  const user = interactions(adapter);
  const time = '2027-01-01T00:00:00.000Z';
  let preview: unknown;
  adapter.waitEditor = async () => {
    values['publish.scheduled'] = false;
    user.edit('publish.scheduled', () => {
      values['publish.scheduled'] = true;
      values['publish.at'] = time;
      values['info.category'] = '自动更新';
    });
    preview = state().local?.current.changes.map(({ target }) => target);
  };
  await controller.writeConfiguration();
  expect(preview).toEqual([
    { field: 'publish.scheduled', value: true },
    { field: 'publish.at', value: time }
  ]);
  expect(state().local?.current.changes.map(({ target }) => target)).toEqual(preview);
});
