# 从视频包到可执行输入

用户选择的视频包先经过配置解释和素材准备，得到 `Prepared`，才能交给任务流程。本文沿这条链路说明领域库和浏览器资源层如何协作；不涉及页面写入和 UI 状态。

## 1. 读取目录，保留输入原文

目录选择提供用户授权访问的文件集合。资源层去除共同根目录，建立相对路径到 `File` 的索引，再读取根目录的 `bilipack.toml`。路径精确匹配，不模糊查找同名文件，也不能越过所选目录。

原文和文件索引是两份互补输入：原文表达用户意图，索引解析附件引用。配置错误时仍保留原文供诊断，不先修改平台表单。大视频保持文件引用，不整体读取为文本或复制到内存。

在支持文件系统句柄的浏览器中，目录读取默认只读。输入层仅为根配置保留文件句柄，协调层在当前选择期间使用，用户确认写回时才请求编辑权限。普通文件列表仍可导入和比对，不能直接写回。领域库用 `patchConfig` 根据字段路径定位 TOML 值，更新修改值、添加缺少的键或移除已列明且与新设置冲突的从属键，保留周围原文，再按同一配置规则解析并确认目标值。

## 2. 解析配置，明确要修改的内容

领域库将 TOML 解析为 `Config`，检查字段、类型与组合规则。它只处理文本和配置语义，不依赖浏览器文件、UI 或平台控件。公开字段的用户含义由需求文档定义。

[配置 schema](../../packages/bilipack/src/config/schema.ts) 是配置结构与运行时语义的统一来源。严格对象拒绝未知区块和字段；路径转换、封面模式及默认值、标签与同 P 字幕语言去重、带时区日期和定时发布组合规则均在 schema 中定义。TOML 层负责语法解析，并在日期被解析器转换前检查裸日期的日历合法性，避免无效日期自动滚动。解析边界将 Zod issues 转换为现有中文 `Diagnostic`，保留字段路径和诊断分类，成功后递归冻结配置。

[配置类型](../../packages/bilipack/src/config/types.ts) 从 schema 的输出推导，不再独立手写结构：

```typescript
export type Position = z.infer<typeof positionSchema>;
export type Config = z.infer<typeof configSchema>;
```

可选字段不是默认填写整张表单：缺省表示保持现状，显式 `false`、空字符串和空列表仍表达关闭或清空的意图。封面的联合类型区分共用原图与独立双文件，两种模式共享按比例设置的构图参数；字幕用 P 与语言关联素材路径。

配置非空 `publish.collection` 时，schema 为省略的 `collection_update_push` 补充 true，显式 false 保留；未配置合集不产生该默认值，推送字段与缺少或清空合集的组合在输入阶段拒绝。

`Config.staff` 保存有序的参与者列表。schema 校验人数、职能与唯一正整数 MID。省略或空列表不产生目标。成员的身份和次序需要联合核对，独立于 `fieldTargets` 和普通字段写回。

这里得到的是有效配置，还不是可用附件，更不代表平台已支持所有字段。

显式配置转载声明时，schema 要求同时提供非空 `info.source`；显式非转载声明与来源字段的组合被拒绝。单独配置来源允许用于已有转载表单，是否可操作由平台适配器判断，不自动补充声明。

## 3. 解析附件，完成流程所需的预检

应用预检将配置路径解析为文件，校验字幕并准备封面。协调层将页面上下文转换为明确的 PreparationConditions（requireVideo），input 不接收适配器或页面控件。空白页要求非空视频，已有视频页允许省略，并可保留本地视频供预览。视频格式、视频列表与页面数量匹配、字幕所属 P 范围、未知或失败的视频状态、仅指定发布时间时的页面开关检查，由协调层通过平台契约在比对和写入之前完成；失败仍不修改页面。配置语义、附件合法性与平台操作能力分别判断。

封面准备使用 [CoverImage](../../apps/monkey/src/input/types.ts) 保存两个比例的素材和来源：

```typescript
export interface CoverImage {
  ratio: '16:9' | '4:3';
  url: string;
  source: CoverSource;
}
export type CoverSource = {
  file: File;
  width: number;
  height: number;
  mode: 'single' | 'dual';
  position: Position;
  zoom?: number;
};
```

`source` 保留平台上传使用的原图、裁剪位置和缩放倍数。两个比例分别取值，默认居中、1 倍。双图模式默认校验相应原图比例，明确提供位置或缩放时允许裁剪。`url` 用于目标预览，未裁剪的双图直接使用原文件，其余使用裁剪后的 PNG Blob。准备结果说明“准备使用什么”，不证明页面已接受附件。预览资源在替换输入或卸载时释放。

## 4. 交出稳定的 Prepared

预检通过后，将原文、配置和文件引用组合为 [Prepared](../../apps/monkey/src/input/types.ts)：

```typescript
export interface Prepared {
  raw: string;
  config: Readonly<Config>;
  covers: CoverImage[];
  subtitles: { part: number; language: string; file: File; source: string }[];
  videos: { part: number; path?: string; title?: string; file?: File }[];
}
```

`raw` 用于保留用户原文，`config` 用于业务判断，目录索引仅在准备阶段用于路径解析，不传入执行上下文；`covers`、`subtitles` 和 `videos` 是已准备的附件与名称目标。`videoEntries(config)` 将旧 `video` 简写与 `videos` 列表统一；`Prepared.videos` 每项保留 P 序号、路径、显式名称与可选 File，空项用于保留已有 P。单视频字幕的缺省 P 在准备时归一为 1，多 P 缺少归属仍由 schema 或页面预检拒绝。字幕的 source 保存校验 SRT 时一次读取的原文，后续展示不再读取文件。后续流程使用同一份 `Prepared`，不在执行时重新解释配置。

预检失败返回诊断并释放已经创建的临时资源，链路停在输入阶段。通过后进入 [任务执行与核验](workflow.md)：从 `config` 提取普通字段目标，结合页面上下文生成步骤。原文与附件如何呈现给用户，由 [交互与状态反馈](interaction.md) 说明。
