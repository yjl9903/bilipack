import type { MediaInfo, Track } from 'mediainfo.js';

declare const __MEDIAINFO_WASM_URL__: string;

// One WASM instance can inspect the parts in sequence, never concurrently.
const cache = new WeakMap<File, Track[]>();
let queue = Promise.resolve();
let parser: MediaInfo | undefined;
let pending = 0;

export function inspectVideo(file: File, signal: AbortSignal): Promise<Track[]> {
  pending++;
  const result = queue.then(async () => {
    signal.throwIfAborted();
    const cached = cache.get(file);
    if (cached) return cached;
    if (!parser) {
      const { mediaInfoFactory } = await import('mediainfo.js');
      signal.throwIfAborted();
      parser = await mediaInfoFactory({ locateFile: () => __MEDIAINFO_WASM_URL__ });
    }
    signal.throwIfAborted();
    const { media } = await parser.analyzeData(file.size, async (size, offset) => {
      signal.throwIfAborted();
      const bytes = await file.slice(offset, offset + size).arrayBuffer();
      signal.throwIfAborted();
      return new Uint8Array(bytes);
    });
    if (!media?.track.some((track) => track['@type'] === 'Video')) {
      throw new Error('未识别到视频轨道');
    }
    cache.set(file, media.track);
    return media.track;
  });
  queue = result.then(release, release);
  return result;
}

function release() {
  if (--pending === 0) {
    parser?.close();
    parser = undefined;
  }
}
