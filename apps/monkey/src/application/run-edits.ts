import { isCoverPosition, type Config, type FieldTarget, type PatchTarget } from 'bilipack';
import { matchesContext, type PageAdapter, type PageContext } from '../workflow/port';
import { captureFields, previewFields, type LocalPreview } from './writeback';

type Snapshot = ReturnType<typeof captureFields>;
type Field = FieldTarget['field'];
type Value = NonNullable<PatchTarget['value']>;
export type EditHistory = Map<Field, { initial: Value; latest: Value }>;

// Only inherit edits that still match the user's last value. If a control is
// collapsed, defer this decision until its first readable snapshot.
function seedBaseline(
  adapter: PageAdapter,
  snapshot: Snapshot,
  edits: EditHistory,
  baseline: Snapshot['values']
) {
  for (const [field, edit] of edits) {
    if (baseline.has(field) || !snapshot.values.has(field)) continue;
    if (adapter.matchesField(field, snapshot.values.get(field), edit.latest))
      baseline.set(field, edit.initial);
  }
}

export function previewSession(
  adapter: PageAdapter,
  snapshot: Snapshot,
  session: { baseline: Snapshot['values']; edits: EditHistory }
) {
  const { baseline, edits } = session;
  seedBaseline(adapter, snapshot, edits, baseline);
  const preview = previewFields(adapter, snapshot, baseline);
  // Refresh the handoff record for the next run, including edits made after
  // comparison. An unreadable control must not forget its last confirmed edit.
  for (const field of snapshot.values.keys()) {
    if (!isCoverPosition(field)) edits.delete(field);
  }
  for (const {
    target: { field, value }
  } of preview.changes) {
    if (isCoverPosition(field) || value === null) continue;
    const initial = baseline.get(field);
    if (initial != null && !adapter.matchesField(field, initial, value))
      edits.set(field, { initial, latest: value });
  }
  return preview;
}

const pairs = [
  ['publish.scheduled', 'publish.at'],
  ['publish.collection', 'publish.collection_update_push'],
  ['info.declaration', 'info.source']
] as const;

export function trackRunEdits(
  adapter: PageAdapter,
  config: Config,
  page: PageContext,
  signal: AbortSignal,
  show: (preview: LocalPreview) => void,
  edits: EditHistory = new Map()
) {
  const gestures = new Map<Field, { old: Value; expires: number }>();
  let stopped = false;
  let lastPreview = '[]';
  function read(scope: Set<Field>) {
    if (stopped || signal.aborted) return;
    const current = adapter.context();
    if (
      !current.editor ||
      !current.count ||
      current.submissionWaiting ||
      !matchesContext(page, current)
    )
      return;
    for (const [parent, child] of pairs) {
      if (scope.has(parent) || scope.has(child)) scope.add(parent).add(child);
    }
    return captureFields(adapter, config, current, {}, scope);
  }
  function begin(field: Field) {
    const prior = gestures.get(field);
    if (prior && prior.expires > Date.now()) return;
    const old = read(new Set([field]))?.values.get(field);
    if (old != null) gestures.set(field, { old, expires: Date.now() + 800 });
  }
  function flush(writing?: string) {
    if (!gestures.size && !edits.size) return false;
    const snapshot = read(new Set([...gestures.keys(), ...edits.keys()]));
    if (!snapshot) return false;
    const now = Date.now();
    for (const [field, { old, expires }] of gestures) {
      const latest = snapshot.values.get(field);
      if (expires < now || writing === field) gestures.delete(field);
      if (latest == null || expires < now || adapter.matchesField(field, latest, old)) continue;
      gestures.delete(field);
      const prior = edits.get(field);
      const initial = prior && adapter.matchesField(field, prior.latest, old) ? prior.initial : old;
      if (
        adapter.matchesField(field, latest, initial) ||
        adapter.matchesField(field, latest, snapshot.local.get(field))
      )
        edits.delete(field);
      else edits.set(field, { initial, latest });
    }
    // The workflow can supersede an edit even without a new gesture.
    for (const [field, { latest }] of edits) {
      if (
        snapshot.values.has(field) &&
        !adapter.matchesField(field, snapshot.values.get(field), latest)
      )
        edits.delete(field);
    }
    const baseline: Snapshot['values'] = new Map();
    seedBaseline(adapter, snapshot, edits, baseline);
    const preview = previewFields(adapter, snapshot, baseline);
    const pending = new Set<string>(preview.changes.map(({ target }) => target.field));
    const key = JSON.stringify(preview.changes);
    if (key !== lastPreview) {
      lastPreview = key;
      show({ ...preview, results: preview.results.filter(({ id }) => pending.has(id)) });
    }
    return gestures.size > 0;
  }
  const unsubscribe = adapter.observeInteractions?.(begin, () => flush());
  function stop() {
    if (stopped) return;
    stopped = true;
    gestures.clear();
    unsubscribe?.();
    signal.removeEventListener('abort', stop);
  }
  signal.addEventListener('abort', stop, { once: true });
  return { flush, edits, stop };
}
