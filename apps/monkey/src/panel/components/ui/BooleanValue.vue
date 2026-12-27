<script setup lang="ts">
defineProps<{ checked: boolean | null }>();
</script>

<template>
  <svg
    class="boolean-value"
    :class="{ checked }"
    :style="checked === null ? { color: 'var(--bilipack-muted)' } : undefined"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    role="img"
    :aria-label="checked === null ? '未配置' : checked ? '已勾选' : '未勾选'"
  >
    <title v-if="checked === null">未配置</title>
    <circle cx="8" cy="8" r="8" fill="currentColor" />
    <path
      :d="checked === null ? 'M4.5 8h7' : checked ? 'M4.3 8.2 6.8 10.7 11.8 5.5' : 'M5.4 5.4 10.6 10.6 M10.6 5.4 5.4 10.6'"
      fill="none"
      stroke="white"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
