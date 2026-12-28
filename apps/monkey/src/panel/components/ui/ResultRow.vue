<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { isCoverPosition } from 'bilipack';
import { diffArrays } from 'diff';
import CropPosition from '../cover/CropPosition.vue';
import { describeCrop, isPosition, originalCover } from '../../utils/crop-position';
import BooleanValue from './BooleanValue.vue';
import { scheduleDisplay } from '../../utils/schedule';
import { resultName, resultStatusLabel } from '../../labels';
import type { PanelResult } from '../../utils/results';

const props = defineProps<{ result: PanelResult; comparison?: boolean }>();
const getOriginal = inject(originalCover, undefined);
const original = computed(() => getOriginal?.(props.result.id));
const layout = computed(() => {
  if (isCoverPosition(props.result.id) && original?.value)
    return { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 40%', columnGap: '8px' };
  if (compact.value)
    return { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', gap: '4px 8px' };
});
const tooltipId = useId();
const tooltip = ref<HTMLElement>();
const tooltipText = ref('');
const tooltipTarget = ref<HTMLElement>();
function hideTooltip() {
  tooltipText.value = '';
  tooltipTarget.value = undefined;
  window.removeEventListener('resize', hideTooltip);
  window.removeEventListener('scroll', onScroll, true);
}
function onScroll(event: Event) {
  if (!tooltip.value || !event.composedPath().includes(tooltip.value)) hideTooltip();
}
async function showTooltip(event: Event, text: string) {
  const target = event.currentTarget as HTMLElement;
  hideTooltip();
  if (target.scrollWidth <= target.clientWidth && !/[\r\n]/.test(text)) return;
  tooltipTarget.value = target;
  tooltipText.value = text;
  await nextTick();
  const popup = tooltip.value;
  if (!popup || tooltipTarget.value !== target) return;
  const bounds = target.getBoundingClientRect();
  popup.showPopover?.();
  const { width, height } = popup.getBoundingClientRect();
  popup.style.left = `${Math.max(8, Math.min(bounds.right - width, window.innerWidth - width - 8))}px`;
  popup.style.top = `${Math.max(8, bounds.bottom + height > window.innerHeight - 8 ? bounds.top - height : bounds.bottom)}px`;
  window.addEventListener('resize', hideTooltip);
  window.addEventListener('scroll', onScroll, true);
}
watch(() => [props.result.id, props.result.status, props.result.expected, props.result.actual], hideTooltip);
onBeforeUnmount(hideTooltip);
const statusLabel = computed(() => resultStatusLabel(props.result.status, props.comparison));
const label = computed(() => resultName(props.result.id));
const needsAttention = computed(() =>
  ['failed', 'blocked', 'unverified', 'different'].includes(props.result.status)
);
const active = computed(() => ['running', 'verifying'].includes(props.result.status));
const tagSets = computed(() => {
  const { id, actual, expected } = props.result;
  if (id !== 'info.tags' || !Array.isArray(actual)) return;
  if (expected !== undefined && !Array.isArray(expected)) return;
  return { current: new Set(actual), target: new Set(expected ?? []) };
});
function tagChange(kind: string, tag: unknown) {
  const sets = tagSets.value;
  if (!sets) return;
  if (kind === 'current' && !sets.target.has(tag)) return 'added';
  if (kind === 'target' && !sets.current.has(tag)) return 'removed';
}
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function textTokens(text: string) {
  // Keep episode numbers and English words whole without splitting emoji or combining marks.
  const tokens: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    if (/^[a-zA-Z0-9]+$/.test(segment) && /^[a-zA-Z0-9]+$/.test(tokens.at(-1) ?? ''))
      tokens[tokens.length - 1] += segment;
    else tokens.push(segment);
  }
  return tokens;
}
const choice = computed(() =>
  props.result.id.startsWith('staff.') ||
  ['info.declaration', 'info.category', 'info.topic', 'publish.collection', 'publish.at', 'display.visibility'].includes(props.result.id)
);
const booleanField = computed(() =>
  typeof props.result.actual === 'boolean' || typeof props.result.expected === 'boolean'
);
const compact = computed(() => choice.value || booleanField.value);
const textDiff = computed(() => {
  if (choice.value) return;
  const { actual, expected } = props.result;
  if (typeof actual !== 'string' || typeof expected !== 'string' || actual === expected) return;
  const changes = diffArrays(textTokens(expected), textTokens(actual), { timeout: 50 }) ?? [
    { value: [expected], removed: true, added: false },
    { value: [actual], removed: false, added: true }
  ];
  return {
    target: changes
      .filter((part) => !part.added)
      .map((part) => ({
        text: part.value.join(''),
        changed: part.removed
      })),
    current: changes
      .filter((part) => !part.removed)
      .map((part) => ({
        text: part.value.join(''),
        changed: part.added
      }))
  };
});
function schedule(value: unknown, side: 'expected' | 'actual' = 'expected') {
  const { id, timing, actual } = props.result;
  const stamp = timing ? (value === true ? timing[side] : undefined) : id === 'publish.at' ? value : undefined;
  if (typeof stamp !== 'string') return;
  const display = scheduleDisplay(stamp, timing?.actual ?? actual);
  if (display) return { ...display, stamp };
}
function cropZoom(kind: string) {
  const zoom = props.result.cropZoom;
  if (!zoom || (zoom.expected === 1 && zoom.actual === 1)) return;
  return kind === 'target' ? zoom.expected : zoom.actual;
}
const values = computed(() => {
  const { id, actual, expected } = props.result;
  // Attachment names and workflow checkpoints are not comparable form values.
  if (
    (!/^(info|publish|display|rights|commercial|media|interaction|staff)\./.test(id) &&
      !/^videos\.\d+\.title$/.test(id) &&
      !isCoverPosition(id)) ||
    actual === undefined ||
    (expected === undefined && !props.comparison) ||
    (!props.result.timing &&
      props.result.cropZoom?.expected === props.result.cropZoom?.actual &&
      JSON.stringify(actual) === JSON.stringify(expected))
  )
    return [];
  const sets = tagSets.value;
  if (
    sets &&
    sets.current.size === sets.target.size &&
    [...sets.current].every((tag) => sets.target.has(tag))
  )
    return [];
  return [
    { kind: 'target', label: '本地配置', value: expected ?? '未配置', schedule: schedule(expected) },
    { kind: 'current', label: props.comparison ? '当前页面' : '页面读回', value: actual, schedule: schedule(actual, 'actual') }
  ] as const;
});
// The displayed labels for comments and danmaku describe disabling them.
function isChecked(value: boolean) {
  return ['interaction.comments', 'interaction.danmaku'].includes(props.result.id) ? !value : value;
}
const format = (value: unknown): string => {
  const display = schedule(value);
  if (display) return `${display.zone}  ${display.date} ${display.time}`;
  if (value === null) return '移除配置';
  if (isCoverPosition(props.result.id) && isPosition(value))
    return describeCrop(props.result.id, value, original?.value, props.result.cropZoom?.expected).label;
  if (Array.isArray(value)) return value.join('、') || '（空）';
  if (typeof value === 'string') return value || '（空）';
  return JSON.stringify(value) ?? '未知';
};
</script>

<template>
  <li class="result-row" :class="result.status">
    <div class="result-heading" @mouseleave="hideTooltip" @keydown.esc="hideTooltip">
      <span
        v-if="active"
        class="loading-spinner result-icon"
        role="img"
        :aria-label="statusLabel"
        :title="statusLabel"
      ></span>
      <svg
        v-else
        class="result-icon"
        viewBox="0 0 20 20"
        role="img"
        :aria-label="statusLabel"
        :title="statusLabel"
      >
        <path v-if="result.status === 'verified'" d="m4 10 4 4 8-8" />
        <template v-else-if="result.status === 'failed' || result.status === 'blocked'">
          <circle cx="10" cy="10" r="7" />
          <path v-if="result.status === 'failed'" d="m7 7 6 6m0-6-6 6" />
          <path v-else d="m5 15 10-10" />
        </template>
        <template v-else-if="needsAttention">
          <path d="M10 3 18 17H2Z" />
          <path d="M10 8v4m0 2v.5" />
        </template>
        <template v-else-if="result.status === 'skipped'">
          <path d="M3 10h12m-4-4 4 4-4 4m6-8v8" />
        </template>
        <template v-else>
          <circle cx="10" cy="10" r="7" />
          <path d="M10 6v4l3 2" />
        </template>
      </svg>
      <strong
        class="result-name"
        tabindex="0"
        :aria-describedby="tooltipTarget?.classList.contains('result-name') ? tooltipId : undefined"
        @mouseenter="showTooltip($event, label)"
        @focus="showTooltip($event, label)"
        @blur="hideTooltip"
        >{{ label }}</strong
      >
      <BooleanValue
        v-if="result.status === 'verified' && typeof result.expected === 'boolean'"
        :checked="isChecked(result.expected)"
      />
      <span
        v-if="result.status === 'verified' && result.expected !== undefined &&
          (typeof result.expected !== 'boolean' || schedule(result.expected))"
        class="result-summary-value"
        tabindex="0"
        :aria-describedby="
          tooltipTarget?.classList.contains('result-summary-value') ? tooltipId : undefined
        "
        @mouseenter="showTooltip($event, format(result.expected))"
        @focus="showTooltip($event, format(result.expected))"
        @blur="hideTooltip"
        >{{ format(result.expected) }}</span
      >
      <span
        v-else-if="result.status !== 'verified'"
        class="result-status"
        >{{ statusLabel }}</span
      >
      <div
        v-if="tooltipText"
        :id="tooltipId"
        ref="tooltip"
        class="result-tooltip"
        role="tooltip"
        popover="manual"
      >
        {{ tooltipText }}
      </div>
    </div>
    <div v-if="needsAttention || result.skipReason" class="result-details">
      <p v-if="!comparison || !values.length || result.status !== 'different'">{{ result.message }}</p>
      <dl v-if="values.length" class="result-comparison">
        <div
          v-for="item in values"
          :key="item.kind"
          class="comparison-block"
          :class="item.kind"
          :style="layout"
        >
          <dt :style="compact ? { margin: 0 } : { alignSelf: 'end' }">{{ item.label }}</dt>
          <CropPosition
            v-if="isCoverPosition(result.id) && isPosition(item.value)"
            :field="result.id"
            :position="item.value"
            :zoom="cropZoom(item.kind)"
          />
          <dd v-else-if="item.schedule || (booleanField && item.value !== null)" class="comparison-choice schedule-value">
            <BooleanValue v-if="booleanField" :checked="typeof item.value === 'boolean' ? isChecked(item.value) : null" />
            <time v-if="item.schedule" :datetime="item.schedule.stamp">
              <span style="color: #61666d; font-size: 11px">{{ item.schedule.zone }}</span>
              <span>{{ item.schedule.date }}</span>
              <span>{{ item.schedule.time }}</span>
            </time>
          </dd>
          <dd v-else-if="choice" class="comparison-choice">{{ format(item.value) }}</dd>
          <dd v-else-if="result.id === 'info.tags' && Array.isArray(item.value) && item.value.length" class="comparison-tags">
            <span
              v-for="(tag, index) in item.value"
              :key="index"
              class="comparison-tag"
              :class="tagChange(item.kind, tag)"
              :title="
                tagChange(item.kind, tag) === 'added'
                  ? `页面新增：${tag}`
                  : tagChange(item.kind, tag) === 'removed'
                    ? `页面删除：${tag}`
                    : undefined
              "
            >
              <span class="tag-label">{{ tag }}</span>
            </span>
          </dd>
          <dd
            v-else-if="textDiff && typeof item.value === 'string' && item.value.length"
            class="comparison-text"
          >
            <template
              v-for="(part, index) in textDiff[item.kind]"
              :key="index"
              ><del
                v-if="part.changed && item.kind === 'target'"
                class="comparison-text-removed"
                >{{ part.text }}</del
              ><ins v-else-if="part.changed" class="comparison-text-added">{{ part.text }}</ins
              ><span v-else>{{ part.text }}</span></template
            >
          </dd>
          <dd v-else class="comparison-text">
            <ins
              v-if="item.kind === 'current' && result.expected === undefined"
              class="comparison-text-added"
            >{{ format(item.value) }}</ins>
            <template v-else>{{ format(item.value) }}</template>
          </dd>
          <template v-if="item.value === '内容为转载' && result.source">
            <dt style="margin: 0">转载来源</dt>
            <dd class="comparison-source">{{ item.kind === 'target' ? result.source.expected : result.source.actual }}</dd>
          </template>
        </div>
      </dl>
    </div>
  </li>
</template>
