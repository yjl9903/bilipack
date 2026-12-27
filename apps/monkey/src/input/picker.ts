import { readHandles, type DirectoryPicker } from './local';

/** Call synchronously from the click handler; no awaits before input.click(). */
export function pickDirectory(signal: AbortSignal): Promise<File[] | null> {
  const browser = window as Window & { showDirectoryPicker?: DirectoryPicker };
  if (browser.showDirectoryPicker && !signal.aborted) {
    return browser
      .showDirectoryPicker()
      .then((root) => readHandles(root, signal))
      .catch((error) => {
        if (signal.aborted || error.name === 'AbortError') return null;
        throw error;
      });
  }
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.multiple = true;
    input.hidden = true;
    const finish = (files: File[] | null) => {
      cleanup();
      resolve(files);
    };
    const abort = () => finish(null);
    const cleanup = () => {
      input.remove();
      signal.removeEventListener('abort', abort);
    };
    input.addEventListener(
      'change',
      () => finish(input.files?.length ? Array.from(input.files) : null),
      { once: true }
    );
    input.addEventListener('cancel', () => finish(null), { once: true });
    signal.addEventListener('abort', abort, { once: true });
    document.body.append(input);
    try {
      input.click();
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
}
