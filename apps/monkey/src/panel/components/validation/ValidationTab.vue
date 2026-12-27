<script setup lang="ts">
import { computed } from 'vue';
import type { Result } from '../../../workflow/types';
import type { PanelResult } from '../../utils/results';
import ResultRow from '../ui/ResultRow.vue';

const props = defineProps<{ results: PanelResult[]; comparison?: boolean; live?: Result[] }>();
const visibleResults = computed(() => props.results.filter((result) => result.id !== 'editor.ready'));
</script>

<template>
  <section v-if="visibleResults.length" aria-live="polite">
    <h2>{{ live ? '实时校验' : '结果清单' }}</h2>
    <ul class="result-list">
      <ResultRow
        v-for="(result, index) in visibleResults"
        :key="result.role === 'condition' ? index : result.id"
        :result="result"
        :comparison="comparison || live?.some(row => row.id === result.id)"
      />
    </ul>
  </section>
  <p v-else class="empty-state">暂无校验结果。</p>
</template>
