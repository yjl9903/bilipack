<script setup lang="ts">
import { computed } from 'vue';
import type { CoverAttachment } from '../../../application/types';
import type { CoverSource } from '../../../input/types';
import { resultName } from '../../labels';
import { formatSize, aspectRatio } from '../../utils/media-metadata';
import MediaMetadata from '../ui/MediaMetadata.vue';

const props = defineProps<{ files: CoverAttachment[] }>();
const covers = computed(() =>
  [...props.files].sort(
    (a, b) => Number(b.cover.ratio === '4:3') - Number(a.cover.ratio === '4:3')
  )
);
const singleSource = computed(
  () => covers.value.find((file) => file.cover.source.mode === 'single')?.cover.source
);
function framing({ cover: { ratio, source } }: CoverAttachment) {
  const [horizontal, vertical] = source.position;
  const zoom = source.zoom ?? 1;
  const dual = source.mode === 'dual';
  const aspect = ratio === '4:3' ? 4 / 3 : 16 / 9;
  const uncropped = dual && zoom === 1 && Math.abs(source.width - source.height * aspect) <= 1;
  const offset = uncropped ? '无偏移（不裁剪）' : `水平 ${horizontal}% · 垂直 ${vertical}%`;
  return {
    label: dual ? '偏移' : `${ratio} 偏移`,
    value: zoom === 1 ? offset : `${Number(zoom.toFixed(3))}× · ${offset}`
  };
}
const singlePositions = computed(() => covers.value.map(framing));
const title = (file: CoverAttachment) => resultName(`cover.${file.cover.ratio}`);
function metadata(source: CoverSource, positions: { label: string; value: string }[]) {
  const { file, width, height } = source;
  return [
    { label: '文件名', value: file.name, truncate: true },
    { label: '文件大小', value: formatSize(file.size) },
    { label: '文件格式', value: file.name.split('.').at(-1)?.toUpperCase() || '未知' },
    { label: '媒体类型', value: file.type || '未知' },
    { label: '图片尺寸', value: `${width} × ${height}` },
    { label: '画面比例', value: aspectRatio(width, height) },
    ...positions,
    {
      label: '修改时间',
      value: new Date(file.lastModified).toLocaleString('zh-CN', { hour12: false })
    }
  ];
}
</script>

<template>
  <div class="cover-previews">
    <figure v-for="(file, index) in covers" :key="index">
      <h2 class="cover-preview-title">{{ title(file) }}</h2>
      <img :src="file.url" :alt="title(file)" />
      <MediaMetadata
        v-if="file.cover.source.mode === 'dual'"
        :items="metadata(file.cover.source, [framing(file)])"
        :label="`${title(file)}元信息`"
      />
    </figure>
    <MediaMetadata
      v-if="singleSource"
      :items="metadata(singleSource, singlePositions)"
      label="原始封面图片元信息"
    />
  </div>
</template>
