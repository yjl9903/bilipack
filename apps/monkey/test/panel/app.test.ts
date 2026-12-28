import type { AttachmentEdit } from '../../src/workflow/attachments';
import { createTestApp } from '../support/vue';
import { expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import App from '../../src/panel/App.vue';
import { createTestController } from '../support/controller';
import { file } from '../support/fixtures';
import { fakeAdapter } from '../support/page-adapter';

async function mountApp(adapter = fakeAdapter()) {
  const controller = createTestController(adapter);
  controller.updatePage({
    target: true,
    editor: true,
    video: 'ready',
    count: 1,
    identity: 'test',
    generation: 1
  });
  const host = document.createElement('div');
  document.body.append(host);
  const app = createTestApp(App, { controller });
  app.mount(host);

  host.querySelector<HTMLButtonElement>('.launcher')!.click();
  await nextTick();
  return { host, controller };
}

it('retries from the same button and explains why file-list imports cannot write back', async () => {
  const picker = vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
  vi.stubGlobal('showDirectoryPicker', picker);
  const { host } = await mountApp();
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement
  ) {
    expect(this.webkitdirectory).toBe(true);
    Object.defineProperty(this, 'files', {
      value: [file('测试/bilipack.toml', '[info]\ntitle="测试"')]
    });
    this.dispatchEvent(new Event('change'));
  });
  const entry = host.querySelector<HTMLButtonElement>('.directory-upload')!;
  expect(host.querySelectorAll('.upload-directory-card button')).toHaveLength(1);
  entry.click();
  await nextTick();
  await vi.waitFor(() => expect(entry.disabled).toBe(false));
  expect(click).not.toHaveBeenCalled();
  entry.click();
  expect(click).toHaveBeenCalledOnce();
  expect(picker).toHaveBeenCalledOnce();
  await vi.waitFor(() =>
    expect(host.querySelector('.summary-message')?.textContent).toContain('比对完成')
  );
  const save = host.querySelector<HTMLButtonElement>('.save-local')!;
  expect(save.disabled).toBe(true);
  save.parentElement!.dispatchEvent(new MouseEvent('mouseenter'));
  await nextTick();
  expect(host.querySelector('[role="tooltip"]')?.textContent).toContain('只读文件，无法写回');
  expect(host.querySelector<HTMLButtonElement>('.write-configuration')!.disabled).toBe(false);
});

