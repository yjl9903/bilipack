import { expect, it } from 'vitest';
import { progressLabel, resultName } from '../../src/panel/labels';

it('identifies staff by MID and points configuration errors to the participant number', () => {
  expect(resultName('staff.2')).toBe('联合投稿 · MID 2');
  expect(resultName('staff[0].role')).toBe('参与者 1 · 职能');
  expect(resultName('staff[1].mid')).toBe('参与者 2 · MID');
  expect(progressLabel({ phase: 'verify', id: 'staff.123' })).toContain('联合投稿 · MID 123');
});

it.each([
  ['execute', '正在执行：good'],
  ['verify', '正在核验：good']
] as const)('labels %s progress', (phase, label) => {
  expect(progressLabel({ phase, id: 'good' })).toBe(label);
});

it('identifies the final video observation for the user', () => {
  expect(progressLabel({ phase: 'observe', id: 'video.ready' })).toContain('确认视频上传完成');
});
