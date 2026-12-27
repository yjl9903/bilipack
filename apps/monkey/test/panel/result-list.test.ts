import { createTestApp } from '../support/vue';
import { nextTick, reactive } from 'vue';
import { expect, it, vi } from 'vitest';
import ResultRow from '../../src/panel/components/ui/ResultRow.vue';
import SelectedDirectoryCard from '../../src/panel/SelectedDirectoryCard.vue';
import type { ViewState } from '../../src/application/types';
it('keeps the write action visible and explains disabled states on hover and focus', async () => {
  const state = reactive<ViewState>({
    directoryName: 'example',
    visible: true,
    busy: false,
    canWrite: false,
    panelStatus: 'completed',
    raw: null,
    attachments: [],
    results: [],
    summary: '准备完成'
  });
  let writes = 0;
  const host = document.createElement('div');
  document.body.append(host);
  const app = createTestApp(SelectedDirectoryCard, { state, onWrite: () => writes++ });
  try {
    app.mount(host);
    const button = host.querySelector<HTMLButtonElement>('.write-configuration')!;
    const action = host.querySelector<HTMLElement>('.write-action')!;
    expect(button.textContent).toContain('写入页面');
    expect(button.disabled).toBe(true);
    button.click();
    expect(writes).toBe(0);
    action.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')?.textContent).toContain('写入已完成');
    action.dispatchEvent(new MouseEvent('mouseleave'));
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')).toBeNull();
    action.focus();
    await nextTick();
    expect(action.getAttribute('aria-describedby')).toBe(
      host.querySelector('[role="tooltip"]')?.id
    );
    state.busy = true;
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')?.textContent).toBe('请等待当前操作完成');
    state.busy = false;
    state.panelStatus = 'interrupted';
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')?.textContent).toContain('页面或稿件已变化');
    action.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')).toBeNull();
    state.panelStatus = 'attention';
    state.results = [
      { id: 'info.tags', role: 'target' as const, status: 'failed', message: '标签写入失败' }
    ];
    action.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')?.textContent).toBe('标签写入失败');
    state.canWrite = true;
    await nextTick();
    expect(host.querySelector('.write-configuration')).toBe(button);
    expect(button.disabled).toBe(false);
    expect(host.querySelector('[role="tooltip"]')).toBeNull();
    button.click();
    expect(writes).toBe(1);
  } finally {
    app.unmount();
    host.remove();
  }
});

it('shows complete truncated or multiline values on hover and focus, and dismisses stale tooltips', async () => {
  const result = reactive({
    id: 'info.description',
    role: 'target' as const,
    status: 'verified' as const,
    message: '一致',
    expected: '第一段\n\n第二段'
  });
  const host = document.createElement('div');
  document.body.append(host);
  const app = createTestApp(ResultRow, { result });
  try {
    app.mount(host);
    const value = host.querySelector<HTMLElement>('.result-summary-value')!;
    value.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    const popup = host.querySelector('[role="tooltip"]')!;
    expect(popup.textContent).toBe(result.expected);
    expect(value.getAttribute('aria-describedby')).toBe(popup.id);
    value.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')).toBeNull();
    result.expected = '完整短文本';
    await nextTick();
    value.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')).toBeNull();
    Object.defineProperties(value, { scrollWidth: { value: 500 }, clientWidth: { value: 100 } });
    value.focus();
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')?.textContent).toBe('完整短文本');
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')).toBeNull();
    value.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    result.expected = '更新后的值';
    await nextTick();
    expect(host.querySelector('[role="tooltip"]')).toBeNull();
  } finally {
    app.unmount();
    host.remove();
  }
});