it('switches title to the selected directory, separates tabs and removes selection', async () => {
  const { host } = await mountApp();
  expect(host.querySelector('.panel-title')?.textContent?.trim()).toBe('选择 Bilipack 目录');
  expect(host.querySelector('.panel-status')).toBeNull();
  expect(host.querySelector('.clear-selection')).toBeNull();
  expect(host.querySelector('.body .primary')).toBeNull();
  expect(host.querySelector('.upload-directory-card')).not.toBeNull();
  expect(host.querySelector('.selected-directory-card')).toBeNull();
  expect(host.querySelector('[role=tablist]')).toBeNull();
  const picker = vi.spyOn(HTMLInputElement.prototype, 'click');
  host.querySelector<HTMLElement>('.panel-title')!.click();
  expect(picker).not.toHaveBeenCalled();
  const raw = '# 注释保留\n[info]\ntitle="x"';
  picker.mockImplementation(function (this: HTMLInputElement) {
    Object.defineProperty(this, 'files', { value: [file('我的视频包/bilipack.toml', raw)] });
    this.dispatchEvent(new Event('change'));
  });
  host.querySelector<HTMLButtonElement>('.directory-upload')!.click();
  await vi.waitFor(() =>
    expect(host.querySelector('.summary-message')?.textContent).toContain('比对完成')
  );
  await nextTick();
  expect(host.querySelector('.panel-title')?.textContent?.trim()).toBe('我的视频包');
  expect(host.querySelector('.panel-status')?.textContent?.trim()).toBe('待写入');
  expect(host.querySelector('.upload-directory-card')).toBeNull();
  expect(host.querySelector('.selected-directory-card')).not.toBeNull();
  expect(host.querySelector('.write-configuration')).not.toBeNull();
  expect(host.querySelector('header .clear-selection')).toBeNull();
  const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
    '总结',
    '校验',
    '配置',
    '视频',
    '封面'
  ]);
  expect(tabs[0].getAttribute('aria-selected')).toBe('true');
  tabs[1].click();
  await nextTick();
  expect(host.querySelector<HTMLElement>('#bilipack-panel-summary')!.style.display).toBe('none');
  expect(host.querySelector<HTMLElement>('#bilipack-panel-validation')!.style.display).not.toBe(
    'none'
  );
  expect(host.querySelector('#bilipack-panel-validation')?.textContent).toContain('标题');
  tabs[2].click();
  await nextTick();
  expect(host.querySelector('#bilipack-panel-config code')?.textContent).toBe(raw);
  tabs[3].click();
  await nextTick();
  expect(host.querySelector<HTMLElement>('#bilipack-panel-video')!.style.display).not.toBe('none');
  expect(host.querySelector('#bilipack-panel-video')?.textContent).toContain('暂无视频');
  expect(host.querySelector('#bilipack-tab-subtitle')).toBeNull();
  const clear = host.querySelector<HTMLButtonElement>('.clear-selection')!;
  tabs[0].click();
  await nextTick();
  expect(clear.textContent?.trim()).toBe('取消选择');
  expect(clear.getAttribute('aria-label')).toBe('去除目录选择');
  expect(clear.title).toBe('去除目录选择');
  expect(clear.querySelector('svg')).not.toBeNull();
  expect(host.querySelector('#bilipack-panel-summary .clear-selection')).toBe(clear);
  clear.click();
  await nextTick();
  expect(host.querySelector('.panel-title')?.textContent?.trim()).toBe('选择 Bilipack 目录');
  expect(host.querySelector('.panel-status')).toBeNull();
  expect(host.querySelector('.clear-selection')).toBeNull();
  expect(host.querySelector('.body .primary')).toBeNull();
  expect(host.querySelector('.upload-directory-card')).not.toBeNull();
  expect(host.querySelector('.selected-directory-card')).toBeNull();
  expect(host.querySelector('[role=tablist]')).toBeNull();
  expect(host.querySelector('code')).toBeNull();
});

it('supports arrow-key navigation between tabs with a single tab stop', async () => {
  const { host } = await mountApp();
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement
  ) {
    Object.defineProperty(this, 'files', {
      value: [file('视频包/bilipack.toml', '[info]\ntitle="x"')]
    });
    this.dispatchEvent(new Event('change'));
  });
  host.querySelector<HTMLButtonElement>('.directory-upload')!.click();
  await vi.waitFor(() => expect(host.querySelector('[role=tab]')).not.toBeNull());
  const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  await nextTick();
  expect(tabs[4].getAttribute('aria-selected')).toBe('true');
  expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, -1, -1, -1, 0]);
  expect(document.activeElement).toBe(tabs[4]);
  tabs[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  await nextTick();
  expect(tabs[0].getAttribute('aria-selected')).toBe('true');
});

