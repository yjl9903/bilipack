import { z } from 'zod';

import { normalizePath } from '../paths';
import { validCalendarDate } from './dates';

const string = z.string({ error: '必须是 string' });
const boolean = z.boolean({ error: '必须是 boolean' });
const section = <S extends z.ZodRawShape>(shape: S) =>
  z.strictObject(shape, { error: '必须是配置区块' });

/** 相对于 bilipack.toml 所在目录的附件路径，引用文件必须位于视频包内。 */
const path = z.string({ error: '必须是文件相对路径' }).transform((value, ctx) => {
  try {
    return normalizePath(value);
  } catch (error) {
    ctx.addIssue({
      code: 'custom',
      message: (error as Error).message,
      params: { diagnosticCode: 'path' }
    });
    return z.NEVER;
  }
});

/** 裁剪框在单轴可移动范围内的位置百分比，范围为 0..100。 */
const coordinate = z
  .number({ error: '必须是两个 0..100 的数值' })
  .min(0, '必须是两个 0..100 的数值')
  .max(100, '必须是两个 0..100 的数值');

/**
 * [水平百分比, 垂直百分比]：左上为 [0, 0]，居中为 [50, 50]，右下为 [100, 100]。
 * 位置作用于缩放后的裁剪框；某轴没有裁剪余量时，该轴位置不产生作用。
 */
export const positionSchema = z.tuple([coordinate, coordinate], {
  error: '必须是两个 0..100 的数值'
});

const category = z.enum(
  [
    '影视',
    '娱乐',
    '音乐',
    '舞蹈',
    '动画',
    '绘画',
    '鬼畜',
    '游戏',
    '资讯',
    '知识',
    '人工智能',
    '科技数码',
    '汽车',
    '时尚美妆',
    '家装房产',
    '户外潮流',
    '健身',
    '体育运动',
    '手工',
    '美食',
    '小剧场',
    '旅游出行',
    '三农',
    '动物',
    '亲子',
    '健康',
    '情感',
    'vlog',
    '生活兴趣',
    '生活经验'
  ],
  { error: '不支持的分区，请填写投稿页上的完整分区名称' }
);

const tags = z
  .array(z.string({ error: '必须是字符串数组' }), { error: '必须是字符串数组' })
  .refine((value) => new Set(value).size === value.length, '不能包含重复标签');

// TomlDate.toISOString preserves the original offset and local/offset distinction.
const date = z.preprocess(
  (value) => (value instanceof Date ? value.toISOString() : value),
  z
    .string({ error: '必须是包含时区的日期时间' })
    .refine(
      (text) =>
        /^\d{4}-\d{2}-\d{2}[Tt ](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:[Zz]|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
          text
        ) &&
        Number.isFinite(Date.parse(text)) &&
        validCalendarDate(text),
      '必须是包含时区的日期时间'
    )
);

const zoom = z.number({ error: '缩放倍数必须为数值' }).min(1, '缩放倍数不能小于 1');

const cover = section({
  /** 单图 single 使用同一原图适配两种比例；双图 dual 使用独立文件。省略时默认 single。 */
  mode: z.enum(['single', 'dual'], { error: '只支持 single 或 dual' }).default('single'),
  /** 单图模式必填的封面原图路径，不能与双图文件字段混用。 */
  file: path.optional(),
  /** 双图模式必填的个人空间封面（16:9）路径，独立应用于该比例。 */
  wide_file: path.optional(),
  /** 双图模式必填的首页推荐封面（4:3）路径，独立应用于该比例。 */
  standard_file: path.optional(),
  /** 个人空间封面（16:9）裁剪位置，省略时默认 [50, 50] 居中。 */
  wide_position: positionSchema.optional(),
  /** 首页推荐封面（4:3）裁剪位置，省略时默认 [50, 50] 居中。 */
  standard_position: positionSchema.optional(),
  /** 16:9 相对最小适配尺寸的放大倍数，省略时为 1。 */
  wide_zoom: zoom.optional(),
  /** 4:3 相对最小适配尺寸的放大倍数，省略时为 1。 */
  standard_zoom: zoom.optional()
}).transform((value, ctx) => {
  if (value.mode === 'single') {
    if (!value.file)
      ctx.addIssue({ code: 'custom', path: ['file'], message: '单图模式必须指定文件' });
    if ('wide_file' in value || 'standard_file' in value)
      ctx.addIssue({ code: 'custom', message: '单图与双图字段不能混用' });
    if (!value.file) return z.NEVER;
    return {
      mode: value.mode,
      file: value.file,
      ...(value.wide_zoom !== undefined && { wide_zoom: value.wide_zoom }),
      ...(value.standard_zoom !== undefined && { standard_zoom: value.standard_zoom }),
      wide_position: value.wide_position ?? positionSchema.parse([50, 50]),
      standard_position: value.standard_position ?? positionSchema.parse([50, 50])
    };
  }
  if (!value.wide_file || !value.standard_file)
    ctx.addIssue({ code: 'custom', message: '双图模式必须提供两张封面' });
  if ('file' in value) ctx.addIssue({ code: 'custom', message: '单图与双图字段不能混用' });
  if (!value.wide_file || !value.standard_file) return z.NEVER;
  const { file: _, ...dual } = value;
  return {
    ...dual,
    mode: value.mode,
    wide_file: value.wide_file,
    standard_file: value.standard_file
  };
});

