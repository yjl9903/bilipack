import type { AttachmentEdit } from '../workflow/attachments';
import type { Result } from '../workflow/types';

export function recordAttachmentEdit(previous: readonly AttachmentEdit[], edit: AttachmentEdit) {
  const key = (value: AttachmentEdit) =>
    value.kind === 'cover' ? 'cover' : `subtitles.${value.language}`;
  const last = previous.find((item) => key(item) === key(edit));
  const others = previous.filter((item) => item !== last);
  if (last?.action === 'added') {
    if (edit.action === 'removed') return others;
    return [...others, { ...edit, action: 'added' } as const];
  }
  if (last?.action === 'removed' && edit.action === 'added')
    return [...others, { ...edit, action: 'replaced' } as const];
  return [...others, edit];
}

export function attachmentResult(edit: AttachmentEdit): Result {
  const action = { removed: '已删除', replaced: '已重新上传', added: '已新增', changed: '已更改' }[
    edit.action
  ];
  const subtitle = edit.kind === 'subtitle';
  return {
    id: subtitle ? `subtitles.${edit.language}` : 'cover',
    status: 'different',
    role: 'target',
    message: `页面${action}${subtitle ? '字幕' : '封面'}`
  };
}