it('shows live execution in the title, summary and validation until the run ends', async () => {
  const adapter = fakeAdapter();
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const apply = adapter.applyField;
  adapter.applyField = vi.fn<typeof adapter.applyField>(async (...args) => {
    await gate;
    await apply(...args);
  });
  const { host, controller } = await mountApp(adapter);
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement
  ) {
    Object.defineProperty(this, 'files', { value: [file('p/bilipack.toml', '[info]\ntitle="x"')] });
    this.dispatchEvent(new Event('change'));
  });
  await controller.importDirectory();
  await nextTick();
  expect(adapter.applyField).not.toHaveBeenCalled();
  host.querySelector<HTMLButtonElement>('.write-configuration')!.click();
  await vi.waitFor(() => expect(adapter.applyField).toHaveBeenCalledOnce());
  await nextTick();
  expect(host.querySelector('.panel-status')?.textContent?.trim()).toBe('执行中');
  expect(host.querySelector('.panel-status .loading-spinner')).not.toBeNull();
  expect(host.querySelector<HTMLButtonElement>('.save-local')?.disabled).toBe(true);
  expect(host.querySelector('#bilipack-panel-summary .different')).toBeNull();
  expect(host.querySelector('.panel-heading > .loading-spinner')).toBeNull();
  expect(host.querySelector('.progress-message')?.textContent).toContain('正在执行：填写标题');
  host.querySelector<HTMLButtonElement>('#bilipack-tab-validation')!.click();
  await nextTick();
  expect(host.querySelector('#bilipack-panel-validation .running')?.textContent).toContain('标题');
  expect(host.querySelector('#bilipack-panel-validation .pending')?.textContent).toContain(
    '视频上传状态'
  );
  finish();
  await vi.waitFor(() =>
    expect(host.querySelector('.summary-message')?.textContent).toContain(
      '提交或保存前，请核对表单。'
    )
  );
  await nextTick();
  expect(host.querySelector('.panel-heading .loading-spinner')).toBeNull();
  expect(host.querySelector('.panel-status')?.textContent?.trim()).toBe('填写完成');
  expect(host.querySelector('.progress-message')).toBeNull();
  expect(host.querySelector('#bilipack-panel-validation .running')).toBeNull();
  expect(
    host.querySelector('#bilipack-panel-validation .verified [aria-label="已完成"]')
  ).not.toBeNull();
});

it('keeps writing enabled for unsupported targets and lists them as skipped', async () => {
  const adapter = fakeAdapter({
    capability: () => ({ available: false, reason: '当前封面模式不支持写入' })
  });
  const { host, controller } = await mountApp(adapter);
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement
  ) {
    Object.defineProperty(this, 'files', { value: [file('p/bilipack.toml', '[info]\ntitle="x"')] });
    this.dispatchEvent(new Event('change'));
  });
  await controller.importDirectory();
  await nextTick();
  const write = host.querySelector<HTMLButtonElement>('.write-configuration')!;
  expect(write).not.toBeNull();
  expect(write.disabled).toBe(false);
  expect(host.querySelector('#bilipack-panel-summary .skipped')?.textContent).toContain(
    '当前封面模式不支持写入'
  );
  expect(host.textContent).not.toContain('检查校验结果与原生表单后，请自行投稿或保存修改。');
  await controller.writeConfiguration();
  expect(adapter.applyField).not.toHaveBeenCalled();
});

it('uses the same write button after an unsuccessful write', async () => {
  const adapter = fakeAdapter();
  const apply = adapter.applyField;
  adapter.applyField = vi
    .fn<typeof adapter.applyField>()
    .mockRejectedValueOnce(new Error('暂时失败'))
    .mockImplementation(apply);
  const { host, controller } = await mountApp(adapter);
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement
  ) {
    Object.defineProperty(this, 'files', { value: [file('p/bilipack.toml', '[info]\ntitle="x"')] });
    this.dispatchEvent(new Event('change'));
  });
  await controller.importDirectory();
  await controller.writeConfiguration();
  await nextTick();
  const write = host.querySelector<HTMLButtonElement>('.write-configuration')!;
  expect(write.textContent?.trim()).toBe('写入页面');
  expect(write.disabled).toBe(false);
  expect(host.querySelectorAll('.write-configuration')).toHaveLength(1);
  write.click();
  await vi.waitFor(() =>
    expect(host.querySelector('.summary-message')?.textContent).toContain(
      '提交或保存前，请核对表单。'
    )
  );
  expect(adapter.applyField).toHaveBeenCalledTimes(2);
});

