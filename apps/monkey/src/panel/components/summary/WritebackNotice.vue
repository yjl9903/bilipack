<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { LocalState } from '../../../application/writeback';

const props = defineProps<{ local: LocalState; busy?: boolean }>();
const emit = defineEmits<{ undo: [] }>();
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘Z' : 'Ctrl+Z';
const notice = ref<HTMLElement>();
const hovered = ref(false);
const focused = ref(false);
const showing = ref(false);
const message = computed(() => {
  const { local } = props;
  if (local.saving || (local.failed && !local.canUndo)) return;
  return local.message || (local.canUndo ? '已写回本地' : undefined);
});

function undoKey(event: KeyboardEvent) {
  if (
    !event.isTrusted ||
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.shiftKey ||
    event.altKey ||
    event.ctrlKey === event.metaKey ||
    event.key.toLowerCase() !== 'z'
  )
    return;
  if (!notice.value?.getClientRects().length || notice.value.closest('[inert]')) return;
  if (
    event
      .composedPath()
      .some(
        (node) =>
          node instanceof HTMLElement &&
          (node.isContentEditable || node.matches('input, textarea, select, [role="textbox"]'))
      )
  )
    return;
  event.preventDefault();
  emit('undo');
}

watch(
  message,
  (value) => {
    showing.value = !!value;
    hovered.value = focused.value = false;
  },
  { immediate: true }
);

watch(
  () => [message.value, showing.value, hovered.value, focused.value, props.busy],
  (_, __, onCleanup) => {
    if (!showing.value) return;
    if (props.local.canUndo && !props.busy) window.addEventListener('keydown', undoKey);
    const timer =
      !hovered.value && !focused.value
        ? window.setTimeout(
            () => {
              showing.value = false;
            },
            props.local.canUndo ? 15000 : 4000
          )
        : undefined;
    onCleanup(() => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', undoKey);
    });
  },
  { immediate: true }
);
</script>

<template>
  <div v-if="showing" class="writeback-anchor">
    <div
      ref="notice"
      class="writeback-notice"
      :class="{ failed: local.failed }"
      @mouseenter="hovered = true"
      @mouseleave="hovered = false"
      @focusin="focused = true"
      @focusout="focused = false"
      @keydown.esc="showing = false"
    >
      <svg v-if="!local.failed" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
        <circle cx="8" cy="8" r="8" fill="currentColor" />
        <path d="m4.5 8 2.3 2.3 4.7-4.7" fill="none" stroke="white" stroke-width="1.6" />
      </svg>
      <span role="status">{{ message }}</span>
      <button
        v-if="local.canUndo && !busy"
        type="button"
        aria-label="撤回上次本地写回"
        aria-keyshortcuts="Meta+Z Control+Z"
        @click.stop="$event.isTrusted && emit('undo')"
      >
        撤回 <kbd>{{ shortcut }}</kbd>
      </button>
    </div>
  </div>
</template>
