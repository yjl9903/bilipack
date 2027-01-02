import { FieldReadbackError } from './port';
import { fieldTargets } from 'bilipack';
import type { Result, RunContext, Progress } from './types';

/** Read current values only. Attachment verification after a write is not evidence
 * that an existing attachment matches a newly selected local file. */
export async function compare(
  context: RunContext,
  onProgress: (results: Result[], currentStep: Progress) => void
): Promise<Result[]> {
  const { adapter, prepared, signal, page } = context;
  const members = prepared.config.staff ?? [];
  const targets = [
    ...fieldTargets(prepared.config).map((target) => ({
      id: target.field,
      capability: target,
      value: target.value,
      verify: () => adapter.verifyField(target, signal, page)
    })),
    ...members.map((member, index) => ({
      id: `staff.${member.mid}`,
      capability: { field: 'staff', value: index },
      value: member.role,
      verify: () => adapter.verifyStaff({ ...member, index }, signal, page)
    }))
  ];
  const fieldResults: Result[] = targets.map((target) => ({
    id: target.id,
    role: 'target',
    status: 'pending',
    expected: target.value,
    message: '等待比对'
  }));
  const results: Result[] = [
    ...(page.video !== 'absent'
      ? Array.from({ length: page.count }, (_, index) => ({
          id: page.count === 1 ? 'video.upload' : `videos.${index + 1}.upload`,
          role: 'condition' as const,
          status: 'skipped' as const,
          message: '页面已有视频，跳过视频上传'
        }))
      : []),
    ...fieldResults
  ];
  const assert = () => {
    signal.throwIfAborted();
    adapter.assertContext(page);
  };
  const notify = (currentStep: Progress) =>
    onProgress(
      results.map((r) => ({ ...r })),
      currentStep
    );
  for (const [index, target] of targets.entries()) {
    assert();
    const result = fieldResults[index];
    result.status = 'verifying';
    result.message = '正在读取当前值';
    notify({ phase: 'compare', id: target.id });
    const capability = adapter.capability(target.capability.field, target.capability.value);
    if (!capability.available) {
      Object.assign(result, {
        status: 'skipped',
        skipReason: 'unsupported',
        message: capability.reason ?? '当前页面不支持此字段'
      });
    } else {
      try {
        const evidence = await target.verify();
        assert();
        Object.assign(result, {
          status: evidence.matches
            ? 'verified'
            : evidence.actual === target.value ||
                (target.capability.field === 'staff' && evidence.actual === undefined)
              ? 'unverified'
              : 'different',
          actual: evidence.actual,
          message: evidence.matches
            ? '当前值与配置一致，尚未执行写入'
            : `${evidence.message}；尚未执行写入`
        });
      } catch (error) {
        assert();
        Object.assign(result, {
          status: 'unverified',
          ...(error instanceof FieldReadbackError && error.field === target.id
            ? { actual: error.actual }
            : {}),
          message: `暂无法比对：${(error as Error).message}`
        });
      }
    }
    notify({ phase: 'compare', id: target.id });
  }
  for (const video of prepared.videos) {
    if (video.title === undefined) continue;
    assert();
    const id = `videos.${video.part}.title`;
    const capability = adapter.capability('videos.title');
    const result: Result = {
      id,
      role: 'target',
      status: 'unverified',
      expected: video.title,
      message: '尚未执行写入'
    };
    if (!capability.available)
      Object.assign(result, {
        status: 'skipped',
        skipReason: 'unsupported',
        message: capability.reason
      });
    else
      try {
        const actual = adapter.readVideo(video.part).title;
        Object.assign(result, {
          actual,
          status: actual === video.title ? 'verified' : 'different',
          message: '已比对分 P 名称，尚未执行写入'
        });
      } catch (error) {
        result.message = `暂无法比对：${(error as Error).message}`;
      }
    assert();
    results.push(result);
    notify({ phase: 'compare', id });
  }
  for (const attachment of [
    ...prepared.covers.map((cover) => ({
      id: `cover.${cover.ratio}`,
      field: 'cover',
      expected: cover.source.file.name,
      value: prepared.config.cover
    })),
    ...prepared.subtitles.map((subtitle) => ({
      id:
        page.count > 1
          ? `subtitles.P${subtitle.part}.${subtitle.language}`
          : `subtitles.${subtitle.language}`,
      field: page.count > 1 ? 'subtitles.parts' : 'subtitles',
      expected: subtitle.file.name,
      value: subtitle.language
    }))
  ]) {
    assert();
    const capability = adapter.capability(attachment.field, attachment.value);
    results.push({
      id: attachment.id,
      role: 'target',
      expected: attachment.expected,
      status: capability.available ? 'unverified' : 'skipped',
      ...(!capability.available ? { skipReason: 'unsupported' as const } : {}),
      message: capability.available
        ? '尚未写入；无法仅凭当前页面确认本地附件与现有附件一致，写入后再核验'
        : (capability.reason ?? '当前页面不支持此附件')
    });
  }
  assert();
  notify({ phase: 'compared' });
  return results;
}