it('keeps the local write action disabled without a file handle while edits remain visible', async () => {
  let title = 'old';
  let changed!: () => void;
  const { host, controller } = await mountApp(
    fakeAdapter({
      observeFields: (fn) => {
        changed = fn;
        return () => {};
      },
      readField: (field) => (field === 'info.title' ? title : undefined)
    })
  );
  const raw = '[info]\ntitle="old"';
  await controller.importDirectory(async () => [file('测试/bilipack.toml', raw)]);
  await nextTick();
  const button = host.querySelector<HTMLButtonElement>('.save-local')!;
  expect(button.disabled).toBe(true);
  title = '页面新标题';
  changed();
  await nextTick();
  expect(button.disabled).toBe(true);
  expect(button.textContent).toContain('写回本地');
  expect(host.textContent).not.toContain('下载副本');
  button.closest<HTMLElement>('.write-action')!.focus();
  await nextTick();
  expect(host.querySelector('[role="tooltip"]')?.textContent).toContain('无法写回 bilipack.toml');
  const save = vi.spyOn(controller, 'saveLocal');
  button.click();
  await nextTick();
  expect(save).not.toHaveBeenCalled();
  expect(host.querySelector('.local-preview')).toBeNull();
  expect(host.querySelector('#bilipack-panel-summary .different input')).toBeNull();
  title = 'old';
  changed();
  await nextTick();
  expect(button.disabled).toBe(true);
  expect(host.querySelector('#bilipack-panel-config code')?.textContent).toBe(raw);
});

it('keeps all edits and undo in sync across the three panels without selection', async () => {
  let changed!: () => void;
  const values: Record<string, string> = { 'info.title': '原文', 'info.description': '' };
  const adapter = fakeAdapter({
    observeFields: (listener) => {
      changed = listener;
      return () => {};
    },
    readField: (field) => values[field]
  });
  const { host, controller } = await mountApp(adapter);
  const raw = '[info]\ntitle="原文" # 保留';
  await controller.importDirectory(async () => [file('示例/bilipack.toml', raw)]);
  const click = async (selector: string) => {
    host.querySelector<HTMLElement>(selector)!.click();
    await nextTick();
  };
  const edit = async (field: string, value: string) => {
    values[field] = value;
    changed();
    await nextTick();
  };
  expect(host.querySelector('#bilipack-panel-summary .different')).toBeNull();
  await edit('info.title', '第一次改');
  expect(host.querySelector('.summary-message')?.textContent).toBe('页面有 1 项修改');
  expect(host.querySelector('#bilipack-panel-summary .different .result-name')?.textContent).toBe(
    '标题'
  );
  expect(host.querySelector('.live-summary')).toBeNull();
  expect(host.querySelector('#bilipack-panel-summary .different ins')?.textContent).toBe(
    '第一次改'
  );
  expect(host.querySelectorAll('#bilipack-panel-summary .different')).toHaveLength(1);
  await click('#bilipack-tab-validation');
  await edit('info.title', '第二次改');
  const validation = host.querySelector('#bilipack-panel-validation')!;
  expect(validation.querySelector('.current dd')?.textContent).toBe('第二次改');
  expect(validation.querySelector('.target dd')?.textContent).toBe('原文');
  await click('#bilipack-tab-config');
  await edit('info.title', '第三次改');
  const config = host.querySelector('#bilipack-panel-config')!;
  expect(config.querySelectorAll('code')).toHaveLength(1);
  expect(config.querySelector('details,summary,h2')).toBeNull();
  expect([...config.querySelectorAll('.line')].map((l) => l.textContent)).toEqual([
    '[info]',
    'title="原文" # 保留',
    'title="第三次改" # 保留'
  ]);
  expect(config.querySelector('.removed')?.textContent).toBe('title="原文" # 保留');
  expect(config.querySelector('.added')?.textContent).toBe('title="第三次改" # 保留');
  await edit('info.title', '原文');
  expect(config.querySelector('.config-diff')).toBeNull();
  expect(validation.querySelector('.different')).toBeNull();
  expect(host.querySelector('#bilipack-panel-summary .different')).toBeNull();
  await edit('info.title', '改动标题');
  await click('#bilipack-tab-summary');
  await edit('info.description', '新增简介');
  await edit('info.title', '最新标题');
  expect(host.querySelectorAll('#bilipack-panel-summary .different')).toHaveLength(2);
  expect(host.querySelector('.summary-message')?.textContent).toBe('页面有 2 项修改');
  expect(host.querySelector('#bilipack-panel-summary .different input')).toBeNull();
  expect(host.querySelector('#bilipack-panel-summary .different')?.textContent).toContain(
    '最新标题'
  );
  expect(validation.querySelectorAll('.different')).toHaveLength(2);
  expect(validation.textContent).toContain('新增简介');
  await click('#bilipack-tab-config');
  expect([...config.querySelectorAll('.added')].map((row) => row.textContent)).toEqual([
    'title="最新标题" # 保留',
    'description = "新增简介"'
  ]);
  expect(config.querySelector('.removed')?.textContent).toBe('title="原文" # 保留');
  expect(adapter.applyField).not.toHaveBeenCalled();
});

