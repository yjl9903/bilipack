import { expect, it } from 'vitest';
import { staffCandidate, staffEvidence } from '../../src/bilibili/staff';

it('requires selected MID, nickname and role to agree when reopening a member', () => {
  const target = { mid: 2, role: '字幕', index: 0 } as const;
  const selected = [{ name: '用户', midLabel: '(2)' }];
  expect(staffEvidence(target, selected, '用户', '字幕')).toMatchObject({
    matches: true,
    actual: '字幕'
  });
  expect(staffEvidence(target, selected, '用户', '配音')).toMatchObject({
    matches: false,
    actual: '配音'
  });
  expect(staffEvidence({ ...target, mid: 22 }, selected, '用户', '字幕')).toMatchObject({
    matches: false,
    actual: '用户 (2) · 字幕'
  });
  for (const options of [
    [],
    selected,
    [...selected, ...selected],
    [{ name: '同名', midLabel: '2' }]
  ]) {
    const result = staffEvidence(target, options, '同名', '字幕');
    expect(result.matches).toBe(false);
    expect(result.actual).toBeUndefined();
  }
});

it('uses the exact MID label even when a different account has that numeric nickname', () => {
  const match = { name: '用户', midLabel: '(2)' };
  const others = [
    { name: '2', midLabel: '(15983)' },
    { name: '用户甲', midLabel: '(22)' }
  ];
  expect(staffCandidate([...others, match], 2)).toBe(match);
  expect(staffCandidate(others, 2)).toBeUndefined();
  expect(staffCandidate([{ name: '昵称 (2)', midLabel: '(12)' }], 2)).toBeUndefined();
});

it('rejects ambiguous IDs and nickname collisions before selecting a user', () => {
  const first = { name: '用户', midLabel: '(1234567890123456)' };
  for (const other of [
    { ...first, name: '乙' },
    { ...first, midLabel: '(3)' }
  ])
    expect(() => staffCandidate([other, first], 1234567890123456)).toThrow('不唯一');
});
