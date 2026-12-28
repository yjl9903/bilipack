import type { Capability, Evidence, StaffTarget } from '../workflow/port';
import { one, unique, visible } from './controls';
import { captureDialogScroll } from './dialog';
import { click, waitFor, writeText, type Operation } from './operation';
import { selectors } from './selectors';

interface Candidate {
  name: string;
  midLabel: string;
}

// The native select binds by nickname. Reject ambiguous names even with a unique MID.
export function staffCandidate<T extends Candidate>(options: T[], mid: number): T | undefined {
  const found = options.filter((option) => option.midLabel === `(${mid})`);
  if (!found.length) return;
  const [candidate] = found;
  if (
    found.length !== 1 ||
    !candidate.name ||
    options.filter((o) => o.name === candidate.name).length !== 1
  )
    throw new Error(`MID ${mid} 的搜索结果不唯一，未选择参与者`);
  return candidate;
}

export function staffEvidence(
  { mid, role, index }: StaffTarget,
  selected: Candidate[],
  nickname: string,
  actual: string
): Evidence {
  if (
    !actual ||
    !nickname ||
    selected.length !== 1 ||
    selected[0].name !== nickname ||
    !/^\([1-9]\d*\)$/.test(selected[0].midLabel)
  )
    return { matches: false, message: '参与者身份或职能无法确认，请手动核对' };
  const sameUser = !!staffCandidate(selected, mid);
  const matches = sameUser && actual === role;
  return {
    matches,
    actual: sameUser ? actual : `${nickname} ${selected[0].midLabel} · ${actual}`,
    message: matches
      ? '参与者顺序、MID 和职能读回一致，仍需自行投稿'
      : `第 ${index + 1} 位参与者或职能不同，保留已有成员，请手动调整`
  };
}

function candidates(root: Element, selected = false) {
  // The closed dropdown keeps the selected option in the DOM, including its numeric MID.
  const options = root.querySelectorAll(
    '.search-user-wrp.bcc-option' + (selected ? '.selected' : '')
  );
  return Array.from(options)
    .filter((el) => selected || visible(el))
    .map((el) => {
      const parts = el.querySelectorAll('.username > div');
      if (parts.length !== 2) throw new Error('无法识别联合投稿候选账号');
      return { el, name: parts[0].textContent!.trim(), midLabel: parts[1].textContent!.trim() };
    });
}

