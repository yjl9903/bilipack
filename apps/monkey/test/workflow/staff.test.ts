import { expect, it, vi } from 'vitest';
import { parseConfig } from 'bilipack';
import { compare } from '../../src/workflow/compare';
import { plan } from '../../src/workflow/plan';
import { run } from '../../src/workflow/run';
import { fakeAdapter } from '../support/page-adapter';
import { context } from '../support/run-context';

const config = parseConfig(`
[info]
declaration = "内容无需标注"
[[staff]]
mid = 123456
role = "字幕"
[[staff]]
mid = 2
role = "剪辑"
`);

it('compares each position without adding participants and preserves uncertain identities', async () => {
  const adapter = fakeAdapter({
    verifyStaff: async ({ index }) =>
      index
        ? { matches: false, message: '无法读回 MID' }
        : { matches: false, actual: '后期', message: '职能不符' }
  });
  const c = context({ config }, adapter);
  const results = await compare(c, vi.fn());
  expect(results.slice(-2)).toMatchObject([
    { id: 'staff.123456', status: 'different', expected: '字幕', actual: '后期' },
    { id: 'staff.2', status: 'unverified', message: expect.stringContaining('无法读回 MID') }
  ]);
  expect(adapter.applyStaff).not.toHaveBeenCalled();
  expect(adapter.applyField).not.toHaveBeenCalled();
});

it('rechecks eligibility after declaration changes and verifies in configured order', async () => {
  let reprint = true;
  const events: string[] = [];
  const adapter = fakeAdapter({
    capability: (field) => ({ available: field !== 'staff' || !reprint, reason: '转载' }),
    applyField: async () => {
      reprint = false;
    },
    verifyField: async () => ({ matches: !reprint, message: '声明' }),
    applyStaff: async ({ mid, index }) => {
      events.push(`apply ${index} ${mid}`);
    },
    verifyStaff: async ({ mid, role }) => {
      events.push(`verify ${mid} ${role}`);
      return { matches: true, actual: role, message: '匹配' };
    }
  });
  const c = context({ config }, adapter);
  const comparison = await compare(c, vi.fn());
  expect(
    comparison.slice(-2).every((r) => r.skipReason === 'unsupported' && r.message === '转载')
  ).toBe(true);
  expect(events).toEqual([]);
  const steps = plan(c.prepared, c.page);
  const results = await run(steps, c);
  expect(events).toEqual(['apply 0 123456', 'verify 123456 字幕', 'apply 1 2', 'verify 2 剪辑']);
  events.length = 0;
  await run(steps, c, undefined, results);
  expect(events).toEqual(['verify 123456 字幕', 'verify 2 剪辑']);
  expect(
    plan(c.prepared, c.page, new Set(['info.declaration'])).some((s) => s.id.startsWith('staff.'))
  ).toBe(false);
});

it('does not add staff after a failed declaration', async () => {
  const adapter = fakeAdapter({ verifyField: async () => ({ matches: false, message: '未切换' }) });
  const c = context({ config }, adapter);
  const results = await run(plan(c.prepared, c.page), c);
  expect(results.filter((r) => r.id.startsWith('staff.')).map((r) => r.status)).toEqual([
    'blocked',
    'blocked'
  ]);
  expect(adapter.applyStaff).not.toHaveBeenCalled();
});

it('retains a conflicting first participant and blocks later additions without blocking video observation', async () => {
  const adapter = fakeAdapter({
    verifyStaff: async () => ({ matches: false, actual: '其他账号', message: '顺序不同' })
  });
  const c = context({ config }, adapter);
  const results = await run(plan(c.prepared, c.page), c);
  expect(results.filter((r) => r.id.startsWith('staff.'))).toMatchObject([
    { status: 'unverified', actual: '其他账号' },
    { status: 'blocked' }
  ]);
  expect(adapter.applyStaff).toHaveBeenCalledOnce();
  expect(adapter.waitVideo).toHaveBeenCalledOnce();
});

it('keeps unsupported staff visible and does not touch the native editor', async () => {
  const adapter = fakeAdapter({
    capability: (field) => ({ available: field !== 'staff', reason: '转载' })
  });
  const c = context({ config: { staff: config.staff } }, adapter);
  const results = await run(plan(c.prepared, c.page), c);
  expect(results.filter((r) => r.skipReason === 'unsupported').map((r) => r.id)).toEqual([
    'staff.123456',
    'staff.2'
  ]);
  expect(adapter.applyStaff).not.toHaveBeenCalled();
  expect(adapter.verifyStaff).not.toHaveBeenCalled();
});
