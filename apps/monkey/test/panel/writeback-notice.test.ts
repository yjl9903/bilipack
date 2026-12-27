import { nextTick, reactive } from 'vue';
import { expect, it, vi } from 'vitest';
import { createTestApp } from '../support/vue';
import WritebackNotice from '../../src/panel/components/summary/WritebackNotice.vue';
import type { LocalState } from '../../src/application/writeback';

it('shows the undo notice for 15 seconds, retains it on hover and ignores synthetic actions', async () => {
  vi.useFakeTimers();
  const local = reactive<LocalState>({
    direct: true,
    current: { changes: [], skipped: [], results: [] }
  });
  const host = document.createElement('div');
  const onUndo = vi.fn();
  const app = createTestApp(WritebackNotice, { local, onUndo });
  try {
    app.mount(host);
    expect(host.textContent).toBe('');
    Object.assign(local, { canUndo: true, message: '已写回本地' });
    await nextTick();
    expect(host.textContent).toContain('已写回本地');
    host.querySelector('button')!.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true }));
    expect(onUndo).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(14999);
    const notice = host.querySelector('.writeback-notice')!;
    notice.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(host.textContent).toContain('撤回');
    notice.dispatchEvent(new MouseEvent('mouseleave'));
    await nextTick();
    await vi.advanceTimersByTimeAsync(15000);
    expect(host.textContent).toBe('');
    Object.assign(local, { message: '已撤回本地写回', canUndo: false });
    await nextTick();
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent).toContain('已撤回');
    await vi.advanceTimersByTimeAsync(4000);
    expect(host.textContent).toBe('');
  } finally {
    app.unmount();
    vi.useRealTimers();
  }
});
