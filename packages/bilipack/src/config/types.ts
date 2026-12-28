import type { z } from 'zod';
import type { configSchema, positionSchema } from './schema';

export type Position = z.infer<typeof positionSchema>;
export type Config = z.infer<typeof configSchema>;
export type StaffMember = NonNullable<Config['staff']>[number];

const fieldGroups = [
  'info',
  'publish',
  'display',
  'rights',
  'commercial',
  'media',
  'interaction'
] as const;
type FieldGroups = Pick<Config, (typeof fieldGroups)[number]>;
export type FieldTarget = {
  [G in keyof FieldGroups]-?: {
    [K in keyof NonNullable<FieldGroups[G]>]-?: {
      field: `${G}.${K & string}`;
      value: NonNullable<NonNullable<FieldGroups[G]>[K]>;
    };
  }[keyof NonNullable<FieldGroups[G]>];
}[keyof FieldGroups];

export function fieldTargets(config: Config): FieldTarget[] {
  const result: FieldTarget[] = [];

  for (const group of fieldGroups)
    for (const [key, value] of Object.entries(config[group] ?? {}))
      result.push({ field: `${group}.${key}`, value } as FieldTarget);

  // Controls which may reveal or reset other fields go first.
  const order = [
    'info.category',
    'info.declaration',
    'publish.scheduled',
    'publish.at',
    'publish.collection'
  ];

  return result.sort(
    (a, b) =>
      (order.includes(a.field) ? order.indexOf(a.field) : a.field === 'info.tags' ? 100 : 99) -
      (order.includes(b.field) ? order.indexOf(b.field) : b.field === 'info.tags' ? 100 : 99)
  );
}

/** Normalize the legacy single-video input without changing the original configuration. */
export function videoEntries(config: Readonly<Config>): NonNullable<Config['videos']> {
  return config.videos ?? (config.video ? [config.video] : []);
}

export type CoverPositionField = 'cover.wide_position' | 'cover.standard_position';
export type DependentField = 'info.source' | 'publish.at' | 'publish.collection_update_push';
export type PatchTarget =
  | FieldTarget
  | { field: CoverPositionField; value: Position }
  | { field: DependentField; value: null };

export function isCoverPosition(field: string): field is CoverPositionField {
  return field === 'cover.wide_position' || field === 'cover.standard_position';
}

export function positionTargets(config: Config): { field: CoverPositionField; value: Position }[] {
  const cover = config.cover;
  if (cover?.mode !== 'single') return [];
  return [
    { field: 'cover.wide_position', value: cover.wide_position },
    { field: 'cover.standard_position', value: cover.standard_position }
  ];
}
