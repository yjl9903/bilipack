<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { parseSrt } from 'bilipack';
import type { SubtitleAttachment } from '../../../application/types';
import MediaMetadata from '../ui/MediaMetadata.vue';
import type { Track } from 'mediainfo.js';
import { inspectVideo } from '../../utils/inspect-video';
import { videoMetadata } from '../../utils/video-metadata';

const props = defineProps<{
  file: File;
  path: string;
  subtitle?: SubtitleAttachment;
}>();
const player = ref<HTMLVideoElement>();
const subtitleError = ref('');
const subtitleTracks = new WeakMap<HTMLVideoElement, TextTrack>();
watch(
  [player, () => props.subtitle?.source],
  ([video, source]) => {
    subtitleError.value = '';
    if (!video) return;
    const previous = subtitleTracks.get(video);
    if (previous) {
      // Disabled tracks expose a null cue list in browsers; clear while hidden.
      previous.mode = 'hidden';
      while (previous.cues?.length) previous.removeCue(previous.cues[0]);
      previous.mode = 'disabled';
    }
    if (source === undefined) return;
    try {
      const cues = parseSrt(source).map(
        (cue) => new VTTCue(cue.start / 1000, cue.end / 1000, cue.text)
      );
      const track = previous ?? video.addTextTrack('subtitles', 'Bilipack 字幕');
      subtitleTracks.set(video, track);
      for (const cue of cues) track.addCue(cue);
      track.mode = 'showing';
    } catch {
      subtitleError.value = '字幕预览暂不可用，请检查字幕格式或浏览器支持。';
    }
  },
  { flush: 'post' }
);
const url = ref('');
const duration = ref<number>();
const dimensions = ref<{ width: number; height: number }>();
const failed = ref(false);
const tracks = shallowRef<Track[]>();
const inspectionFailed = ref(false);
watch(
  () => props.file,
  async (file, _, onCleanup) => {
    const controller = new AbortController();
    const source = URL.createObjectURL(file);
    onCleanup(() => {
      controller.abort();
      URL.revokeObjectURL(source);
    });
    url.value = source;
    duration.value = undefined;
    dimensions.value = undefined;
    failed.value = false;
    tracks.value = undefined;
    inspectionFailed.value = false;
    try {
      const result = await inspectVideo(file, controller.signal);
      if (!controller.signal.aborted) tracks.value = result;
    } catch {
      if (!controller.signal.aborted) inspectionFailed.value = true;
    }
  },
  { immediate: true }
);
function readMetadata(event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  duration.value =
    Number.isFinite(video.duration) && video.duration >= 0 ? video.duration : undefined;
  dimensions.value =
    video.videoWidth && video.videoHeight
      ? { width: video.videoWidth, height: video.videoHeight }
      : undefined;
}
const metadata = computed(() =>
  videoMetadata(props.file, props.path, tracks.value ?? [], duration.value, dimensions.value)
);
</script>

<template>
  <div class="video-details">
    <video
      ref="player"
      :key="url"
      class="video-preview"
      :src="url"
      controls
      playsinline
      preload="metadata"
      @loadedmetadata="readMetadata"
      @durationchange="readMetadata"
      @resize="readMetadata"
      @error="failed = true"
    ></video>
    <p v-if="subtitleError" class="empty-state">{{ subtitleError }}</p>
    <p v-if="failed" class="hint">浏览器无法读取此视频进行预览，仍可查看本地文件信息。</p>
    <div :key="`metadata-${url}`" class="video-metadata">
      <MediaMetadata :items="metadata.summary" label="视频元信息" />
      <p v-if="inspectionFailed" class="hint">未能解析轨道详情，已保留可读取的基本信息。</p>
      <p v-else-if="!tracks" class="hint" role="status">正在读取本地轨道信息…</p>
      <details v-for="group in metadata.groups" :key="group.title">
        <summary>
          {{ group.title }}
          <span v-if="group.description">{{ group.description }}</span>
        </summary>
        <MediaMetadata :items="group.items" :label="group.title" />
      </details>
    </div>
  </div>
</template>
