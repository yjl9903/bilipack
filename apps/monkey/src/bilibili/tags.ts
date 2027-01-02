import { FieldReadbackError } from '../workflow/port';

export function validateTagCapacity(tags: readonly string[], topics: readonly string[]) {
  if (tags.length + topics.length > 10)
    throw new Error('普通标签与话题合计不能超过页面的 10 个名额');
  if (tags.some((tag) => topics.includes(tag)))
    throw new Error('普通标签与话题同名，页面无法独立保留两项，请从普通标签中移除该名称');
}

export interface TagControls {
  read(): string[];
  remove(index: number, tag: string): Promise<void>;
  /** False means Enter was sent but the tag was not accepted. Control errors throw. */
  add(tag: string): Promise<boolean>;
  pause(ms: number): Promise<void>;
  finish?(): void;
}

/** Reconcile live recommendations and input resets without clearing wanted tags. */
export async function reconcileTags(
  expected: readonly string[],
  controls: TagControls,
  signal: AbortSignal
) {
  // Leave room for transient resets without starving later targets.
  const deadline = Date.now() + Math.max(20_000, expected.length * 13_000 + 10_000);
  const attempts = new Map<string, 'retry' | 'manual' | 'failed'>();
  const canAdd = (tag: string) => !attempts.has(tag) || attempts.get(tag) === 'retry';
  let stableSince: number | undefined;
  let lastError: unknown;
  const extraIndex = (actual: readonly string[]) => {
    const seen = new Set<string>();
    return actual.findIndex((tag) => {
      if (!expected.includes(tag) || seen.has(tag)) return true;
      seen.add(tag);
      return false;
    });
  };
  const cleanExtras = async () => {
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const actual = controls.read();
      const extra = extraIndex(actual);
      if (extra === -1) return true;
      try {
        await controls.remove(extra, actual[extra]);
      } catch (error) {
        signal.throwIfAborted();
        lastError = error;
      }
      await controls.pause(300);
    }
    return false;
  };
  let finished = false;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const actual = controls.read();
    const missing = expected.filter((tag) => !actual.includes(tag));
    if (finished && extraIndex(actual) === -1) {
      if (!missing.length) {
        stableSince ??= Date.now();
        if (Date.now() - stableSince >= 1500) return;
        await controls.pause(150);
        continue;
      }
      if (missing.every((tag) => attempts.get(tag) === 'manual'))
        throw new FieldReadbackError(
          'info.tags',
          `未能添加标签「${missing.join('」、「')}」，已跳过，请在投稿页手动编辑标签`,
          actual,
          'unsupported'
        );
      if (!missing.some(canAdd)) break;
    }

    stableSince = undefined;
    if (!(await cleanExtras())) break;
    for (const tag of expected) {
      while (canAdd(tag) && !controls.read().includes(tag)) {
        signal.throwIfAborted();
        if (!(await cleanExtras())) break;
        const retry = attempts.has(tag);
        try {
          const accepted = await controls.add(tag);
          // Retry an accepted tag once if the page later removes it.
          attempts.set(tag, accepted && !retry ? 'retry' : 'manual');
        } catch (error) {
          signal.throwIfAborted();
          attempts.set(tag, retry ? 'failed' : 'retry');
          lastError = error;
        }
        await controls.pause(300);
      }
    }
    signal.throwIfAborted();
    controls.finish?.();
    finished = true;
    // The page can still accept or remove a tag after blur.
    await controls.pause(700);
  }
  signal.throwIfAborted();
  throw new FieldReadbackError(
    'info.tags',
    '标签经补偿重试仍未稳定' + (lastError instanceof Error ? `；${lastError.message}` : ''),
    [...controls.read()]
  );
}
