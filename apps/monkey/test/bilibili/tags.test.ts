import { expect, it, vi } from 'vitest';
import { reconcileTags, validateTagCapacity, type TagControls } from '../../src/bilibili/tags';

it('reserves a native tag slot for the topic without treating it as an ordinary tag', () => {
  const nine = Array.from({ length: 9 }, (_, i) => `标签${i}`);
  expect(() => validateTagCapacity(nine, ['话题'])).not.toThrow();
  expect(() => validateTagCapacity([...nine, '第十项'], ['话题'])).toThrow('10 个名额');
  expect(() => validateTagCapacity([...nine, '第十项'], [])).not.toThrow();
  expect(() => validateTagCapacity(['话题'], ['话题'])).toThrow('同名');
  expect(() => validateTagCapacity([], ['话题'])).not.toThrow();
});

function setup(initial: string[]) {
  let now = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const state = { tags: [...initial] };
  const controls: TagControls = {
    read: () => [...state.tags],
    remove: vi.fn(async (index) => {
      state.tags.splice(index, 1);
    }),
    add: vi.fn(async (tag) => {
      state.tags.push(tag);
      return true;
    }),
    pause: async (ms) => {
      now += ms;
    }
  };
  return { state, controls };
}

it('frees a full recommended slot before restoring the missing target', async () => {
  const target = Array.from({ length: 10 }, (_, i) => `目标${i}`);
  const { state, controls } = setup([...target.slice(0, 9), '风景']);
  await reconcileTags(target, controls, new AbortController().signal);
  expect(state.tags).toEqual(target);
  expect(controls.remove).toHaveBeenCalledExactlyOnceWith(9, '风景');
  expect(controls.add).toHaveBeenCalledExactlyOnceWith('目标9');
});

it('cleans recommendations arriving during add and during the stability window', async () => {
  const { state, controls } = setup(['保留']);
  let injected = false;
  controls.add = vi.fn(async (tag) => {
    state.tags.push(tag, '风景');
    return true;
  });
  const pause = controls.pause;
  controls.pause = async (ms) => {
    await pause(ms);
    if (!injected && !state.tags.includes('风景') && state.tags.includes('补齐')) {
      injected = true;
      state.tags.push('风景');
    }
  };
  await reconcileTags(['保留', '补齐'], controls, new AbortController().signal);
  expect(state.tags).toEqual(['保留', '补齐']);
  expect(controls.remove).toHaveBeenCalledTimes(2);
  expect(controls.add).toHaveBeenCalledOnce();
});

it('recovers an input reset and removes duplicates without deleting wanted tags', async () => {
  const { state, controls } = setup(['保留', '保留']);
  controls.add = vi
    .fn()
    .mockRejectedValueOnce(new Error('输入被重置'))
    .mockImplementation(async (tag: string) => {
      state.tags.push(tag);
      return true;
    });
  await reconcileTags(['保留', '补齐'], controls, new AbortController().signal);
  expect(state.tags).toEqual(['保留', '补齐']);
  expect(controls.remove).toHaveBeenCalledExactlyOnceWith(1, '保留');
  expect(controls.add).toHaveBeenCalledTimes(2);
});

it('stops persistent recommendation churn with an actionable mismatch', async () => {
  const { controls } = setup(['风景']);
  controls.remove = vi.fn(async () => {});
  await expect(
    reconcileTags(['目标'], controls, new AbortController().signal)
  ).rejects.toMatchObject({
    message: '标签经补偿重试仍未稳定',
    actual: ['风景']
  });
  expect(Date.now()).toBeGreaterThanOrEqual(23_000);
  expect(Date.now()).toBeLessThan(23_300);
});

it('stops immediately on context cancellation without retrying mutations', async () => {
  const { controls } = setup(['风景']);
  const controller = new AbortController();
  controls.remove = vi.fn(async () => {
    controller.abort();
  });
  await expect(reconcileTags(['目标'], controls, controller.signal)).rejects.toThrow();
  expect(controls.remove).toHaveBeenCalledOnce();
  expect(controls.add).not.toHaveBeenCalled();
});

