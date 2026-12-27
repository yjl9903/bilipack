import { createTestApp } from '../support/vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick, type App } from 'vue';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import toml from 'shiki/langs/toml.mjs';
import githubLight from 'shiki/themes/github-light.mjs';
const { loadHighlighter } = vi.hoisted(() => ({ loadHighlighter: vi.fn() }));

vi.mock('../../src/panel/utils/shiki-cdn', () => ({ loadHighlighter }));

let app: App | undefined;

beforeEach(() => {
  vi.resetModules();
  loadHighlighter.mockReset();
});

async function mount(source: string, language: 'toml' | 'text' = 'toml') {
  const { default: CodePreview } = await import('../../src/panel/components/ui/CodePreview.vue');
  const host = document.createElement('div');
  app = createTestApp(CodePreview, { source, language });
  app.mount(host);
  return host;
}

it('shows safe exact text while loading, then reactively applies highlighting', async () => {
  let resolve!: (value: ReturnType<typeof createHighlighterCoreSync>) => void;
  loadHighlighter.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    })
  );
  const source = '# comment\r\n[info]\r\ntitle = "<img src=x onerror=alert(1)>"\r\n\r\n';
  const host = await mount(source);
  expect(host.querySelector('code')?.textContent).toBe(source);
  expect(host.querySelector('span,img')).toBeNull();
  const highlighter = createHighlighterCoreSync({
    langs: [toml],
    themes: [githubLight],
    engine: createJavaScriptRegexEngine()
  });
  try {
    resolve(highlighter);
    await vi.waitFor(() => expect(host.querySelector('code span')).not.toBeNull());
    expect(host.querySelector('code')?.textContent).toBe(source);
    expect(host.querySelector('img')).toBeNull();
    expect(loadHighlighter).toHaveBeenCalledTimes(1);
  } finally {
    app?.unmount();
    app = undefined;
    highlighter.dispose();
  }
});

it('keeps plain text after CDN failure and updates source without retrying', async () => {
  loadHighlighter.mockRejectedValue(new Error('CDN unavailable'));
  const source = '<script>alert(1)</script>\r\n&\r\n';
  const host = await mount(source);
  await nextTick();
  await nextTick();
  expect(host.querySelector('code')?.textContent).toBe(source);
  expect(host.querySelector('script,span')).toBeNull();
  const { highlightCode } = await import('../../src/panel/utils/highlight');
  const updated = document.createElement('div');
  updated.innerHTML = highlightCode('title = "updated"\r\n');
  expect(updated.querySelector('code')?.textContent).toBe('title = "updated"\r\n');
  expect(loadHighlighter).toHaveBeenCalledTimes(1);
});

it('renders subtitles as plain text without requesting Shiki', async () => {
  const source = '1\r\n00:00:00,000 --> 00:00:01,000\r\n<img src=x>\r\n';
  const host = await mount(source, 'text');
  expect(host.querySelector('code')?.textContent).toBe(source);
  expect(host.querySelector('img')).toBeNull();
  expect(loadHighlighter).not.toHaveBeenCalled();
});

it('falls back to plain text if highlighting throws after loading', async () => {
  loadHighlighter.mockResolvedValue({
    codeToHtml: () => {
      throw new Error('Invalid grammar');
    }
  });
  const source = '[info]\r\ntitle = "&<>"\r\n';
  const host = await mount(source);
  await nextTick();
  await nextTick();
  expect(host.querySelector('code')?.textContent).toBe(source);
  expect(host.querySelector('code span')).toBeNull();
});

it('keeps a single highlighted TOML view with local removals before page additions', async () => {
  const highlighter = createHighlighterCoreSync({
    langs: [toml],
    themes: [githubLight],
    engine: createJavaScriptRegexEngine()
  });
  loadHighlighter.mockResolvedValue(highlighter);
  const { default: ConfigTab } = await import('../../src/panel/components/config/ConfigTab.vue');
  const raw = [
    '# start',
    '',
    '[info]',
    'title = "旧标题"',
    'description = """',
    '第一行',
    '第二行"""',
    '',
    '# end'
  ].join('\r\n');
  const pending = [
    { field: 'info.title', value: '<img src=x>123' },
    { field: 'info.description', value: '新简介' }
  ];
  const host = document.createElement('div');
  app = createTestApp(ConfigTab, { raw, pending });
  try {
    app.mount(host);
    await vi.waitFor(() => expect(host.querySelector('.added span[style]')).not.toBeNull());
    expect(host.querySelectorAll('pre')).toHaveLength(1);
    expect(host.querySelector('img,details')).toBeNull();
    const rows = [...host.querySelectorAll('.line')];
    expect(
      rows
        .filter((row) => !row.classList.contains('added'))
        .map((row) => row.textContent)
        .join('\r\n')
    ).toBe(raw);
    expect(
      rows.filter((row) => !row.classList.contains('removed')).map((row) => row.textContent)
    ).toEqual([
      '# start',
      '',
      '[info]',
      'title = "<img src=x>123"',
      'description = "新简介"',
      '',
      '# end'
    ]);
    expect(host.querySelector('.removed + .added')?.textContent).toContain('123');
  } finally {
    app.unmount();
    app = undefined;
    highlighter.dispose();
  }
});
