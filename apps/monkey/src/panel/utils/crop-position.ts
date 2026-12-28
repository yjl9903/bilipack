import { isCoverPosition, type CoverPositionField, type Position } from 'bilipack';
import {
  computed,
  provide,
  shallowReactive,
  watchEffect,
  onScopeDispose,
  type InjectionKey
} from 'vue';
import type { ViewState } from '../../application/types';
import type { CoverSource } from '../../input/types';
import { cropRect } from '../../input/cover';

interface Original {
  width: number;
  height: number;
  url: string;
}

export const originalCover: InjectionKey<(field: string) => Original | undefined> =
  Symbol('originalCover');

// Reuse the original across tabs and ratios only when it is the same file.
// Attachment URLs can already be cropped, so never use them for the diagram.
export function provideOriginalCover(state: () => ViewState) {
  const sources = computed(() => {
    const byField = new Map<string, CoverSource>();
    for (const item of state().attachments) {
      if (item.type !== 'cover') continue;
      const { ratio, source } = item.cover;
      byField.set(ratio === '16:9' ? 'cover.wide_position' : 'cover.standard_position', source);
    }
    return byField;
  });
  const urls = shallowReactive(new Map<File, string>());
  watchEffect(() => {
    const { results, local } = state();
    const needed = new Set<File>();
    for (const row of [...results, ...(local?.current.results ?? [])]) {
      if (!isCoverPosition(row.id) || row.status !== 'different') continue;
      const file = sources.value.get(row.id)?.file;
      if (file) needed.add(file);
    }
    for (const [file, url] of urls)
      if (!needed.has(file)) {
        URL.revokeObjectURL(url);
        urls.delete(file);
      }
    for (const file of needed) if (!urls.has(file)) urls.set(file, URL.createObjectURL(file));
  });
  onScopeDispose(() => urls.forEach((url) => URL.revokeObjectURL(url)));
  provide(originalCover, (field) => {
    const source = sources.value.get(field);
    if (!source) return;
    return { width: source.width, height: source.height, url: urls.get(source.file) ?? '' };
  });
}

export function isPosition(value: unknown): value is Position {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => Number.isFinite(n) && n >= 0 && n <= 100)
  );
}

export function describeCrop(
  field: CoverPositionField,
  position: Position,
  image?: Original,
  zoom = 1
) {
  const [x, y] = position;
  const coordinates = `水平 ${x}% · 垂直 ${y}%` + (zoom === 1 ? '' : ` · ${zoom}×`);
  if (!image) return { label: coordinates, coordinates };
  const { width, height } = image;
  const ratio = field === 'cover.standard_position' ? 4 / 3 : 16 / 9;
  const rect = cropRect(width, height, ratio, position, zoom);
  if (zoom !== 1)
    return {
      rect,
      label: `${Number(zoom.toFixed(3))}× · 水平 ${Number(x.toFixed(1))}% · 垂直 ${Number(y.toFixed(1))}%`,
      coordinates
    };
  const horizontal = width - rect.width > 1e-6;
  if (!horizontal && height - rect.height <= 1e-6) return { rect, label: '完整原图', coordinates };
  const amount = horizontal ? x : y;
  const direction = horizontal
    ? ['最左侧', '偏左', '居中', '偏右', '最右侧']
    : ['最上方', '偏上', '居中', '偏下', '最下方'];
  const index = amount === 0 ? 0 : amount < 50 ? 1 : amount === 50 ? 2 : amount < 100 ? 3 : 4;
  const label = `${direction[index]} · ${horizontal ? '水平' : '垂直'} ${amount}%`;
  return { rect, label, coordinates };
}
