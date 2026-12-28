import {
  fieldTargets,
  isCoverCrop,
  positionTargets,
  zoomField,
  type Config,
  type DependentField,
  type FieldTarget,
  type PatchTarget
} from 'bilipack';
import type { Result } from '../workflow/types';
import type { CoverReadings, PageAdapter, PageContext } from '../workflow/port';

type Field = PatchTarget['field'];
// Keep readback exhaustive even when a key is absent from the imported file.
// FieldTarget additions must declare the native value type here.
const kinds = {
  'info.title': 'string',
  'info.description': 'string',
  'info.tags': 'tags',
  'info.category': 'string',
  'info.declaration': 'string',
  'info.source': 'string',
  'info.topic': 'string',
  'publish.scheduled': 'boolean',
  'publish.at': 'string',
  'publish.collection': 'string',
  'publish.collection_update_push': 'boolean',
  'display.watermark': 'boolean',
  'display.visibility': 'string',
  'display.hide_from_profile': 'boolean',
  'rights.allow_recreation': 'boolean',
  'commercial.enabled': 'boolean',
  'media.dolby_audio': 'boolean',
  'media.hires_audio': 'boolean',
  'interaction.dynamic': 'string',
  'interaction.comments': 'boolean',
  'interaction.danmaku': 'boolean',
  'interaction.selected_comments': 'boolean'
} satisfies {
  [T in FieldTarget as T['field']]: T['value'] extends boolean
    ? 'boolean'
    : T['value'] extends string[]
      ? 'tags'
      : 'string';
};
const formFields = Object.keys(kinds) as FieldTarget['field'][];

export interface LocalChange {
  target: PatchTarget;
  before?: PatchTarget['value'];
}
export interface LocalPreview {
  results: Result[];
  changes: LocalChange[];
  skipped: { field: Field; reason: string }[];
}
export interface LocalState {
  direct: boolean;
  current: LocalPreview;
  failed?: boolean;
  message?: string;
  saving?: boolean;
  canUndo?: boolean;
  undoing?: boolean;
}

function read(adapter: PageAdapter, field: FieldTarget['field']): FieldTarget {
  const value = adapter.readField(field);
  const valid =
    kinds[field] === 'tags'
      ? Array.isArray(value) && value.every((tag) => typeof tag === 'string')
      : typeof value === kinds[field];
  if (!valid) throw new Error('无法确认页面值');
  return { field, value } as FieldTarget;
}

// Keep the picker offset for display, but use the instant for edit tracking and TOML.
function storedValue(field: Field, value: FieldTarget['value']) {
  return field === 'publish.at' && typeof value === 'string'
    ? new Date(value).toISOString()
    : value;
}

