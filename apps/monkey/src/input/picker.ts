import { readHandles, type DirectoryPicker } from './local';

/** Call synchronously from the click handler; no awaits before input.click(). */
export function pickDirectory(signal: AbortSignal, useFileList = false) {
  const browser = window as Window & { showDirectoryPicker?: DirectoryPicker };
  if (signal.aborted) return Promise.resolve(null);
  if (!useFileList && typeof browser.showDirectoryPicker === 'function')
    return pickWithHandle(browser.showDirectoryPicker.bind(browser), signal);
  return pickFileList(signal);
}

async function pickWithHandle(pick: DirectoryPicker, signal: AbortSignal) {
  let root;
  try {
    root = await pick();
  } catch (error) {
    if (signal.aborted) return null;
    // Cancellation and sensitive paths can both produce AbortError. A fresh click
    // is needed to open a file input after the original user activation expires.
    const name = (error as { name?: string } | null)?.name;
    if (name === 'AbortError' || name === 'NotAllowedError' || name === 'SecurityError')
      return 'retry-with-files' as const;
    throw error;
  }
  if (signal.aborted) return null;
  return readHandles(root, signal);
}

function pickFileList(signal: AbortSignal): Promise<File[] | null> {
  return new Promise((resolve, reject) => {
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