it('renders successes once on one row and lists only problems in the summary', async () => {
  const state = reactive<ViewState>({
    directoryName: 'example',
    visible: true,
    busy: false,
    raw: null,
    attachments: [],
    summary: '部分完成',
    results: [
      {
        id: 'info.category',
        role: 'target' as const,
        status: 'verified',
        message: '页面读回一致',
        expected: '动画',
        actual: '动画'
      },
      {
        id: 'info.declaration',
        role: 'target' as const,
        status: 'verified',
        message: '页面读回一致',
        expected: '内容无需标注',
        actual: '内容无需标注'
      },
      {
        id: 'info.title',
        role: 'target' as const,
        status: 'failed',
        message: '标题控件不可编辑',
        expected: '标题'
      },
      {
        id: 'info.tags',
        role: 'target' as const,
        status: 'different',
        message: '标签不同',
        expected: ['新标签'],
        actual: ['旧标签']
      },
      { id: 'cover.16:9', role: 'target' as const, status: 'unverified', message: '封面待核验' },
      { id: 'subtitles.中文', role: 'target' as const, status: 'blocked', message: '上传未完成' },
      { id: 'video.upload', role: 'target' as const, status: 'skipped', message: '页面已有视频' },
      { id: 'video.ready', role: 'target' as const, status: 'pending', message: '等待执行' },
      { id: 'editor.ready', role: 'target' as const, status: 'running', message: '执行中' }
    ]
  });
  const host = document.createElement('div');
  const app = createTestApp(SelectedDirectoryCard, { state });
  try {
    app.mount(host);
    const validation = host.querySelector('#bilipack-panel-validation')!;
    const successful = [...validation.querySelectorAll('.verified')];
    expect(successful).toHaveLength(2);
    expect(successful[0].querySelectorAll('.result-heading')).toHaveLength(1);
    expect(successful[0].textContent?.match(/动画/g)).toHaveLength(1);
    expect(successful[0].querySelector('.result-details')).toBeNull();
    expect(successful[0].querySelector('[aria-label="已完成"]')).not.toBeNull();
    expect(successful[1].textContent).toContain('创作声明');
    expect(validation.textContent).not.toContain('info.');
    expect([...validation.querySelectorAll('.result-name')].map((el) => el.textContent)).toEqual([
      '分区',
      '创作声明',
      '标题',
      '标签',
      '个人空间封面（16:9）',
      '字幕 中文',
      '选择视频',
      '视频上传状态'
    ]);
    expect(validation.textContent).not.toContain('页面读回一致');
    expect(validation.querySelector('.different')?.textContent).toContain('旧标签');
    const problems = host.querySelector('#bilipack-panel-summary .result-list')!;
    expect(problems.querySelectorAll('.result-row')).toHaveLength(4);
    expect(problems.textContent).toContain('标题控件不可编辑');
    expect(problems.querySelector('.comparison-tag.removed')?.textContent).toBe('新标签');
    expect(problems.querySelector('.comparison-tag.added')?.textContent).toBe('旧标签');
    expect(problems.querySelector('.verified,.skipped,.pending,.running')).toBeNull();
    state.results = [
      {
        id: 'info.category',
        role: 'target' as const,
        status: 'verified',
        message: '一致',
        expected: '动画'
      }
    ];
    state.comparison = true;
    await nextTick();
    expect(host.querySelector('#bilipack-panel-summary .result-list')).toBeNull();
    expect(validation.querySelector('[aria-label="一致"]')).not.toBeNull();
  } finally {
    app.unmount();
  }
});

it('separates current values from targets with readable tags and preserved paragraphs', async () => {
  const result = reactive({
    id: 'info.tags',
    role: 'target' as const,
    status: 'different' as const,
    message: '有差异',
    actual: ['当前标签'] as string | string[],
    expected: ['目标标签'] as string | string[]
  });
  const host = document.createElement('div');
  const app = createTestApp(ResultRow, { result, comparison: true });
  try {
    app.mount(host);
    expect([...host.querySelectorAll('dt')].map((el) => el.textContent)).toEqual([
      '本地配置',
      '当前页面'
    ]);
    expect(host.querySelector('.comparison-block.current .tag-label')?.textContent).toBe(
      '当前标签'
    );
    expect(host.querySelector('.comparison-block.target .tag-label')?.textContent).toBe('目标标签');
    result.id = 'info.description';
    result.actual = '';
    result.expected = '第一段\n\n第二段';
    await nextTick();
    expect(host.querySelector('.current .comparison-text')?.textContent).toBe('（空）');
    expect(host.querySelector('.target .comparison-text')?.textContent).toBe('第一段\n\n第二段');
  } finally {
    app.unmount();
  }
});

