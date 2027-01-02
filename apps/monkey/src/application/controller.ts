import { attachmentResult, recordAttachmentEdit } from './attachment-changes';
import type { AttachmentEdit } from '../workflow/attachments';
import { configHandle, writeLocal } from '../input/local';
import { captureFields, checkFields, type LocalChange } from './writeback';
import { previewSession, trackRunEdits, type EditHistory } from './run-edits';
import { isCoverCrop, patchConfig, parseConfig, ValidationError } from 'bilipack';
import {
  matchesContext,
  type CoverReadings,
  type PageAdapter,
  type PageContext
} from '../workflow/port';
import { pickDirectory } from '../input/picker';
import { indexFiles, requireFile } from '../input/files';
import { prepareCovers, releaseCovers } from '../input/cover';
import { prepare } from '../input/prepare';
import { checkPageConditions, countConflict } from './conditions';
import { plan } from '../workflow/plan';
import { run } from '../workflow/run';
import { compare } from '../workflow/compare';
import { summarize, executionStatus, presentAttachments } from './presentation';
import type { Prepared } from '../input/types';
import type { Result } from '../workflow/types';
import type { ViewState } from './types';
export function createController(adapter: PageAdapter) {
  let state: ViewState = {
    directoryName: null,
    visible: false,
    busy: false,
    raw: null,
    attachments: [],
    results: [],
    summary: ''
  };
  let prepared: Prepared | undefined,
    active: AbortController | undefined,
    bound: PageContext | undefined,
    reviewPage: PageContext | undefined,
    disposed = false;
  const listeners = new Set<(state: ViewState) => void>();
  let retryResults: readonly Result[] | undefined;
  let pendingPanelUpload: PageContext | undefined;
  let fileListRetry: PageContext | undefined;
  let positions: CoverReadings = {};
  let attachmentEdits: AttachmentEdit[] = [];
  const restorable = () =>
    state.local?.current.changes.filter(
      (change) =>
        change.before !== undefined &&
        !isCoverCrop(change.target.field) &&
        change.target.field !== 'rights.allow_recreation'
    ) ?? [];
  const publish = (patch: Partial<ViewState>) => {
    if (disposed) return;
    state = { ...state, ...patch };
    if (!state.busy && !state.comparison && state.local) {
      state.canWrite =
        !state.local.saving &&
        state.panelStatus !== 'interrupted' &&
        (!!reviewPage || restorable().length > 0);
    }
    listeners.forEach((f) => f(state));
  };
  const samePage = (a: PageContext, b: PageContext) => matchesContext(a, b) && b.count > 0;
  let handle: FileSystemFileHandle | undefined;
  type Baseline = ReturnType<typeof captureFields>['values'];
  let session:
    | {
        page: PageContext;
        baseline: Baseline;
        edits: EditHistory;
        undo?: { raw: string; baseline: Baseline; fields: LocalChange['target']['field'][] };
        stop: () => void;
      }
    | undefined;
  function resetLocal(keepAttachments = false) {
    session?.stop();
    session = undefined;
    positions = {};
    if (!keepAttachments) attachmentEdits = [];
    publish({
      local: undefined,
      canWrite: !!reviewPage && !state.busy,
      attachmentChanges: keepAttachments ? state.attachmentChanges : undefined
    });
  }
  function watchEdits(
    input: Prepared,
    page: PageContext,
    signal: AbortSignal,
    prior?: EditHistory
  ) {
    return trackRunEdits(
      adapter,
      input.config,
      page,
      signal,
      (current) => publish({ local: { direct: !!handle, current } }),
      prior
    );
  }
  function handover(input: Prepared, page: PageContext, edits: ReturnType<typeof trackRunEdits>) {
    edits.stop();
    const current = adapter.context();
    if (
      disposed ||
      !samePage(page, current) ||
      countConflict(input, current) ||
      !current.editor ||
      current.submissionWaiting
    )
      return false;
    const snapshot = captureFields(adapter, input.config, current, positions);
    const pageBinding = { ...current };
    const stopFields = adapter.observeFields(() => {
      if (session?.page === pageBinding) refreshLocal();
    });
    const stopAttachments = adapter.observeAttachments?.(
      {
        subtitles:
          current.count === 1 && adapter.capability('subtitles', undefined, current).available,
        cover: input.config.cover?.mode
      },
      (edit) => {
        if (session?.page !== pageBinding || !localPageValid(adapter.context())) return;
        attachmentEdits = recordAttachmentEdit(attachmentEdits, edit);
        if (edit.kind === 'cover') {
          positions = {};
          refreshLocal();
        }
        publish({ attachmentChanges: attachmentEdits.map(attachmentResult) });
      }
    );
    const stopCovers = input.config.cover
      ? adapter.observeCoverPositions?.(
          () => prepared?.covers ?? [],
          (readings) => {
            if (session?.page !== pageBinding || attachmentEdits.some((e) => e.kind === 'cover'))
              return;
            positions = readings;
            refreshLocal();
          }
        )
      : undefined;
    session = {
      page: pageBinding,
      baseline: new Map(),
      edits: edits.edits,
      stop() {
        stopFields();
        stopAttachments?.();
        stopCovers?.();
      }
    };
    publish({ local: { direct: !!handle, current: previewSession(adapter, snapshot, session) } });
    return true;
  }
  function localPageValid(page: PageContext) {
    return session && samePage(session.page, page) && page.editor && !page.submissionWaiting;
  }
  function invalidateLocal(page: PageContext) {
    const boundPage = session?.page;
    resetLocal();
    if (page.submissionWaiting && reviewPage) {
      reviewPage = undefined;
      retryResults = undefined;
      publish({
        canWrite: false,
        comparison: false,
        panelStatus: 'video-wait',
        summary: '正在等待视频上传完成。'
      });
      return;
    }
    if (
      !boundPage ||
      page.submissionWaiting ||
      !page.target ||
      page.identity !== boundPage.identity ||
      samePage(boundPage, page)
    )
      return;
    reviewPage = undefined;
    retryResults = undefined;
    const message =
      page.count < boundPage.count
        ? '视频或分 P 已移除'
        : page.count > boundPage.count
          ? '已新增分 P'
          : '视频、分 P 名称或顺序已变化';
    publish({
      panelStatus: 'interrupted',
      canWrite: false,
      summary: '请重新选择目录后比对。',
      attachmentChanges: [{ id: 'video', role: 'target', status: 'different', message }]
    });
  }
  function refreshLocal(message?: string) {
    const local = state.local;
    if (!session || !prepared || !local || local.saving || disposed) return;
    const page = adapter.context();
    if (!localPageValid(page)) return invalidateLocal(page);
    const current = previewSession(
      adapter,
      captureFields(adapter, prepared.config, page, positions),
      session
    );
    if (JSON.stringify(current) === JSON.stringify(local.current)) return;
    publish({
      local: {
        direct: !!handle,
        current,
        canUndo: !!session.undo,
        message,
        failed: !!message
      }
    });
  }
  async function persistLocal(fields?: string[]) {
    const local = state.local;
    if (
      disposed ||
      !prepared ||
      !session ||
      !local ||
      !handle ||
      local.saving ||
      (state.busy && state.panelStatus !== 'video-wait')
    )
      return;
    const binding = session;
    const undo = fields ? undefined : binding.undo;
    if (!fields && !undo) return;
    const targets = local.current.changes
      .map((c) => c.target)
      .filter((t) => fields?.includes(t.field));
    if (!targets.length && !undo) return;
    const affected = undo?.fields ?? targets.map((target) => target.field);
    const savedCrops = positions;
    const previous = { raw: prepared.raw, baseline: new Map(binding.baseline), fields: affected };
    const check = () => {
      if (disposed || session !== binding || !localPageValid(adapter.context()))
        throw new Error('稿件已变化，请重新导入。');
      if (targets.some((t) => isCoverCrop(t.field)) && positions !== savedCrops)
        throw new Error('封面构图已变化，请核对后重试。');
      checkFields(adapter, targets, positions);
    };
    publish({
      local: { ...local, saving: true, undoing: !!undo, message: undefined, failed: false }
    });
    let crops: Prepared['covers'] | undefined;
    try {
      check();
      const raw = undo?.raw ?? patchConfig(prepared.raw, targets);
      const config = parseConfig(raw);
      const cover = config.cover;
      const originals = prepared.covers;
      await writeLocal(handle, prepared.raw, raw, check, async () => {
        if (cover && affected.some(isCoverCrop)) {
          const files = new Map(
            originals.map(({ ratio, source }) => {
              const path =
                cover.mode === 'single'
                  ? cover.file
                  : ratio === '16:9'
                    ? cover.wide_file
                    : cover.standard_file;
              return [path, source.file] as const;
            })
          );
          crops = await prepareCovers(cover, files);
        }
      });
      if (session !== binding || disposed) return;
      const page = adapter.context();
      if (!localPageValid(page)) return invalidateLocal(page);
      if (crops) {
        releaseCovers(prepared.covers);
        prepared = { ...prepared, covers: crops };
        crops = undefined;
      }
      prepared = { ...prepared, raw, config };
      // Restore only saved fields. Other controls may have appeared since the save.
      binding.undo = undo ? undefined : previous;
      if (undo) {
        for (const field of affected) {
          const before = undo.baseline.get(field);
          if (before === undefined) binding.baseline.delete(field);
          else binding.baseline.set(field, before);
        }
      }
      for (const target of targets) {
        if (target.value === null) binding.baseline.delete(target.field);
        else binding.baseline.set(target.field, target.value);
      }
      publish({
        raw,
        attachments: presentAttachments(prepared),
        local: {
          direct: true,
          current: previewSession(
            adapter,
            captureFields(adapter, config, page, positions),
            binding
          ),
          canUndo: !!binding.undo,
          message: undo ? '已撤回本地写回' : '已写回本地'
        }
      });
    } catch (error) {
      if (session !== binding || disposed) return;
      const message =
        (error as Error).name === 'NotAllowedError'
          ? '未获得文件写入权限'
          : (error as Error).message;
      publish({ local: { ...local, saving: false, undoing: false, message, failed: true } });
      refreshLocal(message);
    } finally {
      if (crops) releaseCovers(crops);
    }
  }
  const execute = async (
    input: Prepared,
    page: PageContext,
    signal: AbortSignal,
    previous?: readonly Result[],
    restore?: ReadonlySet<string>
  ) => {
    const prior = session?.edits;
    const history = state.results;
    function merge(updated: Result[]) {
      if (!restore) return updated;
      const changes = new Map(updated.map((row) => [row.id, row]));
      const results = history.map((row) => {
        const next = changes.get(row.id);
        changes.delete(row.id);
        return next ?? row;
      });
      return [...results, ...changes.values()];
    }
    const priorPositions = positions;
    resetLocal(!!restore);
    if (restore) positions = priorPositions;
    publish({ panelStatus: 'executing' });
    adapter.assertContext(page);
    if (page.video === 'absent') {
      page.uploadCount = input.videos.length;
      pendingPanelUpload = { ...page };
    }
    const steps = plan(input, page, restore);
    const edits = watchEdits(input, page, signal, prior);
    const updated = await run(
      steps,
      {
        prepared: input,
        page,
        adapter,
        signal
      },
      (results, currentStep) => {
        const writing = currentStep?.phase === 'execute' || currentStep?.phase === 'repair';
        edits.flush(writing ? currentStep.id : undefined);
        const observing = currentStep?.phase === 'observe';
        if (observing && !session && !signal.aborted) handover(input, page, edits);
        publish({
          results: merge(results),
          currentStep,
          ...(observing
            ? {
                panelStatus: 'video-wait' as const,
                canWrite: false,
                summary: '表单操作已结束，可继续编辑；正在等待视频上传完成。'
              }
            : {})
        });
      },
      restore ? undefined : previous
    ).finally(edits.stop);
    const results = merge(updated);
    const currentPage = adapter.context();
    const interrupted = signal.aborted || !matchesContext(page, currentPage);
    // An empty page accepts intermediate counts during upload, never as a retry baseline.
    const conflict = !interrupted && countConflict(input, currentPage);
    if (conflict) {
      results.push({ id: 'videos', role: 'condition', status: 'blocked', message: conflict });
      resetLocal();
    } else if (!interrupted && !session) handover(input, page, edits);
    const retryWrite =
      !conflict &&
      !interrupted &&
      !currentPage.submissionWaiting &&
      samePage(page, currentPage) &&
      results.some((result) => ['failed', 'unverified', 'blocked'].includes(result.status));
    reviewPage = retryWrite ? { ...currentPage } : undefined;
    retryResults = retryWrite ? results : undefined;
    publish({
      results,
      ...(!session && { local: undefined }),
      canWrite: retryWrite,
      summary: conflict || summarize(results),
      panelStatus: interrupted ? 'interrupted' : executionStatus(results)
    });
  };
  const reportError = (error: unknown, signal: AbortSignal) => {
    const results =
      error instanceof ValidationError
        ? error.diagnostics.map((d) => ({
            id: d.field,
            role: 'condition' as const,
            status: 'blocked' as const,
            message: d.message
          }))
        : [
            {
              id: 'import',
              role: 'condition' as const,
              status: 'failed' as const,
              message: signal.aborted
                ? '页面已变化或实例已卸载，停止后续操作；保留现场'
                : (error as Error).message
            }
          ];
    publish({
      results,
      ...(!session && { local: undefined }),
      canWrite: false,
      summary: summarize(results),
      panelStatus:
        signal.aborted ||
        state.panelStatus === 'interrupted' ||
        (bound && !matchesContext(bound, adapter.context()))
          ? 'interrupted'
          : 'error'
    });
  };
  return {
    subscribe(listener: (state: ViewState) => void) {
      listeners.add(listener);
      listener(state);
      return () => {
        listeners.delete(listener);
      };
    },
    updatePage(page: PageContext) {
      if (fileListRetry && !matchesContext(fileListRetry, page)) fileListRetry = undefined;
      if (session && !localPageValid(page)) invalidateLocal(page);
      const panelVisible = page.target && (page.submissionWaiting || page.editor);
      const enteringEditor = panelVisible && !state.panelVisible;
      const ownUpload =
        !!pendingPanelUpload &&
        page.target &&
        page.identity === pendingPanelUpload.identity &&
        page.generation === pendingPanelUpload.generation;
      if (pendingPanelUpload && (!ownUpload || enteringEditor)) pendingPanelUpload = undefined;
      publish({
        visible: page.target,
        panelVisible,
        panelInitiallyExpanded: !panelVisible
          ? false
          : enteringEditor
            ? ownUpload
            : state.panelInitiallyExpanded
      });
      if (page.target && page.submissionWaiting) {
        reviewPage = undefined;
        retryResults = undefined;
        publish({
          local: undefined,
          canWrite: false,
          panelStatus: state.busy || !state.panelStatus ? 'video-wait' : state.panelStatus,
          summary: state.busy ? '正在等待视频上传完成。' : state.summary
        });
      }
      if (reviewPage && !samePage(reviewPage, page)) {
        reviewPage = undefined;
        retryResults = undefined;
        publish({
          canWrite: false,
          panelStatus: 'interrupted',
          summary: '页面或稿件已变化，请重新选择目录。'
        });
      }
      if (bound && active && !matchesContext(bound, page)) {
        if (state.directoryName !== null) publish({ panelStatus: 'interrupted' });
        active.abort(new Error('页面或稿件已变化，停止后续操作；保留此前已核验结果'));
      }
    },
    clearSelection() {
      // Clearing the local selection is not a stop action and never resets the native form.
      if (state.busy || state.local?.saving || disposed) return;
      fileListRetry = undefined;
      resetLocal();
      handle = undefined;
      if (prepared) releaseCovers(prepared.covers);
      prepared = undefined;
      reviewPage = undefined;
      retryResults = undefined;
      pendingPanelUpload = undefined;
      publish({
        canWrite: false,
        comparison: false,
        directoryName: null,
        panelStatus: undefined,
        raw: null,
        attachments: [],
        results: [],
        summary: ''
      });
    },
    async importDirectory(source?: (signal: AbortSignal) => Promise<File[] | null>) {
      if (state.busy || state.local?.saving || disposed || adapter.context().submissionWaiting)
        return;
      active = new AbortController();
      const signal = active.signal;
      bound = adapter.context();
      publish({
        busy: true,
        currentStep: { phase: source ? 'drop' : 'pick' }
      });
      try {
        const useFileList = !!fileListRetry && matchesContext(fileListRetry, bound);
        fileListRetry = undefined;
        const files = await (source ? source(signal) : pickDirectory(signal, useFileList));
        if (!files || signal.aborted) return;
        if (files === 'retry-with-files') {
          fileListRetry = bound;
          return;
        }
        resetLocal();
        handle = undefined;
        if (prepared) releaseCovers(prepared.covers);
        prepared = undefined;
        reviewPage = undefined;
        retryResults = undefined;
        publish({
          canWrite: false,
          comparison: bound.video !== 'absent',
          directoryName: files[0]?.webkitRelativePath.split('/')[0] || null,
          panelStatus: 'preparing',
          raw: null,
          attachments: [],
          results: [],
          summary: '',
          currentStep: { phase: 'read-config' }
        });
        const index = indexFiles(files);
        const configFile = requireFile(index, 'bilipack.toml', 'bilipack.toml');
        handle = configHandle(configFile);
        const raw = await configFile.text();
        publish({ raw });
        signal.throwIfAborted();
        adapter.assertContext(bound);
        publish({ currentStep: { phase: 'prepare' } });
        prepared = await prepare(raw, index, { requireVideo: bound.video === 'absent' });
        if (signal.aborted) {
          releaseCovers(prepared.covers);
          prepared = undefined;
          throw signal.reason;
        }
        try {
          checkPageConditions(prepared, bound, adapter);
        } catch (error) {
          releaseCovers(prepared.covers);
          prepared = undefined;
          throw error;
        }
        const attachments = presentAttachments(prepared);
        signal.throwIfAborted();
        adapter.assertContext(bound);
        publish({ attachments });
        if (bound.video !== 'absent') {
          publish({ panelStatus: 'comparing' });
          const edits = watchEdits(prepared, bound, signal);
          const results = await compare(
            { prepared, page: bound, adapter, signal },
            (results, currentStep) => {
              edits.flush();
              publish({ results, currentStep });
            }
          ).finally(edits.stop);
          signal.throwIfAborted();
          adapter.assertContext(bound);
          if (!samePage(bound, adapter.context())) {
            publish({ panelStatus: 'interrupted' });
            throw new Error('页面或稿件已变化，请重新选择目录');
          }
          if (!handover(prepared, bound, edits)) {
            const waiting = adapter.context().submissionWaiting;
            publish({
              results,
              local: undefined,
              canWrite: false,
              comparison: false,
              panelStatus: waiting ? 'video-wait' : 'interrupted',
              summary: waiting ? '正在等待视频上传完成。' : '表单已不可用，请重新选择目录。'
            });
            return;
          }
          reviewPage = { ...bound };
          publish({
            results,
            canWrite: true,
            panelStatus: 'awaiting-write',
            summary: '比对完成，请确认结果后点击「写入页面」。'
          });
        } else {
          await execute(prepared, bound, signal);
        }
      } catch (e) {
        reportError(e, signal);
      } finally {
        active = undefined;
        bound = undefined;
        publish({ busy: false, currentStep: undefined });
      }
    },
    saveLocal: (fields: string[]) => persistLocal(fields),
    undoLocal: () => persistLocal(),
    async writeConfiguration() {
      if (disposed || state.busy || state.local?.saving || !state.canWrite || !prepared) return;
      // Commit the last native edit even if the batched listener hasn't fired.
      if (session && (state.comparison || !restorable().length)) refreshLocal();
      let restore: Set<string> | undefined;
      if (!state.comparison && restorable().length) {
        const shown = new Set(restorable().map((c) => c.target.field));
        refreshLocal();
        restore = new Set(
          restorable()
            .map((c) => c.target.field)
            .filter((field) => shown.has(field))
        );
        if (!restore.size) return;
      }
      const page = restore ? session?.page : reviewPage;
      if (!page) return;
      active = new AbortController();
      const signal = active.signal;
      bound = { ...page };
      const previous = retryResults;
      publish({
        busy: true,
        canWrite: false,
        panelStatus: 'executing',
        currentStep: { phase: 'check-page' }
      });
      try {
        adapter.assertContext(bound);
        const current = adapter.context();
        if (!samePage(bound, current)) {
          publish({ panelStatus: 'interrupted' });
          throw new Error('页面或稿件已变化，请重新选择目录后比对');
        }
        reviewPage = undefined;
        checkPageConditions(prepared, current, adapter);
        publish({ comparison: false });
        await execute(prepared, bound, signal, previous, restore);
      } catch (error) {
        reportError(error, signal);
      } finally {
        active = undefined;
        bound = undefined;
        publish({ busy: false, currentStep: undefined });
      }
    },
    dispose() {
      disposed = true;
      session?.stop();
      session = undefined;
      handle = undefined;
      active?.abort();
      if (prepared) releaseCovers(prepared.covers);
      listeners.clear();
    }
  };
}
export type Controller = ReturnType<typeof createController>;