export function createStaff(doc: Document, expand: (operation: Operation) => Promise<void>) {
  const selector = `${selectors.form} .staff`;
  const rowSelector = '.staff-list-item:not(.staff-list-header)';
  const root = () => one(Array.from(doc.querySelectorAll(selector)).filter(visible), '联合投稿');
  const rows = () => Array.from(root().querySelectorAll(rowSelector)).filter(visible);
  const dialogs = () => Array.from(root().querySelectorAll('.bcc-dialog')).filter(visible);

  function capability(index: number): Capability {
    const section = doc.querySelector(selector);
    // More settings keeps its controls mounted even while collapsed.
    if (!section)
      return { available: false, reason: '当前页面未提供联合投稿，请检查分区和账号权限' };
    const add = section.querySelector('.staff-add');
    if (section.querySelectorAll(rowSelector)[index]) return { available: true };
    if (!add || add.classList.contains('staff-add-disabled'))
      return {
        available: false,
        reason:
          section.querySelector('.no-staff-tip, .vuht-wrapper')?.textContent?.trim() ||
          '当前页面不允许添加联合投稿参与者，请检查账号权限和剩余次数'
      };
    return { available: true };
  }

  async function withDialog<T>(
    trigger: Element,
    operation: Operation,
    action: (dialog: Element) => Promise<T>
  ): Promise<T> {
    if (dialogs().length) throw new Error('已有联合投稿弹窗，请关闭后重试');
    const restoreScroll = captureDialogScroll(doc);
    click(trigger, operation);
    let dialog: Element | undefined;
    try {
      dialog = await waitFor(() => {
        const current = dialogs();
        if (!current.length) return;
        const modal = one(current, '联合投稿弹窗');
        if (!modal.querySelector('.staff-edit'))
          throw new Error(
            modal.querySelector('.modal-content')?.textContent?.trim() || '请手动检查联合投稿提示'
          );
        return modal;
      }, operation);
      return await action(dialog);
    } finally {
      operation.check();
      if (dialog?.isConnected && visible(dialog) && dialogs().length === 1)
        click(unique(dialog, '.bcc-dialog__close'), operation);
      if (dialogs().every((el) => el === dialog)) await restoreScroll(operation);
    }
  }

  const roleInput = (dialog: Element) =>
    unique<HTMLInputElement>(dialog, '.staff-edit input[placeholder="选择职能"]');
  const upInput = (dialog: Element) =>
    unique<HTMLInputElement>(dialog, '.staff-edit input[placeholder="选择UP主"]');

  async function apply(target: StaffTarget, operation: Operation) {
    await expand(operation);
    const { mid, role, index } = target;
    const before = rows();
    // An occupied position is checked by verify. Never replace or remove another user.
    if (before[index]) return;
    if (before.length !== index) throw new Error('联合投稿参与者顺序已变化，请重新比对');
    const add = unique(root(), '.staff-add');
    if (add.classList.contains('staff-add-disabled'))
      throw new Error(
        add.parentElement?.querySelector('.vuht-wrapper')?.textContent?.trim() ||
          '当前页面已禁用添加参与者'
      );
    await withDialog(add, operation, async (dialog) => {
      const field = roleInput(dialog);
      click(field, operation);
      const list = field.closest('.bcc-select')!;
      const options = await waitFor(() => {
        const items = Array.from(list.querySelectorAll('.bcc-option')).filter(visible);
        return items.length ? items : undefined;
      }, operation);
      click(
        one(
          options.filter((el) => el.textContent?.trim() === role),
          `联合投稿职能「${role}」`
        ),
        operation
      );
      await waitFor(() => field.value === role || undefined, operation);
      const up = upInput(dialog);
      click(up, operation);
      const search = await waitFor(() => {
        const input = unique<HTMLInputElement>(dialog, '.staff-edit input.bcc-search-input');
        return visible(input) ? input : undefined;
      }, operation);
      writeText(search, String(mid), operation);
      let searching = false;
      const candidate = await waitFor(
        () => {
          if (search.value !== String(mid)) throw new Error('参与者搜索内容已变化');
          // The empty state is also displayed during the initial search debounce.
          const hint = dialog.querySelector('.search-user-wrp.searching');
          if (hint) {
            if (hint.textContent?.includes('搜索用户中')) searching = true;
            else if (searching && hint.textContent?.includes('没有搜到用户'))
              throw new Error(`没有找到 MID ${mid} 的参与者`);
            return;
          }
          const options = candidates(dialog);
          if (!options.length) return;
          const match = staffCandidate(options, mid);
          if (!match) throw new Error(`没有找到 MID ${mid} 的参与者`);
          return match;
        },
        operation,
        10_000
      );
      click(candidate.el, operation);
      await waitFor(() => up.value === candidate.name || undefined, operation);
      const selected = candidates(dialog, true);
      if (
        selected.length !== 1 ||
        staffCandidate(selected, mid)?.name !== candidate.name ||
        field.value !== role ||
        dialogs().length !== 1
      )
        throw new Error('联合投稿账号或职能无法确认，已取消添加');
      const current = rows();
      if (current.length !== index || before.some((el, i) => current[i] !== el))
        throw new Error('联合投稿参与者已变化，请重新比对');
      const confirm = unique(dialog, '.staff-bottom button');
      if (confirm.textContent?.trim() !== '确定') throw new Error('无法定位参与者局部确认按钮');
      click(confirm, operation);
      await waitFor(() => {
        const warning = dialogs().find((el) => el !== dialog);
        if (warning)
          throw new Error(
            warning.querySelector('.modal-content')?.textContent?.trim() || '请检查联合投稿提示'
          );
        return (!visible(dialog) && rows().length === index + 1) || undefined;
      }, operation);
    });
  }

  async function verify(target: StaffTarget, operation: Operation): Promise<Evidence> {
    await expand(operation);
    const { index } = target;
    const row = rows()[index];
    if (!row)
      return { matches: false, actual: '未添加', message: `第 ${index + 1} 位参与者尚未添加` };
    const edit = unique(row, '.operate .edit');
    if (
      edit.classList.contains('handle-disable') ||
      row.querySelector('.operate .del')?.textContent?.trim() === '恢复'
    )
      return { matches: false, message: '参与者不可编辑或待删除，请手动核对' };
    return withDialog(edit, operation, async (dialog) => {
      if (!dialog.querySelector('.search-user-wrp.bcc-option'))
        return { matches: false, message: '编辑弹窗未提供参与者 MID，请手动核对' };
      const selected = await waitFor(() => {
        const items = candidates(dialog, true);
        return items.length ? items : undefined;
      }, operation);
      if (rows()[index] !== row) return { matches: false, message: '参与者顺序已变化，请重新比对' };
      return staffEvidence(target, selected, upInput(dialog).value, roleInput(dialog).value);
    });
  }
  return { capability, apply, verify };
}