it('changes 写入页面 to 还原页面 and lists only the fields it will restore', async () => {
  let changed!: () => void;
  const adapter = fakeAdapter({
    observeFields(listener) {
      changed = listener;
      return () => {};
    }
  });
  const read = adapter.readField;
  adapter.readField = (field) => read(field) ?? (field === 'info.description' ? '' : undefined);
  const { host, controller } = await mountApp(adapter);
  const raw = '[info]\ntitle="蓝色九秒 · 测试"\ntags=["保留"]\n[interaction]\ncomments=false';
  await controller.importDirectory(async () => [file('p/bilipack.toml', raw)]);
  const write = () => host.querySelector<HTMLButtonElement>('.write-configuration')!;
  expect(write().textContent?.trim()).toBe('写入页面');
  await controller.writeConfiguration();
  await nextTick();
  expect(write().disabled).toBe(true);
  const apply = adapter.applyField;
  const edit = async (field: 'info.title' | 'info.description', value: string) => {
    await apply({ field, value }, new AbortController().signal, adapter.context());
    changed();
    await nextTick();
  };
  await edit('info.description', '只在页面保留');
  expect(write().textContent?.trim()).toBe('还原页面');
  expect(write().disabled).toBe(true);
  const action = write().closest<HTMLElement>('.write-action')!;
  action.dispatchEvent(new MouseEvent('mouseenter'));
  await nextTick();
  const tip = () => action.querySelector('[role="tooltip"]')?.textContent;
  expect(tip()).toBe('当前修改不支持从本地还原');
  await edit('info.title', '蓝色九秒 · 测试 123');
  expect(write().disabled).toBe(false);
  expect(write().textContent?.trim()).toBe('还原页面');
  expect(tip()).toBe('按本地配置还原：标题');
  await edit('info.title', '蓝色九秒 · 测试');
  expect(write().disabled).toBe(true);
  await edit('info.title', '蓝色九秒 · 测试 123');
  const writes = vi.spyOn(adapter, 'applyField');
  writes.mockClear();
  write().click();
  await vi.waitFor(() => expect(adapter.readField('info.title')).toBe('蓝色九秒 · 测试'));
  await nextTick();
  expect(writes).toHaveBeenCalledOnce();
  expect(adapter.readField('info.description')).toBe('只在页面保留');
  expect(host.querySelector('#bilipack-panel-summary .different')?.textContent).toContain(
    '只在页面保留'
  );
  expect(write().disabled).toBe(true);
  expect(host.querySelector('#bilipack-panel-config code')?.textContent).toBe(raw);
  expect(adapter.waitVideo).toHaveBeenCalledOnce();
});

it('counts live differences on the collapsed launcher and hides the badge at zero', async () => {
  let changed!: () => void;
  const values: Record<string, unknown> = {
    'info.title': '原文',
    'info.tags': ['测试'],
    'info.category': '页面默认分区'
  };
  const { host, controller } = await mountApp(
    fakeAdapter({
      readField: (field) => values[field],
      observeFields(listener) {
        changed = listener;
        return () => {};
      }
    })
  );
  await controller.importDirectory(async () => [
    file('包/bilipack.toml', '[info]\ntitle="原文"\ntags=["测试"]\ndescription="不可读"')
  ]);
  await nextTick();
  host.querySelector<HTMLButtonElement>('.collapse-button')!.click();
  await nextTick();
  const badge = () => host.querySelector('.launcher-badge');
  expect(badge()).toBeNull();
  values['info.title'] = '修改';
  changed();
  await nextTick();
  expect(badge()?.textContent).toBe('1');
  values['info.tags'] = ['A', 'B', 'C'];
  changed();
  await nextTick();
  expect(badge()?.textContent).toBe('2');
  values['info.title'] = '原文';
  values['info.tags'] = ['测试'];
  changed();
  await nextTick();
  expect(badge()).toBeNull();
  values['info.title'] = '修改';
  changed();
  await nextTick();
  expect(badge()?.textContent).toBe('1');
  controller.clearSelection();
  await nextTick();
  expect(badge()).toBeNull();
});

