import { it, expect, vi } from 'vitest';
import { pickDirectory } from '../../src/input/picker';

it('propagates errors reading an already selected directory without switching pickers', async () => {
  const error = new DOMException('Cannot read file', 'NotAllowedError');
  vi.stubGlobal('showDirectoryPicker', async () => ({
    name: 'pack',
    values() {
      throw error;
    }
  }));
  await expect(pickDirectory(new AbortController().signal)).rejects.toBe(error);
});

it('ignores a picker rejection after disposal', async () => {
  const controller = new AbortController();
  vi.stubGlobal(
    'showDirectoryPicker',
    vi.fn().mockRejectedValue(new DOMException('', 'AbortError'))
  );
  const selection = pickDirectory(controller.signal);
  controller.abort();
  expect(await selection).toBeNull();
});

it('opens the native picker synchronously and cleans up cancellation', async () => {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement
  ) {
    expect(this.webkitdirectory).toBe(true);
    this.dispatchEvent(new Event('cancel'));
  });
  const selection = pickDirectory(new AbortController().signal);
  expect(click).toHaveBeenCalledOnce();
  expect(await selection).toBeNull();
  expect(document.querySelector('input[type=file]')).toBeNull();
  click.mockRestore();
});