it.each([
  { id: 'cover.16:9', expected: '个人空间.jpg' },
  { id: 'cover.4:3', expected: '首页推荐.jpg', actual: '4:3' },
  { id: 'subtitles.中文', expected: 'local.srt', actual: 'remote.srt' },
  { id: 'video.ready', expected: 'ready', actual: 'uploading' },
  { id: 'info.title', expected: '目标标题' },
  { id: 'info.title', expected: '相同标题', actual: '相同标题' }
])('omits meaningless comparison blocks for $id', (values) => {
  const host = document.createElement('div');
  const app = createTestApp(ResultRow, {
    result: { ...values, role: 'target', status: 'unverified', message: '保留问题原因' }
  });
  try {
    app.mount(host);
    expect(host.querySelector('.result-comparison')).toBeNull();
    expect(host.querySelector('.result-details')?.textContent).toContain('保留问题原因');
  } finally {
    app.unmount();
  }
});

it('highlights tag additions and removals without treating reordering as a difference', async () => {
  const result = reactive({
    id: 'info.tags',
    role: 'target' as const,
    status: 'different' as const,
    message: '有差异',
    expected: ['保留甲', '删除项', '保留乙'],
    actual: ['保留乙', '新增项', '保留甲']
  });
  const host = document.createElement('div');
  const app = createTestApp(ResultRow, { result, comparison: true });
  try {
    app.mount(host);
    expect(host.querySelectorAll('.comparison-tag.removed')).toHaveLength(1);
    expect(host.querySelector('.target .removed .tag-label')?.textContent).toBe('删除项');
    expect(host.querySelectorAll('.comparison-tag.added')).toHaveLength(1);
    expect(host.querySelector('.current .added .tag-label')?.textContent).toBe('新增项');
    expect(host.querySelectorAll('.comparison-tag:not(.added):not(.removed)')).toHaveLength(4);
    result.actual = ['保留乙', '删除项', '保留甲'];
    await nextTick();
    expect(host.querySelector('.result-comparison')).toBeNull();
  } finally {
    app.unmount();
  }
});

it('explains local writeback only on demand and follows all visible edits', async () => {
  const state = reactive<ViewState>({
    directoryName: 'example',
    visible: true,
    busy: true,
    panelStatus: 'executing',
    raw: '[info]\ntitle="旧标题"',
    attachments: [],
    results: [],
    summary: ''
  });
  const host = document.createElement('div');
  document.body.append(host);
  const app = createTestApp(SelectedDirectoryCard, { state });
  try {
    app.mount(host);
    const button = host.querySelector<HTMLButtonElement>('.save-local')!;
    const action = button.closest<HTMLElement>('.write-action')!;
    const tip = () => action.querySelector('[role="tooltip"]');
    expect(tip()).toBeNull();
    action.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    expect(tip()?.textContent).toBe('请等待当前操作完成');
    state.busy = false;
    state.panelStatus = 'completed';
    state.local = { direct: true, current: { results: [], changes: [], skipped: [] } };
    await nextTick();
    expect(tip()?.textContent).toBe('暂无可写回的页面修改');
    action.dispatchEvent(new MouseEvent('mouseleave'));
    await nextTick();
    expect(tip()).toBeNull();
    state.local.current.changes.push({
      target: { field: 'info.title', value: '新标题' },
      before: '旧标题'
    });
    await nextTick();
    expect(button.disabled).toBe(false);
    expect(host.querySelector('.summary-message')?.textContent).toBe('有 1 项修改待写回');
    button.focus();
    await nextTick();
    expect(tip()?.textContent).toBe('将标题写回 bilipack.toml');
    expect(button.getAttribute('aria-describedby')).toBe(tip()?.id);
    state.local.direct = false;
    await nextTick();
    expect(tip()?.textContent).toContain('重新选择目录');
    state.local.direct = true;
    state.local.current.changes = [];
    await nextTick();
    expect(button.disabled).toBe(true);
    action.focus();
    await nextTick();
    expect(tip()?.textContent).toBe('暂无可写回的页面修改');
    expect(action.getAttribute('aria-describedby')).toBe(tip()?.id);
    action.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(tip()).toBeNull();
  } finally {
    app.unmount();
    host.remove();
  }
});

