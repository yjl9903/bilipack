import { expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import type { ViewState } from '../../src/application/types';
import SelectedDirectoryCard from '../../src/panel/SelectedDirectoryCard.vue';
import { describeCrop } from '../../src/panel/utils/crop-position';
import { createTestApp } from '../support/vue';

it('uses only the available travel axis for each crop ratio', () => {
  const landscape = { width: 1280, height: 720, url: '' };
  const portrait = { width: 900, height: 1600, url: '' };
  expect(describeCrop('cover.standard_position', [65, 50], landscape)).toMatchObject({
    label: '偏右 · 水平 65%',
    coordinates: '水平 65% · 垂直 50%',
    rect: { x: 208, y: 0, width: 960, height: 720 }
  });
  expect(describeCrop('cover.wide_position', [100, 0], portrait)).toMatchObject({
    label: '最上方 · 垂直 0%',
    rect: { x: 0, y: 0, width: 900, height: 506.25 }
  });
  expect(describeCrop('cover.wide_position', [0, 50], portrait).label).toBe('居中 · 垂直 50%');
  expect(describeCrop('cover.wide_position', [50, 100], landscape).label).toBe('完整原图');
  expect(describeCrop('cover.standard_position', [22.5, 50]).label).toBe('水平 22.5% · 垂直 50%');
});

it('shares a single uncropped source across both tabs and releases it on undo and unmount', async () => {
  const createObjectURL = vi.fn(() => 'blob:original');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
  const file = new File(['original'], 'cover.png');
  const state = reactive<ViewState>({
    visible: true,
    busy: false,
    directoryName: '包',
    raw: null,
    summary: '',
    results: [],
    attachments: [
      {
        type: 'cover',
        url: 'blob:cropped',
        cover: {
          ratio: '4:3',
          source: { file, mode: 'single', width: 1280, height: 720, position: [65, 50] }
        }
      }
    ],
    local: {
      direct: true,
      current: {
        changes: [],
        skipped: [],
        results: [
          {
            role: 'target',
            status: 'different',
            id: 'cover.standard_position',
            expected: [65, 50],
            actual: [100, 50],
            message: '位置不同'
          }
        ]
      }
    }
  });
  const host = document.createElement('div');
  const app = createTestApp(SelectedDirectoryCard, { state });
  app.mount(host);
  expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(file);
  for (const tab of ['summary', 'validation']) {
    const panel = host.querySelector('#bilipack-panel-' + tab)!;
    expect(panel.querySelector('.target .crop-position')?.textContent).toBe('偏右 · 水平 65%');
    expect(panel.querySelector('.current .crop-position')?.textContent).toBe('最右侧 · 水平 100%');
    expect(panel.querySelector('.current .crop-position')?.getAttribute('title')).toBe(
      '水平 100% · 垂直 50%'
    );
    expect(panel.querySelectorAll('.crop-diagram image[href="blob:original"]')).toHaveLength(2);
    expect(panel.querySelector('.target .crop-diagram svg')?.getAttribute('x')).toBe('208');
    expect(panel.querySelector('.current .crop-diagram svg')?.getAttribute('x')).toBe('320');
  }
  const result = state.local!.current.results[0];
  result.actual = [0, 50];
  await nextTick();
  expect(host.querySelector('.current .crop-position')?.textContent).toBe('最左侧 · 水平 0%');
  expect(host.querySelector('.current .crop-diagram svg')?.getAttribute('x')).toBe('0');
  expect(createObjectURL).toHaveBeenCalledOnce();
  result.actual = result.expected;
  result.cropZoom = { expected: 1, actual: 2 };
  await nextTick();
  for (const tab of ['summary', 'validation']) {
    const panel = host.querySelector('#bilipack-panel-' + tab)!;
    expect(panel.querySelector('.target .crop-position')?.textContent).toContain('1×');
    expect(panel.querySelector('.current .crop-position')?.textContent).toContain('2×');
    expect(panel.querySelector('.current .crop-diagram svg')?.getAttribute('width')).toBe('480');
    expect(panel.querySelector('.current .crop-diagram svg')?.getAttribute('y')).toBe('180');
  }
  result.cropZoom = undefined;
  result.status = 'verified';
  result.actual = result.expected;
  await nextTick();
  expect(host.querySelector('.crop-diagram')).toBeNull();
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:original');
  result.status = 'different';
  result.actual = [100, 50];
  await nextTick();
  app.unmount();
  expect(revokeObjectURL).toHaveBeenCalledTimes(2);
});
