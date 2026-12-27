// The native picker supplies a numeric offset. Use it on both sides, including
// across midnight. A UTC-only readback from older sessions uses the write zone.
export function scheduleDisplay(value: string, actual: unknown) {
  const offset =
    (typeof actual === 'string' && /([+-]\d{2}:\d{2})$/.exec(actual)?.[1]) ||
    (typeof actual !== 'string' && /([+-]\d{2}:\d{2})$/.exec(value)?.[1]) ||
    '+08:00';
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return;
  const minutes = Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4));
  const local = new Date(instant + (offset[0] === '-' ? -minutes : minutes) * 60_000);
  // Keep non-zero seconds and subsecond precision for unsupported configurations.
  const fraction = /:\d{2}\.(\d+)/.exec(value)?.[1].replace(/0+$/, '');
  const iso = local.toISOString();
  const end = local.getUTCSeconds() || fraction ? 19 : 16;
  return {
    zone: 'UTC' + offset,
    date: iso.slice(0, 10),
    time: iso.slice(11, end) + (fraction ? '.' + fraction : '')
  };
}
