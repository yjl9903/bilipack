// Only the root config needs a handle after directory enumeration.
const handles = new WeakMap<File, FileSystemFileHandle>();
export function configHandle(file: File) {
  return handles.get(file);
}

type Directory = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemFileHandle | Directory>;
};

export async function readHandles(root: Directory, signal: AbortSignal) {
  const files: File[] = [];
  async function visit(directory: Directory, path: string) {
    signal.throwIfAborted();
    for await (const child of directory.values()) {
      signal.throwIfAborted();
      const relative = path + '/' + child.name;
      if (child.kind === 'directory') await visit(child, relative);
      else {
        const file = await child.getFile();
        Object.defineProperty(file, 'webkitRelativePath', { value: relative });
        if (directory === root && child.name === 'bilipack.toml') handles.set(file, child);
        files.push(file);
      }
    }
  }
  await visit(root, root.name);
  return files;
}

export type DirectoryPicker = () => Promise<Directory>;

export async function writeLocal(
  handle: FileSystemFileHandle,
  before: string,
  after: string,
  check: () => void,
  prepare?: () => Promise<void>
) {
  const read = async () =>
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      await (await handle.getFile()).arrayBuffer()
    );
  // createWritable requests permission in the confirmation click. Changes stay staged until close.
  const stream = await handle.createWritable();
  try {
    check();
    const current = await read();
    const bom = current.startsWith('\uFEFF') ? '\uFEFF' : '';
    if (current !== bom + before) throw new Error('本地 bilipack.toml 已变化，请重新导入后比对。');
    await prepare?.();
    check();
    await stream.write(bom + after);
    if ((await read()) !== current) throw new Error('写入期间文件已变化，请重新导入。');
    check();
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
  if ((await read()).replace(/^\uFEFF/, '') !== after)
    throw new Error('无法确认写回结果，请检查本地文件。');
}
