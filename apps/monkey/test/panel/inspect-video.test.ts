import { expect, it, vi } from 'vitest';
import type { ReadChunkFunc } from 'mediainfo.js';
import { inspectVideo } from '../../src/panel/utils/inspect-video';

const factory = vi.hoisted(() => vi.fn());
vi.mock('mediainfo.js', () => ({ mediaInfoFactory: factory }));

it('skips WASM initialization if the preview closes while the module loads', async () => {
  const controller = new AbortController();
  const pending = inspectVideo(new File(['clip'], 'clip.mp4'), controller.signal);
  // Let the queued inspection start its dynamic import before cancelling.
  await Promise.resolve();
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(factory).not.toHaveBeenCalled();
});

it('reads requested slices, shares the parser across parts and reuses completed results', async () => {
  const first = new File(['part1'], 'clip.mp4');
  const second = new File(['part2'], 'clip.mp4');
  const slice = vi.spyOn(first, 'slice');
  const close = vi.fn();
  const analyzeData = vi.fn(async (size: number, read: ReadChunkFunc) => {
    const data = await read(1, size - 1);
    return { media: { track: [{ '@type': 'Video', ID: String.fromCharCode(data[0]) }] } };
  });
  factory.mockResolvedValue({ analyzeData, close });
  const { signal } = new AbortController();
  const results = await Promise.all([inspectVideo(first, signal), inspectVideo(second, signal)]);
  expect(slice).toHaveBeenCalledWith(4, 5);
  expect(results.map(([track]) => track.ID)).toEqual(['1', '2']);
  expect(close).toHaveBeenCalledOnce();
  expect(await inspectVideo(first, signal)).toEqual(results[0]);
  expect(factory).toHaveBeenCalledOnce();
  expect(analyzeData).toHaveBeenCalledTimes(2);
});

it('stops reading a discarded preview and lets the next part finish', async () => {
  const controller = new AbortController();
  const file = new File(['test'], 'clip.mp4');
  const slice = vi.spyOn(file, 'slice');
  const close = vi.fn();
  const analyzeData = vi
    .fn()
    .mockImplementationOnce((_size, read: ReadChunkFunc) => {
      controller.abort();
      return read(1, 0);
    })
    .mockResolvedValueOnce({ media: { track: [{ '@type': 'Video' }] } });
  factory.mockResolvedValue({ analyzeData, close });
  const cancelled = inspectVideo(file, controller.signal);
  const next = inspectVideo(file, new AbortController().signal);
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
  await expect(next).resolves.toEqual([{ '@type': 'Video' }]);
  expect(slice).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});

it('releases the parser after unrecognized input and does not cache failure', async () => {
  const file = new File(['test'], 'unknown.mp4');
  const close = vi.fn();
  const analyzeData = vi.fn().mockResolvedValue({ media: { track: [{ '@type': 'General' }] } });
  factory.mockResolvedValue({ analyzeData, close });
  const { signal } = new AbortController();
  await expect(inspectVideo(file, signal)).rejects.toThrow('未识别到视频轨道');
  await expect(inspectVideo(file, signal)).rejects.toThrow('未识别到视频轨道');
  expect(close).toHaveBeenCalledTimes(2);
});
