<script setup lang="ts">
import { computed, inject } from 'vue';
import type { CoverPositionField, Position } from 'bilipack';
import { describeCrop, originalCover } from '../../utils/crop-position';

const props = defineProps<{ field: CoverPositionField; position: Position; zoom?: number }>();
const original = inject(originalCover, undefined);
const image = computed(() => original?.(props.field));
const crop = computed(() => describeCrop(props.field, props.position, image.value, props.zoom));
const frame = computed(() => crop.value.rect);
</script>

<template>
  <dd class="crop-position" :title="crop.coordinates" style="align-self: start">
    {{ zoom === 1 ? '1× · ' : '' }}{{ crop.label }}
  </dd>
  <dd
    v-if="image && frame"
    style="grid-column: 2; grid-row: 1 / 3; justify-self: end; align-self: center; max-width: 100%"
  >
    <svg
      class="crop-diagram"
      :viewBox="`0 0 ${image.width} ${image.height}`"
      :width="Math.min(116, 72 * image.width / image.height)"
      style="display: block; max-width: 100%; height: auto; border-radius: 4px; background: #cbd5e1"
      role="img"
      :aria-label="`原图裁剪框，${crop.label}`"
    >
      <image :href="image.url" width="100%" height="100%" />
      <path
        fill="#081326" fill-opacity=".68" fill-rule="evenodd"
        :d="`M0 0H${image.width}V${image.height}H0Z M${frame.x} ${frame.y}h${frame.width}v${frame.height}h-${frame.width}Z`"
      />
      <svg v-bind="frame" viewBox="0 0 3 3" preserveAspectRatio="none" overflow="hidden">
        <path
          d="M1 0V3M2 0V3M0 1H3M0 2H3" stroke="white" stroke-opacity=".45"
          stroke-width=".75" vector-effect="non-scaling-stroke"
        />
        <rect width="3" height="3" fill="none" stroke="white" stroke-width="3" vector-effect="non-scaling-stroke" />
      </svg>
    </svg>
  </dd>
</template>