it('shows initially unconfigured switches in summary, validation, config and badge together', async () => {
  let changed!: () => void;
  const fields: Record<string, unknown> = { 'info.title': '原文' };
  const { host, controller } = await mountApp(
    fakeAdapter({
      readField: (key) => fields[key],
      observeFields(listener) {
        changed = listener;
        return () => {};
      }
    })
  );
  await controller.importDirectory(async () => [file('包/bilipack.toml', '[info]\ntitle="原文"')]);
  await controller.writeConfiguration();
  const edit = async (changes: Record<string, unknown>) => {
    Object.assign(fields, changes);
    changed();
    await nextTick();
  };
  const click = async (selector: string) => {
    host.querySelector<HTMLButtonElement>(selector)!.click();
    await nextTick();
  };
  const initial = {
    'display.watermark': false,
    'display.visibility': '公开可见',
    'interaction.danmaku': true,
    'rights.allow_recreation': false,
    'media.hires_audio': false
  };
  await edit(initial);
  expect(host.querySelector('#bilipack-panel-summary .different')).toBeNull();
  await edit({
    'display.watermark': true,
    'display.visibility': '仅自己可见',
    'interaction.danmaku': false,
    'rights.allow_recreation': true
  });
  expect(
    [...host.querySelectorAll('#bilipack-panel-summary .different .result-name')].map(
      (n) => n.textContent
    )
  ).toEqual(['水印', '可见范围', '允许二创', '关闭弹幕']);
  expect(host.querySelectorAll('#bilipack-panel-validation .different')).toHaveLength(4);
  await click('#bilipack-tab-config');
  const lines = [...host.querySelectorAll('.config-diff .added')].map((n) => n.textContent);
  expect(lines).toEqual(
    expect.arrayContaining([
      'watermark = true',
      'visibility = "仅自己可见"',
      'danmaku = false',
      'allow_recreation = true'
    ])
  );
  expect(lines.join('')).not.toContain('hires_audio');
  await click('.collapse-button');
  expect(host.querySelector('.launcher-badge')?.textContent).toBe('4');
  await edit(initial);
  expect(host.querySelector('.launcher-badge')).toBeNull();
  await click('.launcher');
  expect(host.querySelector('.config-diff')).toBeNull();
  expect(host.querySelector('#bilipack-panel-summary .different')).toBeNull();
  expect(host.querySelector('#bilipack-panel-validation .different')).toBeNull();
});