it('shows a denied write for five seconds and keeps the tooltip visible while hovered', async () => {
  vi.useFakeTimers();
  const state = reactive<ViewState>({
    directoryName: 'example',
    visible: true,
    busy: false,
    panelStatus: 'completed',
    raw: '[info]\ntitle="旧标题"',
    attachments: [],
    results: [],
    summary: '',
    local: {
      direct: true,
      current: {
        results: [
          {
            id: 'info.title',
            role: 'target',
            status: 'different',
            expected: '旧标题',
            actual: '新标题',
            message: '有差异'
          }
        ],
        changes: [{ target: { field: 'info.title', value: '新标题' }, before: '旧标题' }],
        skipped: []
      }
    }
  });
  const host = document.createElement('div');
  document.body.append(host);
  const app = createTestApp(SelectedDirectoryCard, { state });
  try {
    app.mount(host);
    const button = host.querySelector<HTMLButtonElement>('.save-local')!;
    const action = button.closest<HTMLElement>('.write-action')!;
    const tip = () => action.querySelector('[role="tooltip"]')?.textContent;
    const summary = host.querySelector('#bilipack-panel-summary')!;
    const initial = summary.textContent;
    const failure = {
      failed: true,
      message: '未获得文件写入权限'
    };
    Object.assign(state.local!, failure);
    await nextTick();
    expect(tip()).toBe('未获得文件写入权限');
    expect(summary.querySelectorAll('.summary-actions button')).toHaveLength(3);
    expect(summary.textContent).not.toContain('下载副本');
    expect(summary.querySelector('.summary-message')?.textContent).toBe('有 1 项修改待写回');
    expect(summary.querySelector('.current dd')?.textContent).toBe('新标题');
    await vi.advanceTimersByTimeAsync(4999);
    expect(tip()).toBe('未获得文件写入权限');
    await vi.advanceTimersByTimeAsync(1);
    expect(summary.textContent).toBe(initial);
    Object.assign(state.local!, { saving: true, message: undefined });
    await nextTick();
    Object.assign(state.local!, failure, { saving: false });
    await nextTick();
    await vi.advanceTimersByTimeAsync(4000);
    action.dispatchEvent(new MouseEvent('mouseenter'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(tip()).toBe('未获得文件写入权限');
    action.dispatchEvent(new MouseEvent('mouseleave'));
    await nextTick();
    expect(tip()).toBeUndefined();
    button.focus();
    await nextTick();
    expect(tip()).toBe('未获得文件写入权限');
    Object.assign(state.local!, { saving: true, message: undefined });
    await nextTick();
    expect(summary.textContent).not.toContain('未获得文件写入权限');
  } finally {
    app.unmount();
    host.remove();
    vi.useRealTimers();
  }
});

it('keeps mixed diagnostics and current values together in one list before the buttons', async () => {
  const state = reactive<ViewState>({
    directoryName: '示例',
    visible: true,
    busy: false,
    panelStatus: 'attention',
    raw: null,
    attachments: [],
    summary: '部分项目未完成',
    results: [
      {
        id: 'info.title',
        role: 'target',
        status: 'failed',
        message: '标题写入失败',
        expected: '旧标题'
      },
      { id: 'cover.16:9', role: 'target', status: 'unverified', message: '封面待核验' },
      {
        id: 'info.topic',
        role: 'target',
        status: 'skipped',
        skipReason: 'unsupported',
        message: '话题不支持'
      },
      { id: 'publish.at', role: 'target', status: 'blocked', message: '前置条件未完成' },
      { id: 'video.upload', role: 'condition', status: 'skipped', message: '页面已有视频' }
    ],
    local: {
      direct: true,
      current: {
        changes: [
          { target: { field: 'info.title', value: '新标题' }, before: '旧标题' },
          { target: { field: 'rights.allow_recreation', value: true } }
        ],
        results: [
          {
            id: 'info.title',
            role: 'target',
            status: 'different',
            message: '标题不同',
            expected: '旧标题',
            actual: '新标题'
          },
          {
            id: 'rights.allow_recreation',
            role: 'target',
            status: 'different',
            message: '未配置',
            actual: true
          },
          {
            id: 'cover.standard_position',
            role: 'target',
            status: 'unverified',
            message: '无法确认裁剪位置'
          }
        ],
        skipped: [{ field: 'cover.standard_position', reason: '无法确认裁剪位置' }]
      }
    }
  });
  const host = document.createElement('div');
  const app = createTestApp(SelectedDirectoryCard, { state });
  try {
    app.mount(host);
    const panel = host.querySelector('#bilipack-panel-summary')!;
    const list = panel.querySelector('.summary-message + .result-list')!;
    expect(list.nextElementSibling?.className).toBe('summary-actions');
    expect(panel.querySelectorAll('ul')).toHaveLength(1);
    expect(panel.querySelector('h2, input')).toBeNull();
    expect([...list.querySelectorAll('.result-status')].map((n) => n.textContent)).toEqual([
      '失败',
      '待核验',
      '已跳过',
      '未执行',
      '有差异',
      '待核验'
    ]);
    expect([...list.querySelectorAll('.result-details p')].map((n) => n.textContent)).toEqual([
      '标题写入失败',
      '封面待核验',
      '话题不支持',
      '前置条件未完成',
      '无法确认裁剪位置'
    ]);
    expect(list.querySelectorAll('.result-comparison')).toHaveLength(2);
    expect(list.querySelector('.failed .current ins')?.textContent).toBe('新');
    expect(list.querySelector('.different .current .boolean-value.checked')).not.toBeNull();
    expect(panel.querySelector<HTMLButtonElement>('.save-local')?.disabled).toBe(false);
    state.local!.current.results[0].actual = '旧标题';
    state.local!.current.results[0].status = 'verified';
    await nextTick();
    expect(list.querySelector('.failed .result-comparison')).toBeNull();
    expect(list.querySelector('.failed')?.textContent).toContain('标题写入失败');
  } finally {
    app.unmount();
  }
});

it.each([
  ['display.watermark', true],
  ['interaction.comments', false],
  ['interaction.danmaku', false]
] as const)('renders checkbox icons in the direction of the %s label', async (id, checked) => {
  const result = reactive({
    id,
    role: 'target' as const,
    status: 'different' as 'different' | 'verified',
    expected: true,
    actual: false,
    message: '有差异'
  });
  const host = document.createElement('div');
  const app = createTestApp(ResultRow, { result, comparison: true });
  try {
    app.mount(host);
    const icon = (selector: string) => host.querySelector(selector + ' .boolean-value')!;
    expect(icon('.target').classList.contains('checked')).toBe(checked);
    expect(icon('.current').classList.contains('checked')).toBe(!checked);
    expect(icon('.current').getAttribute('aria-label')).toBe(checked ? '未勾选' : '已勾选');
    expect(host.querySelector('.current dd')?.textContent).toBe('');
    expect(host.querySelector('.target dd')?.textContent).toBe('');
    result.status = 'verified';
    result.actual = true;
    await nextTick();
    expect(icon('.result-heading').classList.contains('checked')).toBe(checked);
    expect(host.querySelector('.result-summary-value')).toBeNull();
  } finally {
    app.unmount();
  }
});

it('keeps an unconfigured switch distinct from a disabled switch', () => {
  const host = document.createElement('div');
  const app = createTestApp(ResultRow, {
    result: {
      id: 'media.hires_audio',
      role: 'target',
      status: 'different',
      actual: false,
      message: '本地尚未配置'
    },
    comparison: true
  });
  try {
    app.mount(host);
    expect(host.querySelectorAll('.boolean-value')).toHaveLength(2);
    expect(host.querySelector('.target .boolean-value')?.getAttribute('aria-label')).toBe('未配置');
    expect(host.querySelector('.current .boolean-value')?.getAttribute('aria-label')).toBe(
      '未勾选'
    );
    expect(host.querySelector('ins, del')).toBeNull();
  } finally {
    app.unmount();
  }
});

it('renders publication times in the picker zone in summary, validation and verified results', async () => {
  const result = reactive({
    id: 'publish.at',
    role: 'target' as const,
    status: 'different' as 'different' | 'verified',
    message: '',
    expected: undefined as string | undefined,
    actual: '2026-12-28T06:30:00.000Z'
  });
  const state = reactive<ViewState>({
    directoryName: '09-完整素材',
    visible: true,
    busy: false,
    raw: null,
    attachments: [],
    summary: '',
    results: [result],
    comparison: true
  });
  const host = document.createElement('div');
  const app = createTestApp(SelectedDirectoryCard, { state });
  app.mount(host);
  try {
    const times = (side: string) =>
      [...host.querySelectorAll('.' + side + ' time')].map((el) =>
        [...el.children].map((part) => part.textContent).join(' ')
      );
    expect(times('current')).toEqual(Array(2).fill('UTC+08:00 2026-12-28 14:30'));
    expect(host.querySelector('.target dd')?.textContent).toBe('未配置');
    result.expected = '2026-12-28T02:00:00Z';
    result.actual = '2026-12-27T22:35:00-03:30';
    await nextTick();
    expect(times('target')).toEqual(Array(2).fill('UTC-03:30 2026-12-27 22:30'));
    expect(times('current')).toEqual(Array(2).fill('UTC-03:30 2026-12-27 22:35'));
    result.expected = '2026-12-28T02:05:00Z';
    result.status = 'verified';
    await nextTick();
    expect(host.querySelector('.result-summary-value')?.textContent).toContain('2026-12-27 22:35');
    expect(host.querySelector('.result-summary-value')?.textContent).toContain('UTC-03:30');
  } finally {
    app.unmount();
  }
});

it('merges time-only changes with the enabled switch and keeps errors separate', async () => {
  const toggle = {
    id: 'publish.scheduled',
    role: 'target' as const,
    status: 'verified' as const,
    message: '',
    expected: true,
    actual: true
  };
  const time = reactive({
    id: 'publish.at',
    role: 'target' as const,
    status: 'different' as 'different' | 'failed',
    message: '',
    expected: '2026-12-27T19:00:00Z',
    actual: '2026-12-28T03:43:00+08:00'
  });
  const state = reactive<ViewState>({
    directoryName: '包',
    visible: true,
    busy: false,
    comparison: true,
    raw: null,
    attachments: [],
    results: [toggle, time],
    summary: ''
  });
  const host = document.createElement('div');
  const app = createTestApp(SelectedDirectoryCard, { state });
  app.mount(host);
  const summary = host.querySelector('#bilipack-panel-summary')!;
  expect(summary.querySelectorAll('.result-row')).toHaveLength(1);
  expect(summary.querySelectorAll('.boolean-value.checked')).toHaveLength(2);
  expect(summary.querySelector('.target time')?.textContent).toContain('03:00');
  expect(summary.querySelector('.current time')?.textContent).toContain('03:43');
  time.status = 'failed';
  time.message = '时间不可用';
  await nextTick();
  expect(summary.textContent).toContain('时间不可用');
  expect(host.querySelectorAll('#bilipack-panel-validation .result-row')).toHaveLength(2);
  app.unmount();
});
