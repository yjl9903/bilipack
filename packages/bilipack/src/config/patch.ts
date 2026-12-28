import { parseTOML, type AST } from 'toml-eslint-parser';
import { parseConfig } from './parse';
import { fieldTargets, positionTargets, zoomField, type PatchTarget } from './types';

function keyOf(entry: AST.TOMLKeyValue) {
  return entry.key.keys.map((k) => (k.type === 'TOMLBare' ? k.name : k.value)).join('.');
}

function literal(value: PatchTarget['value'] | number) {
  if (Array.isArray(value) && typeof value[0] === 'number') return '[' + value.join(', ') + ']';
  return JSON.stringify(value).replaceAll('\u007f', '\\u007f');
}

function replaceValue(
  source: string,
  ast: AST.TOMLProgram,
  node: AST.TOMLContentNode,
  value: PatchTarget['value'],
  newline: string
) {
  const [start, end] = node.range;
  if (node.type === 'TOMLArray' && Array.isArray(value)) {
    // Keep separators and comments between tags, even when shrinking the array.
    const tokens = ast.tokens.filter((t) => t.range[0] > start && t.range[1] < end);
    let cursor = start + 1,
      result = '[',
      index = 0;
    for (const token of tokens) {
      result += source.slice(cursor, token.range[0]);
      if (token.value === ',') {
        if (index <= value.length) result += ',';
      } else {
        if (index < value.length) result += literal(value[index]);
        index++;
      }
      cursor = token.range[1];
    }
    if (value.length > index) {
      if (index && tokens.at(-1)?.value !== ',') result += ',';
      result += (index ? ' ' : '') + value.slice(index).map(literal).join(', ');
    }
    return result + source.slice(cursor, end);
  }
  if (
    node.type === 'TOMLValue' &&
    node.kind === 'string' &&
    node.multiline &&
    newline === '\n' &&
    typeof value === 'string'
  ) {
    const lines = value.split('\n').map((line) => literal(line).slice(1, -1));
    return '"""' + newline + lines.join(newline) + '"""';
  }
  return literal(value);
}

function patchField(source: string, { field, value }: PatchTarget) {
  const ast = parseTOML(source, { tomlVersion: '1.1' });
  const [group, key] = field.split('.');
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const root = ast.body[0].body;
  const table = root.find(
    (node): node is AST.TOMLTable => node.type === 'TOMLTable' && node.resolvedKey[0] === group
  );
  const top = root.filter((node): node is AST.TOMLKeyValue => node.type === 'TOMLKeyValue');
  const inline = top.find((entry) => keyOf(entry) === group)?.value;
  const container = table ?? (inline?.type === 'TOMLInlineTable' ? inline : undefined);
  const entry = (container?.body ?? top).find((item) => keyOf(item) === (container ? key : field));
  const splice = (start: number, end: number, text: string) =>
    source.slice(0, start) + text + source.slice(end);
  if (value === null) {
    if (!entry) return source;
    const [start, end] = entry.range;
    if (container?.type === 'TOMLInlineTable') {
      // Remove a separator, leaving inline comments and neighbouring keys intact.
      const next = ast.tokens.find((t) => t.range[0] >= end);
      if (next?.value === ',') return splice(start, next.range[1], '');
      const previous = ast.tokens.findLast((t) => t.range[1] <= start);
      return splice(previous?.value === ',' ? previous.range[0] : start, end, '');
    }
    const line = source.lastIndexOf('\n', start - 1) + 1;
    const suffix = source.slice(end).match(/^[ \t]*(?:\r?\n|$)/);
    return suffix ? splice(line, end + suffix[0].length, '') : splice(start, end, '');
  }
  if (entry) {
    const [start, end] = entry.value.range;
    return splice(start, end, replaceValue(source, ast, entry.value, value, newline));
  }
  const assignment = key + ' = ' + literal(value);
  if (container?.type === 'TOMLInlineTable') {
    const last = container.body.at(-1);
    const offset = last?.range[1] ?? container.range[0] + 1;
    return splice(offset, offset, (last ? ', ' : '') + assignment);
  }
  const dotted = top.findLast((item) => keyOf(item).startsWith(group + '.'));
  if (table || dotted) {
    const end = (table ?? dotted)!.range[1];
    const lineEnd = source.indexOf('\n', end);
    const at = lineEnd < 0 ? source.length : lineEnd;
    const offset = source[at - 1] === '\r' ? at - 1 : at;
    return splice(offset, offset, newline + (table ? '' : group + '.') + assignment);
  }
  return (
    source +
    (source.endsWith('\n') ? '' : newline) +
    newline +
    '[' +
    group +
    ']' +
    newline +
    assignment +
    newline
  );
}

/** Only form fields and cover crops can change. Always validate the combined result before returning it. */
export function patchConfig(source: string, changes: readonly PatchTarget[]): string {
  parseConfig(source);
  const updated = changes.reduce(patchField, source);
  const config = parseConfig(updated);
  const crops = positionTargets(config);
  const targets = [
    ...fieldTargets(config),
    ...crops,
    ...crops.map((t) => ({ field: zoomField(t.field), value: t.zoom }))
  ];
  for (const { field, value } of changes) {
    const updatedValue = targets.find((t) => t.field === field)?.value;
    if (
      value === null
        ? updatedValue !== undefined
        : JSON.stringify(updatedValue) !== JSON.stringify(value)
    )
      throw new Error(`${field} 无法无损写回，请手动编辑`);
  }
  return updated;
}
