import { isCoverPosition, type CoverPositionField, type Position } from 'bilipack';
import { computed, provide, ref, watch, type InjectionKey, type ComputedRef } from 'vue';
import type { ViewState } from '../../application/types';
import { cropRect } from '../../input/cover';

interface Original {
  width: number;
  height: number;
  url: string;
}

export const originalCover: InjectionKey<ComputedRef<Original | undefined>> =
  Symbol('originalCover');

// Both comparison tabs share one original. Attachment URLs are already cropped.
export function provideOriginalCover(state: () => ViewState) {
  const source = computed(() => {
    const file = state().attachments.find(
      (item) => item.type === 'cover' && item.cover.source.mode === 'single'
    );
    return file?.type === 'cover' ? file.cover.source : undefined;
  });
  const url = ref('');
  watch(
    () => {
      const { results, local } = state();
      const different = (row: ViewState['results'][number]) =>
        isCoverPosition(row.id) && row.status === 'different';
      return local?.current.results.some(different) || results.some(different)
        ? source.value?.file
        : undefined;
    },
    (file, _, onCleanup) => {
      url.value = file ? URL.createObjectURL(file) : '';
      const current = url.value;
      if (current) onCleanup(() => URL.revokeObjectURL(current));
    },
    { immediate: true }
  );
  provide(
    originalCover,
    computed(() => {
      if (!source.value) return;
      const { width, height } = source.value;
      return { width, height, url: url.value };
    })
  );
}

export function isPosition(value: unknown): value is Position {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => Number.isFinite(n) && n >= 0 && n <= 100)
  );
}

export function describeCrop(field: CoverPositionField, position: Position, image?: Original) {
  const [x, y] = position;
  const coordinates = `水平 ${x}% · 垂直 ${y}%`;
  if (!image) return { label: coordinates, coordinates };
  const { width, height } = image;
  const ratio = field === 'cover.standard_position' ? 4 / 3 : 16 / 9;
  const rect = cropRect(width, height, ratio, position);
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
