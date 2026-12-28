import { it, expect } from 'vitest';
import { fieldTargets, patchConfig, parseConfig } from '../src/index';

it('patches only selected TOML values and retains comments, paths, CRLF and multiline prose', () => {
  const raw = [
    '# 输入',
    '[info]',
    "  'title' = 'old'  # title",
    'description = """',
    '[info]',
    'title = "example"',
    '"""',
    'tags = [',
    '  "a", # first',
    '  "b" # second',
    ']',
    '[[videos]]',
    'file = "dir/video.mp4"',
    'title = "old"',
    ''
  ].join('\r\n');
  const title = '新"标题"\\🎧';
  const updated = patchConfig(raw, [
    { field: 'info.title', value: title },
    { field: 'info.tags', value: ['#', 'x,y', 'z'] }
  ]);
  expect(updated).toBe(
    raw.replace("'old'", JSON.stringify(title)).replace('"a"', '"#"').replace('"b"', '"x,y", "z"')
  );
  const empty = patchConfig(updated, [
    { field: 'info.tags', value: [] },
    { field: 'info.description', value: '\n你好\n"""\n' }
  ]);
  expect(parseConfig(empty).info).toEqual({ title, description: '\n你好\n"""\n', tags: [] });
  expect(empty).toContain('# first');
  expect(empty).toContain('# second');
});

it.each([
  'info.title = "x"',
  'info = { title = "x" }',
  '[info]\ntitle = "x"',
  '[video]\nfile="v.mp4"'
])('supports existing and missing keys in %s', (raw) => {
  const updated = patchConfig(raw, [
    { field: 'info.title', value: '' },
    { field: 'info.description', value: 'hello\nworld' },
    { field: 'interaction.comments', value: false }
  ]);
  expect(parseConfig(updated)).toMatchObject({
    info: { title: '', description: 'hello\nworld' },
    interaction: { comments: false }
  });
});

it('rejects invalid combinations and validates related edits together', () => {
  const raw = '[info]\ndeclaration="内容无需标注"';
  expect(() => patchConfig(raw, [{ field: 'info.declaration', value: '内容为转载' }])).toThrow(
    '转载来源'
  );
  expect(
    parseConfig(
      patchConfig(raw, [
        { field: 'info.declaration', value: '内容为转载' },
        { field: 'info.source', value: 'https://example.com' }
      ])
    ).info?.declaration
  ).toBe('内容为转载');
});

it('updates independent crop positions and preserves comments and unrelated keys', () => {
  const raw = '[cover]\nfile = "one.jpg"\nwide_position = [25, 50] # keep\n[info]\ntitle = "old"';
  const result = patchConfig(raw, [
    { field: 'cover.wide_position', value: [25, 70.5] },
    { field: 'cover.standard_position', value: [90, 50] }
  ]);
  expect(result).toBe(
    raw.replace('[25, 50] # keep', '[25, 70.5] # keep\nstandard_position = [90, 50]')
  );
  expect(() => patchConfig(raw, [{ field: 'cover.wide_position', value: [200, 50] }])).toThrow();
  expect(() =>
    patchConfig('[cover]\nmode="dual"\nwide_file="a.jpg"\nstandard_file="b.jpg"', [
      { field: 'cover.standard_position', value: [25, -1] }
    ])
  ).toThrow();
});

it('removes only explicitly deactivated dependent keys, retaining other values and comments', () => {
  const raw = [
    'info = { source = "原链接", declaration = "内容为转载" }',
    '[publish]',
    'scheduled = true',
    'at = 2027-01-01T12:00:00+08:00 # 时间',
    'collection = "日记"',
    'collection_update_push = false',
    '# 尾注'
  ].join('\r\n');
  const text = patchConfig(raw, [
    { field: 'info.declaration', value: '内容无需标注' },
    { field: 'info.source', value: null },
    { field: 'publish.scheduled', value: false },
    { field: 'publish.at', value: null },
    { field: 'publish.collection', value: '' },
    { field: 'publish.collection_update_push', value: null }
  ]);
  expect(parseConfig(text)).toEqual({
    info: { declaration: '内容无需标注' },
    publish: { scheduled: false, collection: '' }
  });
  expect(text).toContain('# 时间\r\n');
  expect(text).toContain('# 尾注');
  expect(() => patchConfig(raw, [{ field: 'publish.at', value: null }])).toThrow();
});

it('removes trailing inline and dotted dependent keys without consuming adjacent settings', () => {
  for (const text of [
    'publish = {scheduled=true, at="2027-01-01T00:00:00Z"}',
    'publish.at=2027-01-01T00:00:00Z\npublish.scheduled=true'
  ]) {
    expect(
      parseConfig(
        patchConfig(text, [
          { field: 'publish.scheduled', value: false },
          { field: 'publish.at', value: null }
        ])
      ).publish
    ).toEqual({ scheduled: false });
  }
});

it('keeps recreation permission separate from display when writing and reading back', () => {
  const raw = '[display]\nwatermark = true # keep\n';
  const target = { field: 'rights.allow_recreation', value: false } as const;
  const updated = patchConfig(raw, [target]);
  expect(updated).toContain(raw);
  expect(updated).toContain('[rights]\nallow_recreation = false');
  const config = parseConfig(updated);
  expect(config.display).toEqual({ watermark: true });
  expect(fieldTargets(config)).toContainEqual(target);
});

it('adds only the selected zoom, retains comments and restores minimum fit', () => {
  const raw = '[cover]\nfile = "grid.jpg"\nwide_position = [31, 32.1] # keep\n';
  const updated = patchConfig(raw, [{ field: 'cover.wide_zoom', value: 2.580262 }]);
  expect(updated).toBe(raw + 'wide_zoom = 2.580262\n');
  expect(parseConfig(updated).cover).toMatchObject({
    wide_zoom: 2.580262,
    wide_position: [31, 32.1]
  });
  expect(patchConfig(updated, [{ field: 'cover.wide_zoom', value: 1 }])).toBe(
    raw + 'wide_zoom = 1\n'
  );
  for (const value of ['0.9', 'inf', 'nan', '"2"'])
    expect(() => parseConfig(raw + 'standard_zoom = ' + value)).toThrow();
});

it('patches zoom and pan independently for dual covers without changing paths', () => {
  const raw = '[cover]\nmode="dual"\nwide_file="a" # keep\nstandard_file="b"\nwide_zoom=2\n';
  const updated = patchConfig(raw, [
    { field: 'cover.standard_position', value: [24, 73.14] },
    { field: 'cover.standard_zoom', value: 1.7 }
  ]);
  expect(updated.startsWith(raw)).toBe(true);
  expect(parseConfig(updated).cover).toEqual({
    mode: 'dual',
    wide_file: 'a',
    standard_file: 'b',
    wide_zoom: 2,
    standard_position: [24, 73.14],
    standard_zoom: 1.7
  });
});
