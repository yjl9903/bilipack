<script setup lang="ts">
import { computed } from 'vue';
import { diffArrays } from 'diff';
import { patchConfig, type PatchTarget } from 'bilipack';
import { tomlLines } from '../../utils/highlight';
import CodePreview from '../ui/CodePreview.vue';

const props = defineProps<{ raw: string | null; pending: PatchTarget[] }>();

const split = (source: string) => source.replace(/\r?\n$/, '').split(/\r?\n/);
const diff = computed(() => {
  const { raw, pending } = props;
  if (raw === null || !pending.length) return;
  try {
    const next = patchConfig(raw, pending);
    const changes = diffArrays(split(raw), split(next), { timeout: 80 });
    if (!changes) throw new Error('配置过长，无法生成差异。');
    const local = tomlLines(raw);
    const page = tomlLines(next);
    let oldLine = 0;
    let newLine = 0;
    const rows = changes.flatMap(part =>
      part.value.map(() => {
        const tokens = part.removed ? local[oldLine] : page[newLine];
        if (!part.added) oldLine++;
        if (!part.removed) newLine++;
        return { tokens, kind: part.removed ? 'removed' : part.added ? 'added' : '' };
      })
    );
    return { rows };
  } catch (e) {
    return { error: (e as Error).message };
  }
});
</script>

<template>
  <div v-if="diff?.rows" class="code-preview config-diff" aria-label="本地配置与当前页面的差异">
    <pre class="shiki"><code><span
      v-for="({ kind, tokens }, index) in diff.rows"
      :key="index"
      class="line"
      :class="kind"
    ><span
      v-for="(token, i) in tokens"
      :key="i"
      :style="{ color: token.color }"
    >{{ token.content }}</span></span></code></pre>
  </div>
  <template v-else-if="raw !== null">
    <p v-if="diff?.error" role="alert">无法生成差异。{{ diff.error }}</p>
    <CodePreview :source="raw" />
  </template>
  <p v-else class="empty-state">暂无可预览的配置。</p>
</template>