it('shows initial and live differences once above the actions without saving initial values', async () => {
  let changed!: () => void;
  const values: Record<string, unknown> = { 'info.title': '测试旧', 'info.tags': ['保留', '页面'] };
  const { host, controller } = await mountApp(
    fakeAdapter({
      observeFields(listener) {
        changed = listener;
        return () => {};
      },
      readField: (field) => values[field]
    })
  );
  const raw = '[info]\ntitle="测试稿"\ntags=["保留","配置"]';
  await controller.importDirectory(async () => [file('测试/bilipack.toml', raw)]);
  await nextTick();
  const panel = host.querySelector('#bilipack-panel-summary')!;
  const rows = () => panel.querySelectorAll('.result-row');
  const edit = async (title: string) => {
    values['info.title'] = title;
    changed();
    await nextTick();
  };
  const list = panel.querySelector('.summary-message + .result-list')!;
  expect(list.nextElementSibling?.className).toBe('summary-actions');
  expect(rows()).toHaveLength(2);
  expect([...list.querySelectorAll('dt')].map((el) => el.textContent)).toEqual([
    '本地配置',
    '当前页面',
    '本地配置',
    '当前页面'
  ]);
  expect(list.querySelector('.target del')?.textContent).toBe('稿');
  expect(list.querySelector('.current ins')?.textContent).toBe('旧');
  expect(list.querySelector('.comparison-tag.removed')?.textContent).toBe('配置');
  expect(list.querySelector('.comparison-tag.added')?.textContent).toBe('页面');
  expect(host.querySelector('#bilipack-panel-validation h2')?.textContent).toBe('实时校验');
  expect(host.querySelector('#bilipack-panel-validation .hint')).toBeNull();
  const config = host.querySelector('#bilipack-panel-config')!;
  host.querySelector<HTMLButtonElement>('#bilipack-tab-config')!.click();
  await nextTick();
  expect(config.querySelector('.config-diff')).toBeNull();
  await edit('测试新');
  expect(panel.querySelector('.write-configuration')?.textContent?.trim()).toBe('写入页面');
  expect(rows()).toHaveLength(2);
  expect(list.querySelector('.current ins')?.textContent).toBe('新');
  expect(panel.querySelector('.summary-message')?.textContent).toBe('页面有 1 项修改');
  expect(config.querySelectorAll('.added')).toHaveLength(1);
  expect(config.querySelector('.added')?.textContent).toBe('title="测试新"');
  await edit('测试旧');
  expect(config.querySelector('.config-diff')).toBeNull();
  expect(rows()).toHaveLength(2);
  await edit('测试稿');
  expect(rows()).toHaveLength(1);
  values['info.tags'] = ['保留', '配置'];
  changed();
  await nextTick();
  expect(panel.querySelector('.result-list')).toBeNull();
});

it('shows whole declaration options with the live reprint source and no stale value on undo', async () => {
  let changed!: () => void;
  const values: Record<string, unknown> = { 'info.declaration': '内容无需标注' };
  const { host, controller } = await mountApp(
    fakeAdapter({
      observeFields(listener) {
        changed = listener;
        return () => {};
      },
      readField: (field) => values[field],
      capability: (field) => ({
        available: field !== 'info.source' || values['info.declaration'] === '内容为转载'
      })
    })
  );
  await controller.importDirectory(async () => [
    file('测试/bilipack.toml', '[info]\ndeclaration="内容无需标注"')
  ]);
  const edit = async (option: string, source?: string) => {
    values['info.declaration'] = option;
    values['info.source'] = source;
    changed();
    await nextTick();
  };
  const summary = host.querySelector('#bilipack-panel-summary')!;
  const validation = host.querySelector('#bilipack-panel-validation')!;
  const config = host.querySelector('#bilipack-panel-config')!;
  await edit('含AI生成内容');
  for (const panel of [summary, validation]) {
    expect(panel.querySelector('.target dd')?.textContent).toBe('内容无需标注');
    expect(panel.querySelector('.current dd')?.textContent).toBe('含AI生成内容');
    expect(panel.querySelector('del,ins')).toBeNull();
  }
  host.querySelector<HTMLButtonElement>('#bilipack-tab-config')!.click();
  await edit('内容为转载', '');
  expect(summary.querySelector('.comparison-source')?.textContent).toBe('请填写转载来源');
  expect(config.querySelector('[role=alert]')?.textContent).toBe('请填写转载来源');
  expect(config.querySelector('.config-diff')).toBeNull();
  await edit('内容为转载', '12123');
  for (const panel of [summary, validation]) {
    expect(panel.querySelectorAll('.different')).toHaveLength(1);
    expect(panel.querySelector('.target .comparison-source')).toBeNull();
    expect(panel.querySelector('.current .comparison-source')?.textContent).toBe('12123');
  }
  expect(config.querySelector('[role=alert]')).toBeNull();
  expect([...config.querySelectorAll('.added')].map((row) => row.textContent)).toEqual([
    'declaration="内容为转载"',
    'source = "12123"'
  ]);
  await edit('内容为转载', '121234');
  expect(summary.querySelector('.comparison-source')?.textContent).toBe('121234');
  await edit('内容无需标注', '121234');
  expect(summary.querySelector('.result-list')).toBeNull();
  expect(validation.querySelector('.comparison-source')).toBeNull();
  expect(config.querySelector('.config-diff')).toBeNull();
});