function equal(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function captureFields(
  adapter: PageAdapter,
  config: Config,
  page: PageContext,
  positions: CoverReadings = {},
  scope?: ReadonlySet<string>
) {
  const local = new Map<Field, PatchTarget['value']>(
    fieldTargets(config).map((t) => [t.field, t.value])
  );
  const values = new Map<Field, PatchTarget['value']>();
  let schedule: string | undefined;
  const results: Result[] = [];
  const skipped: LocalPreview['skipped'] = [];
  for (const field of formFields) {
    if (scope && !scope.has(field)) continue;
    // A hidden picker may retain its old text after the parent switch is off.
    if (
      (field === 'publish.at' && values.get('publish.scheduled') === false) ||
      (field === 'publish.collection_update_push' && values.get('publish.collection') === '')
    )
      continue;
    const expected = local.get(field);
    const row = { id: field, role: 'target' as const, expected };
    try {
      const capability = adapter.capability(field, expected, page);
      if (!capability.available) {
        const message = capability.reason ?? '暂不支持';
        skipped.push({ field, reason: message });
        if (local.has(field))
          results.push({ ...row, status: 'skipped', skipReason: 'unsupported', message });
        continue;
      }
      const actual = read(adapter, field).value;
      values.set(field, storedValue(field, actual));
      if (field === 'publish.at' && typeof actual === 'string') schedule = actual;
      if (!local.has(field)) continue;
      const matches = adapter.matchesField(field, actual, expected);
      if (matches && field === 'commercial.enabled' && actual === true) {
        results.push({
          ...row,
          actual,
          status: 'unverified',
          message: '合作类型与推广详情需在原页面手动确认'
        });
      } else {
        results.push({
          ...row,
          actual,
          status: matches ? 'verified' : 'different',
          message: matches ? '当前值与配置一致' : '当前页面与本地配置不同'
        });
      }
    } catch (error) {
      const message = (error as Error).message;
      skipped.push({ field, reason: message });
      if (local.has(field)) results.push({ ...row, status: 'unverified', message });
    }
  }
  for (const { field, value, zoom } of positionTargets(config)) {
    const actual = positions[field];
    if (actual === undefined) continue;
    local.set(field, value);
    const row = { id: field, role: 'target' as const, expected: value };
    if (typeof actual === 'string') {
      skipped.push({ field, reason: actual });
      results.push({ ...row, status: 'unverified', message: actual });
      continue;
    }
    values.set(field, actual);
    const key = zoomField(field);
    const actualZoom = positions[key] ?? zoom;
    values.set(key, actualZoom);
    local.set(key, zoom);
    const same = equal(actual, value) && zoom === actualZoom;
    results.push({
      ...row,
      actual,
      status: same ? 'verified' : 'different',
      cropZoom: { expected: zoom, actual: actualZoom },
      message: same ? '裁剪位置一致' : '裁剪位置有变化'
    });
  }
  return { local, values, skipped, results, schedule };
}

export function previewFields(
  adapter: PageAdapter,
  snapshot: ReturnType<typeof captureFields>,
  baseline = snapshot.values
): LocalPreview {
  const { local, values, skipped } = snapshot;
  const results = [...snapshot.results];
  const changes: LocalChange[] = [];
  const pending = new Map<Field, PatchTarget['value']>();
  for (const [field, value] of values) {
    // Controls under 更多设置 may be mounted only after handover. Their first
    // readable values are defaults, not edits. Never replace an existing baseline.
    if (!baseline.has(field)) baseline.set(field, value);
    const before = local.get(field);
    if (isCoverCrop(field)) {
      if (!equal(value, before)) pending.set(field, value);
    } else if (
      !equal(baseline.get(field), value) &&
      (!local.has(field) || !adapter.matchesField(field, value, before))
    ) {
      pending.set(field, value);
    }
  }

  // A newly enabled parent may reveal an already populated dependent input.
  // Include it in the same validated edit, even on its first visible frame.
  function dependent(parent: Field, child: DependentField, enabled: boolean) {
    if (!pending.has(parent)) return;
    const value = values.get(child);
    if (!enabled) {
      pending.delete(child);
      if (local.has(child)) pending.set(child, null);
    } else if (value !== undefined && !adapter.matchesField(child, value, local.get(child))) {
      if (child !== 'publish.collection_update_push' || value !== true || local.has(child))
        pending.set(child, value);
    }
  }
  dependent('publish.scheduled', 'publish.at', values.get('publish.scheduled') === true);
  dependent('info.declaration', 'info.source', values.get('info.declaration') === '内容为转载');
  const collection = values.get('publish.collection');
  dependent('publish.collection', 'publish.collection_update_push', !!collection);
  if (
    pending.has('publish.collection_update_push') &&
    !local.has('publish.collection') &&
    collection
  )
    pending.set('publish.collection', collection);

  for (const [field, value] of pending) {
    const before = local.get(field);
    if (value === null) {
      const index = results.findIndex((row) => row.id === field);
      if (index !== -1) results.splice(index, 1);
      results.push({
        id: field,
        role: 'target',
        status: 'different',
        expected: before,
        actual: null,
        message: '当前设置不再使用该项'
      });
    } else if (before === undefined)
      results.push({
        id: field,
        role: 'target',
        status: 'different',
        actual: field === 'publish.at' ? snapshot.schedule : value,
        message: '本地尚未配置'
      });
    changes.push({ target: { field, value } as PatchTarget, before });
  }
  return { changes, skipped, results };
}

export function checkFields(
  adapter: PageAdapter,
  targets: PatchTarget[],
  positions: CoverReadings = {}
) {
  for (const { field, value } of targets) {
    if (isCoverCrop(field)) {
      if (!equal(positions[field], value)) throw new Error('封面构图已变化，请核对后重试。');
      continue;
    }
    // Removed fields are no longer visible. The corresponding parent is
    // re-read by the same check and must be part of this save.
    if (value === null) {
      const parent =
        field === 'info.source'
          ? 'info.declaration'
          : field === 'publish.at'
            ? 'publish.scheduled'
            : 'publish.collection';
      if (!targets.some((t) => t.field === parent))
        throw new Error('关联设置已变化，请核对后重试。');
      continue;
    }
    const capability = adapter.capability(field, value);
    if (!capability.available) throw new Error(capability.reason ?? '暂不支持');
    if (!equal(storedValue(field, read(adapter, field).value), value))
      throw new Error('页面内容已变化，请核对后重试。');
  }
}
