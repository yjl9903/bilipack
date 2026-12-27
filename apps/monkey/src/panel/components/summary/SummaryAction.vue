<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  disabled: boolean;
  tip?: string;
  failure?: string;
}>();
defineEmits<{ click: [event: MouseEvent] }>();
const id = useId();
const hovered = ref(false);
const focused = ref(false);
const automatic = ref(false);
const text = computed(() => props.failure || props.tip);
const description = computed(() =>
  (hovered.value || focused.value || automatic.value) && text.value ? id : undefined
);

function dismiss() {
  automatic.value = false;
  hovered.value = false;
  focused.value = false;
}

watch(
  () => props.failure,
  (notice, _, onCleanup) => {
    automatic.value = !!notice;
    if (!notice) return;
    const timer = window.setTimeout(() => {
      automatic.value = false;
    }, 5000);
    onCleanup(() => window.clearTimeout(timer));
  },
  { immediate: true }
);

</script>

<template>
  <span
    class="write-action"
    :tabindex="disabled ? 0 : undefined"
    :aria-describedby="disabled ? description : undefined"
    @mouseenter="hovered = true"
    @mouseleave="hovered = false"
    @focusin="focused = !hovered"
    @focusout="focused = false"
    @keydown.esc="dismiss"
  >
    <button
      v-bind="$attrs"
      :disabled="disabled"
      :aria-describedby="disabled ? undefined : description"
      @click.stop="$emit('click', $event)"
    >
      <slot />
    </button>
    <span v-if="description" :id="id" class="write-tooltip" role="tooltip">{{ text }}</span>
  </span>
</template>
