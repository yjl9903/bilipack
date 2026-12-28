<script setup lang="ts">
import { isCoverPosition } from 'bilipack';
import { localCaption, progressLabel, resultName } from '../../labels';
import { computed } from 'vue';
import type { LocalChange } from '../../../application/writeback';
import { displayFields, type PanelResult } from '../../utils/results';
import type { ViewState } from '../../../application/types';
import ResultRow from '../ui/ResultRow.vue';
import SummaryAction from './SummaryAction.vue';

const props = withDefaults(
  defineProps<{ state: ViewState; edits?: LocalChange[]; rows?: PanelResult[]; saveBlocked?: string }>(),
  { edits: () => [], rows: () => [] }
);
defineEmits<{ clear: []; write: []; save: [] }>();
const saveFailure = computed(() => props.state.local?.failed && !props.state.local.canUndo ? props.state.local.message : undefined);
const summary = computed(() => {
  const { local, panelStatus, comparison, summary } = props.state;
  if (panelStatus !== 'completed' && !comparison) return summary;
  const count = displayFields(props.edits.map(edit => edit.target.field)).length;
  if (count) return local?.direct ? `有 ${count} 项修改待写回` : `页面有 ${count} 项修改`;
  if (props.state.attachmentChanges?.length) return '页面附件已变化，本地文件未修改。';
  return comparison ? summary : '提交或保存前，请核对表单。';
});
const saveDisabledReason = computed(() => {
  const { local, busy, panelStatus } = props.state;
  if (local?.undoing) return '正在撤回上次写回';
  if (local?.saving) return '正在写回 bilipack.toml';
  if (busy && panelStatus !== 'video-wait') return '请等待当前操作完成';
  if (panelStatus === 'interrupted') return '页面或稿件已变化，请重新选择目录';
  if (!local) return '请先完成目录比对';
  if (!local.direct) return '浏览器仅提供了只读文件，无法写回 bilipack.toml。请重新选择目录并允许访问。';
  if (props.saveBlocked) return props.saveBlocked;
  if (!props.edits.length && props.state.attachmentChanges?.length) return '附件变化无法直接写回本地';
  if (!props.edits.length) return '暂无可写回的页面修改';
});
const saveTip = computed(() => {
  if (saveDisabledReason.value) return saveDisabledReason.value;
  const fields = displayFields(props.edits.map(edit => edit.target.field)).map(localCaption);
  const items =
    fields.length > 2 ? `${fields.slice(0, 2).join('、')}等 ${fields.length} 项` : fields.join('、');
  return `将${items}写回 bilipack.toml`;
});
// Only describe fields the controller can restore. The initial comparison
// always applies the full configuration, even if the form has since changed.
const restoreFields = computed(() =>
  props.edits
    .filter(({ before, target }) =>
      before !== undefined && !isCoverPosition(target.field) && target.field !== 'rights.allow_recreation'
    )
    .map(({ target }) => target.field)
);
const restoring = computed(() =>
  !props.state.comparison && (props.edits.length > 0 || !!props.state.attachmentChanges?.length) &&
  (props.state.panelStatus === 'completed' || restoreFields.value.length > 0)
);
const writeDisabledReason = computed(() => {
  if (props.state.local?.saving) return '正在写回 bilipack.toml';
  if (props.state.busy) return '请等待当前操作完成';
  if (props.state.canWrite) return undefined;
  if (props.state.panelStatus === 'completed')
    return restoring.value ? '当前修改不支持从本地还原' : '本次写入已完成，没有待写入项目';
  if (props.state.panelStatus === 'interrupted') return '页面或稿件已变化，请重新选择目录后再写入';
  const reasons = props.state.results
    .filter((result) => result.status === 'blocked' || result.status === 'failed')
    .map((result) => result.message);
  return [...new Set(reasons)].join('；') || props.state.summary || '尚未完成比对';
});
const writeTip = computed(() => {
  if (writeDisabledReason.value) return writeDisabledReason.value;
  if (restoring.value) return `按本地配置还原：${displayFields(restoreFields.value).map(resultName).join('、')}`;
});
</script>

<template>
  <p v-if="state.busy" class="progress-message" role="status">
    {{
      state.panelStatus === 'video-wait'
        ? state.summary
        : state.currentStep
          ? progressLabel(state.currentStep)
          : '正在准备…'
    }}
  </p>
  <p v-else class="summary-message" aria-live="polite">
    {{ summary || '导入后查看结果。' }}
  </p>
  <ul v-if="rows.length" class="result-list" aria-label="需关注的项目" aria-live="polite">
    <ResultRow
      v-for="(row, index) in rows"
      :key="row.role === 'condition' ? index : row.id"
      :result="row"
      comparison
    />
  </ul>
  <div class="summary-actions">
    <SummaryAction
      class="primary write-configuration"
      :disabled="!!writeDisabledReason"
      :tip="writeTip"
      @click="$emit('write')"
    >
      {{ restoring ? '还原页面' : '写入页面' }}
    </SummaryAction>
    <SummaryAction
      class="save-local"
      :disabled="!!saveDisabledReason"
      :tip="saveTip"
      :failure="saveFailure"
      @click="$event.isTrusted && $emit('save')"
    >
      {{ state.local?.undoing ? '撤回中…' : state.local?.saving ? '写回中…' : '写回本地' }}
    </SummaryAction>
    <button
      class="clear-selection"
      :disabled="state.busy || state.local?.saving"
      aria-label="去除目录选择"
      title="去除目录选择"
      @click="$emit('clear')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Z"
        />
        <path d="m10 11 5 5m0-5-5 5" />
      </svg>
      <span>取消选择</span>
    </button>
  </div>
</template>