const staffRole = z.enum(
  [
    '参演',
    '策划',
    '设计',
    '配音',
    '后期',
    '调音',
    '剪辑',
    '视频制作',
    '填词',
    '作词',
    '作曲',
    '编曲',
    '演唱',
    '混音',
    '曲绘',
    '调教',
    '合剪',
    '导演',
    '编剧',
    '主演',
    '封面设计',
    '文案',
    '合舞',
    '舞者',
    '摄影',
    '字幕',
    '渲染',
    '模型',
    '动作',
    '调校',
    '演奏',
    '母带',
    '手工制作',
    '研发',
    '编舞'
  ],
  { error: '请填写联合投稿菜单中的完整职能名称，例如「字幕」或「剪辑」' }
);

const staff = z
  .array(
    section({
      mid: z.int({ error: '参与者 MID 必须是安全整数' }).positive('参与者 MID 必须为正数'),
      role: staffRole
    }),
    { error: '必须使用 [[staff]] 数组' }
  )
  .max(10, '联合投稿最多添加 10 名参与者')
  .superRefine((members, ctx) => {
    const seen = new Set<number>();
    members.forEach(({ mid }, index) => {
      if (seen.has(mid))
        ctx.addIssue({ code: 'custom', path: [index, 'mid'], message: '参与者 MID 重复' });
      seen.add(mid);
    });
  });

const subtitles = z
  .array(
    section({
      /** 该份字幕文件相对于配置文件的路径，首版使用 SRT。 */
      file: path,
      /** 所属 P，从 1 开始；多 P 必须显式指定。 */
      part: z.number().int().positive().optional(),
      /** 字幕语言，例如“中文”；必须非空且不能重复，用于添加或更新对应语言的字幕。 */
      language: string.refine((value) => !!value.trim(), '缺少字幕语言')
    }),
    { error: '必须使用 [[subtitles]] 数组' }
  )
  .superRefine((values, ctx) => {
    const languages = new Set<string>();
    values.forEach((value, index) => {
      if (languages.has(`${value.part ?? 1}:${value.language}`))
        ctx.addIssue({
          code: 'custom',
          path: [index, 'language'],
          message: '同语言字幕重复'
        });
      languages.add(`${value.part ?? 1}:${value.language}`);
    });
  });

/**
 * 视频包配置的结构与语义依据 docs/intent/README.md 第 4 节。
 * 未配置的项目保持页面原状；显式 false、空字符串和空列表保留关闭或清空的意图。
 * 页面能力与账号权限单独核验，不反向限制配置范围；最终提交及保存修改由用户完成。
 */
