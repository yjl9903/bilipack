import type { ViewState } from '../../application/types';
import type { Result } from '../../workflow/types';

export interface PanelResult extends Result {
  timing?: { expected?: string; actual?: string };
  source?: { expected?: string; actual?: string };
}

export function displayFields(fields: string[]) {
  fields = fields.filter(
    (field) => !field.endsWith('_zoom') || !fields.includes(field.replace('_zoom', '_position'))
  );
  return fields.includes('publish.scheduled')
    ? fields.filter((field) => field !== 'publish.at')
    : fields;
}

// Merge only comparable values. Failed and skipped steps keep their diagnostics.
function withSchedule(rows: PanelResult[], all: Result[]): PanelResult[] {
  const toggle = all.find((row) => row.id === 'publish.scheduled');
  const time = all.find((row) => row.id === 'publish.at');
  const comparable = (row: Result) => row.status === 'different' || row.status === 'verified';
  if (!toggle || !time || !comparable(toggle) || !comparable(time)) return rows;
  const scheduleRow = (row: Result) => row.id === toggle.id || row.id === time.id;
  const first = rows.find(scheduleRow);
  if (!first || rows.some((row) => scheduleRow(row) && !comparable(row))) return rows;
  const combined: PanelResult = {
    ...toggle,
    status: time.status === 'different' ? 'different' : toggle.status,
    timing: {
      expected: typeof time.expected === 'string' ? time.expected : undefined,
      actual: typeof time.actual === 'string' ? time.actual : undefined
    }
  };
  return rows
    .filter((row) => !scheduleRow(row) || row === first)
    .map((row) => (row === first ? combined : row));
}

const reprint = '内容为转载';
const missingSource = '请填写转载来源';

// Keep the two TOML keys separate for saving. When the declaration changes,
// display the source on the side that actually uses it.
function withSource(rows: Result[], source: Result | undefined, required: boolean): PanelResult[] {
  const declaration = rows.find(
    (row) => row.id === 'info.declaration' && row.status === 'different'
  );
  if (!declaration || (declaration.actual !== reprint && declaration.expected !== reprint))
    return rows;
  const expected = typeof source?.expected === 'string' ? source.expected : undefined;
  const actual = required
    ? missingSource
    : typeof source?.actual === 'string'
      ? source.actual
      : undefined;
  if (!expected && !actual) return rows;
  return rows
    .filter((row) => row.id !== 'info.source' || !['different', 'verified'].includes(row.status))
    .map((row) => (row === declaration ? { ...row, source: { expected, actual } } : row));
}

// Only comparable fields have live readings. Keep each workflow diagnostic,
// including multiple input errors referring to the same TOML path.
export function panelResults({ results, local, comparison, attachmentChanges = [] }: ViewState) {
  const live = new Map(local?.current.results.map((row) => [row.id, row]));
  for (const edit of attachmentChanges) live.set(edit.id, edit);
  const coverChanged = live.has('cover');
  const videoChanged = live.has('video');
  const validation: Result[] = [];
  const summary: Result[] = [];

  for (const original of results) {
    if (
      original.status === 'verified' &&
      ((coverChanged && original.id.startsWith('cover.')) ||
        (videoChanged && /^(video|videos|subtitles|cover)\./.test(original.id)))
    )
      continue;
    const row = live.get(original.id) ?? original;
    live.delete(original.id);
    validation.push(row);

    // A fresh reading can resolve an initial mismatch, but cannot prove that
    // a skipped or failed operation succeeded. Show its reason and live diff once.
    if (attachmentChanges.includes(row)) {
      if (original.status === 'failed' || original.status === 'blocked' || original.skipReason)
        summary.push({ ...original, message: `${original.message}；${row.message}` });
      else summary.push(row);
    } else if (
      original.status === 'failed' ||
      original.status === 'blocked' ||
      original.skipReason ||
      (!comparison && original.status === 'unverified')
    ) {
      summary.push(
        row === original || row.actual === undefined
          ? original
          : { ...original, expected: row.expected, actual: row.actual }
      );
    } else if (needsReview(row)) summary.push(row);
  }
  for (const row of live.values()) {
    validation.push(row);
    if (needsReview(row)) summary.push(row);
  }
  const source = validation.find((row) => row.id === 'info.source');
  const editingReprint = local?.current.changes.some(
    ({ target }) =>
      (target.field === 'info.declaration' && target.value === reprint) ||
      (target.field === 'info.source' && target.value !== null)
  );
  const required =
    !!editingReprint && !(typeof source?.actual === 'string' && source.actual.trim());
  return {
    validation: withSchedule(withSource(validation, source, required), validation),
    summary: withSchedule(withSource(summary, source, required), validation),
    saveBlocked: required ? missingSource : undefined
  };
}

function needsReview(row: Result) {
  return row.status === 'different' || row.status === 'unverified' || !!row.skipReason;
}