it('skips unaccepted tags once and reports only the ones still missing after blur', async () => {
  const { state, controls } = setup(['保留']);
  controls.add = vi.fn<TagControls['add']>(async (tag) => {
    if (tag !== '后续') return false;
    state.tags.push(tag);
    return true;
  });
  controls.finish = vi.fn(() => {
    state.tags.push('延迟');
  });
  await expect(
    reconcileTags(['保留', '中日双语字幕', '延迟', '后续'], controls, new AbortController().signal)
  ).rejects.toMatchObject({
    reason: 'unsupported',
    field: 'info.tags',
    actual: ['保留', '后续', '延迟'],
    message: '未能添加标签「中日双语字幕」，已跳过，请在投稿页手动编辑标签'
  });
  expect(vi.mocked(controls.add).mock.calls.flat()).toEqual(['中日双语字幕', '延迟', '后续']);
  expect(controls.finish).toHaveBeenCalledOnce();
});

it('cleans a late recommendation without retrying the rejected tag', async () => {
  const { state, controls } = setup(['保留']);
  controls.add = vi.fn<TagControls['add']>().mockResolvedValue(false);
  controls.finish = vi.fn().mockImplementationOnce(() => state.tags.push('推荐'));
  await expect(
    reconcileTags(['保留', '受限'], controls, new AbortController().signal)
  ).rejects.toMatchObject({ reason: 'unsupported', actual: ['保留'] });
  expect(controls.add).toHaveBeenCalledOnce();
  expect(controls.remove).toHaveBeenCalledExactlyOnceWith(1, '推荐');
});

it('accepts a late readback without retrying a tag that initially timed out', async () => {
  const { state, controls } = setup([]);
  controls.add = vi.fn<TagControls['add']>().mockResolvedValue(false);
  controls.finish = () => {
    state.tags.push('延迟');
  };
  await reconcileTags(['延迟'], controls, new AbortController().signal);
  expect(controls.add).toHaveBeenCalledOnce();
});

it('hands off a tag that the page repeatedly removes after accepting Enter', async () => {
  const { state, controls } = setup(['保留']);
  controls.finish = () => {
    state.tags = state.tags.filter((tag) => tag !== '中日双语字幕');
  };
  await expect(
    reconcileTags(['保留', '中日双语字幕'], controls, new AbortController().signal)
  ).rejects.toMatchObject({
    reason: 'unsupported',
    actual: ['保留']
  });
  expect(controls.add).toHaveBeenCalledTimes(2);
});

it('keeps control errors distinct from rejection and tries later targets', async () => {
  const { state, controls } = setup([]);
  controls.add = vi.fn(async (tag) => {
    await controls.pause(5000);
    if (tag === '失败') throw new Error('输入框不可编辑');
    state.tags.push(tag);
    return true;
  });
  controls.finish = vi.fn();
  await expect(
    reconcileTags(['失败', '后续一', '后续二'], controls, new AbortController().signal)
  ).rejects.toMatchObject({ reason: 'failed', actual: ['后续一', '后续二'] });
  expect(vi.mocked(controls.add).mock.calls.map(([tag]) => tag)).toEqual([
    '失败',
    '失败',
    '后续一',
    '后续二'
  ]);
  expect(controls.finish).toHaveBeenCalledOnce();
});

it('allows ten slow accepted tags and blurs only after the batch', async () => {
  const { state, controls } = setup([]);
  const expected = Array.from({ length: 10 }, (_, i) => `标签${i}`);
  controls.add = vi.fn(async (tag) => {
    await controls.pause(3500);
    state.tags.push(tag);
    return true;
  });
  controls.finish = vi.fn(() => expect(state.tags).toEqual(expected));
  await reconcileTags(expected, controls, new AbortController().signal);
  expect(state.tags).toEqual(expected);
  expect(controls.add).toHaveBeenCalledTimes(10);
  expect(controls.finish).toHaveBeenCalledOnce();
});