it('replaces obsolete subtitle verification with one live result in both tabs and the badge', async () => {
  let update!: (edit: AttachmentEdit) => void;
  const adapter = fakeAdapter({
    observeAttachments(options, notify) {
      expect(options.subtitles).toBe(true);
      update = notify;
      return () => {};
    }
  });
  const { host, controller } = await mountApp(adapter);
  await controller.importDirectory(async () => [
    file('包/bilipack.toml', '[[subtitles]]\nlanguage="中文"\nfile="zh.srt"'),
    file('包/zh.srt', '1\n00:00:00,000 --> 00:00:01,000\n测试\n')
  ]);
  await controller.writeConfiguration();
  await nextTick();
  expect(adapter.applySubtitle).toHaveBeenCalledOnce();
  const subtitle = { kind: 'subtitle', language: '中文' } as const;
  update({ ...subtitle, action: 'removed' });
  await nextTick();
  const tabs = ['summary', 'validation'].map((name) =>
    host.querySelector('#bilipack-panel-' + name)!
  );
  for (const tab of tabs) {
    expect(tab.textContent?.match(/字幕 中文/g)).toHaveLength(1);
    expect(tab.textContent).toContain('页面已删除字幕');
  }
  expect(host.querySelector<HTMLButtonElement>('.save-local')!.disabled).toBe(true);
  expect(host.querySelector<HTMLButtonElement>('.write-configuration')!.disabled).toBe(true);
  update({ ...subtitle, action: 'added' });
  await nextTick();
  for (const tab of tabs) {
    expect(tab.textContent).not.toContain('已删除');
    expect(tab.textContent).toContain('页面已重新上传字幕');
  }
  host.querySelector<HTMLButtonElement>('.collapse-button')!.click();
  await nextTick();
  expect(host.querySelector('.launcher-badge')?.textContent).toBe('1');
  update({ kind: 'cover', action: 'changed' });
  await nextTick();
  expect(host.querySelector('.launcher-badge')?.textContent).toBe('2');
  controller.clearSelection();
  update({ ...subtitle, action: 'removed' });
  await nextTick();
  expect(host.querySelector('.launcher-badge')).toBeNull();
});

it('shows a single scheduled publication in both tabs and badge while keeping both keys', async () => {
  let notify!: () => void;
  const fields: Record<string, unknown> = { 'info.title': '原稿', 'publish.scheduled': false };
  const { host, controller } = await mountApp(
    fakeAdapter({
      readField: (id) => fields[id],
      observeFields(listener) {
        notify = listener;
        return () => {};
      }
    })
  );
  await controller.importDirectory(async () => [file('包/bilipack.toml', '[info]\ntitle="原稿"')]);
  fields['publish.scheduled'] = true;
  fields['publish.at'] = '2026-12-28T03:43:00+08:00';
  notify();
  await nextTick();
  for (const name of ['summary', 'validation']) {
    const tab = host.querySelector('#bilipack-panel-' + name)!;
    const items = [...tab.querySelectorAll('.result-row.different')];
    expect(items).toHaveLength(1);
    expect(items[0].querySelector('.result-name')?.textContent).toBe('定时发布');
    expect(items[0].querySelector('.target .boolean-value')?.getAttribute('aria-label')).toBe(
      '未配置'
    );
    expect(items[0].querySelector('.current .boolean-value.checked')).not.toBeNull();
    expect(items[0].querySelector('.current time')?.textContent).toContain('03:43');
  }
  expect(host.querySelector('.summary-message')?.textContent).toContain('1 项修改');
  host.querySelector<HTMLButtonElement>('#bilipack-tab-config')!.click();
  await nextTick();
  const config = host.querySelector('#bilipack-panel-config')!;
  expect(config.textContent).toContain('scheduled');
  expect(config.textContent).toContain('at =');
  host.querySelector<HTMLButtonElement>('.collapse-button')!.click();
  await nextTick();
  expect(host.querySelector('.launcher-badge')?.textContent).toBe('1');
});