export const configSchema = section({
  /** 单个视频：空白页面必须提供；页面已有视频时允许省略，即使提供也不替换已有视频。 */
  video: section({
    /** 视频文件相对于 bilipack.toml 所在目录的路径。 */
    file: path
  }).optional(),
  /** 有序视频列表；文件在空白页必需，名称省略时保留原状。 */
  videos: z
    .array(
      section({
        file: path.optional(),
        title: string.refine((value) => !!value.trim(), '分 P 名称不能为空').optional()
      }),
      { error: '必须使用 [[videos]] 数组' }
    )
    .min(1, '视频列表不能为空')
    .optional(),
  /** 封面配置：按所选模式更新两种比例，包括已有稿件；省略时保持原有封面。 */
  cover: cover.optional(),
  /** 投稿信息：只修改显式提供的字段，省略的字段保持页面原状。 */
  info: section({
    /** 稿件标题；空字符串表达清空意图，平台必填要求由页面核验。 */
    title: string.optional(),
    /** 稿件简介，支持多行文字；空字符串表示清空。 */
    description: string.optional(),
    /** 视频内容性质的创作声明，使用需求定义的选项。 */
    declaration: string
      .refine(
        (value) =>
          [
            '内容无需标注',
            '含AI生成内容',
            '含虚构演绎内容',
            '内容含营销信息',
            '个人观点，仅供参考',
            '内容为转载'
          ].includes(value),
        '不支持的创作声明'
      )
      .optional(),
    /** 转载链接及来源说明；保留原文，仅在转载声明下填写。 */
    source: string.refine((value) => !!value.trim(), '转载来源不能为空').optional(),
    /** 从空白页投稿时默认选择音乐；已有视频时省略则保留原分区。 */
    category: category.optional(),
    /** 目标标签列表，不允许重复；空数组表示清空，不擅自增加标签。 */
    tags: tags.optional(),
    /** 希望参与的平台话题或活动，与标签分别配置，不擅自加入话题。 */
    topic: string.optional()
  })
    .superRefine((value, ctx) => {
      if (value.declaration === '内容为转载' && value.source === undefined)
        ctx.addIssue({
          code: 'custom',
          path: ['source'],
          message: '内容为转载时必须提供转载来源'
        });
      if (
        value.source !== undefined &&
        value.declaration !== undefined &&
        value.declaration !== '内容为转载'
      )
        ctx.addIssue({
          code: 'custom',
          path: ['source'],
          message: '转载来源不能与非转载声明同时配置'
        });
    })
    .optional(),
  /** 发布与归档设置；自动设置后仍由用户检查并提交。 */
  publish: section({
    /** 是否定时发布：true 必须提供 at，false 不能同时指定 at；省略时保持开关原状。 */
    scheduled: boolean.optional(),
    /** 期望的发布时间，必须含时区且为有效日历日期；仅指定时间时要求页面已启用定时。 */
    at: date.optional(),
    /** 希望加入的已有合集名称。 */
    collection: string.optional(),
    /** 是否生成合集更新推送；需配置非空 collection，省略时默认 true。 */
    collection_update_push: boolean.optional()
  })
    .superRefine((value, ctx) => {
      if (value.collection_update_push !== undefined && !value.collection?.trim())
        ctx.addIssue({
          code: 'custom',
          path: ['collection_update_push'],
          message: '配置合集更新推送必须指定非空合集'
        });
      if (value.scheduled === true && !value.at)
        ctx.addIssue({
          code: 'custom',
          path: ['at'],
          message: '开启定时发布必须提供时间'
        });
      if (value.scheduled === false && 'at' in value)
        ctx.addIssue({
          code: 'custom',
          path: ['at'],
          message: '关闭定时发布时不能指定时间'
        });
    })
    .transform((value) =>
      value.collection?.trim()
        ? { ...value, collection_update_push: value.collection_update_push ?? true }
        : value
    )
    .optional(),
  /** 展示设置：水印、可见范围与个人空间展示分别配置。 */
  display: section({
    /** 是否添加水印；显式 false 表示关闭。 */
    watermark: boolean.optional(),
    /** 稿件可见范围：“公开可见”或“仅自己可见”。 */
    visibility: z.enum(['公开可见', '仅自己可见'], { error: '不支持的可见范围' }).optional(),
    /** 是否在个人空间的投稿列表中隐藏稿件，与可见范围独立。 */
    hide_from_profile: boolean.optional()
  }).optional(),
  /** 内容授权。 */
  rights: section({
    /** 允许二创，授权变化由用户在平台手动确认。 */
    allow_recreation: boolean.optional()
  }).optional(),
  /** 商业推广信息设置。 */
  commercial: section({
    /** 是否开启页面中的“增加商业推广信息”选项。 */
    enabled: boolean.optional()
  }).optional(),
  /** 音视频设置：只设置显式配置的项目，不给省略的开关添加默认值。 */
  media: section({
    /** 是否开启杜比音效。 */
    dolby_audio: boolean.optional(),
    /** 是否开启 Hi-Res 无损音质。 */
    hires_audio: boolean.optional()
  }).optional(),
  /** 互动设置：粉丝动态文案及评论、弹幕开关。 */
  interaction: section({
    /** 投稿的粉丝动态文案，支持多行文字；空字符串表示清空。 */
    dynamic: string.optional(),
    /** 是否允许评论；显式 false 表示关闭评论。 */
    comments: boolean.optional(),
    /** 是否允许弹幕；显式 false 表示关闭弹幕。 */
    danmaku: boolean.optional(),
    /** 是否开启精选评论。 */
    selected_comments: boolean.optional()
  }).optional(),
  /** 联合投稿参与者，按署名顺序填写，不含投稿人。省略或空列表保留原状。 */
  staff: staff.optional(),
  /** 可选字幕列表，以 [[subtitles]] 编写；省略或空列表不操作字幕，未列出的语言保持原状。 */
  subtitles: subtitles.optional()
}).superRefine((value, ctx) => {
  if (value.video && value.videos)
    ctx.addIssue({ code: 'custom', path: ['videos'], message: 'video 与 videos 不能同时配置' });
  const count = value.videos?.length ?? (value.video ? 1 : undefined);
  for (const [index, subtitle] of (value.subtitles ?? []).entries()) {
    if (count !== undefined && count > 1 && subtitle.part === undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['subtitles', index, 'part'],
        message: '多 P 字幕必须指定所属 part'
      });
    if (count !== undefined && (subtitle.part ?? 1) > count)
      ctx.addIssue({
        code: 'custom',
        path: ['subtitles', index, 'part'],
        message: '字幕所属 P 超出视频数量'
      });
  }
});
