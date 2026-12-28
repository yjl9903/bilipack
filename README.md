# Bilipack

[![Tampermonkey](https://img.shields.io/badge/Tampermonkey-00485B?logo=tampermonkey&logoColor=white)](https://github.com/yjl9903/bilipack/releases/latest/download/bilipack.user.js)
[![Release](https://img.shields.io/github/v/release/yjl9903/bilipack?include_prereleases)](https://github.com/yjl9903/bilipack/releases)
[![CI](https://github.com/yjl9903/bilipack/actions/workflows/ci.yml/badge.svg)](https://github.com/yjl9903/bilipack/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/github/license/yjl9903/bilipack)](LICENSE)

**让 AI Agent 将素材与文案整理成视频包，用 Bilipack 一次导入 B 站投稿**

- 你准备好一堆视频, 封面, 字幕, 投稿要求
- AI Agent 协助批量生成投稿清单, 整理视频包
- 在 B 站官方页面上, 使用 Bilipack 上传视频包
- 交回你做最后检查和确认投稿

https://github.com/user-attachments/assets/d65a9606-c0ab-4e24-8e11-ff9ee38b034b

## 下载与安装

1. 安装并启用 [Tampermonkey](https://www.tampermonkey.net/)
2. 点击 [安装 Bilipack](https://github.com/yjl9903/bilipack/releases/latest/download/bilipack.user.js)，确认安装

## 开始使用

### 0. 准备投稿视频

准备好想要投稿到 B 站的视频, 封面, 字幕等等

### 1. 准备视频包

把下面的 prompt 交给你的 AI Agent：

```text
请先阅读 https://github.com/yjl9903/bilipack 的 README 和
packages/bilipack/src/config/schema.ts

请检查下面目录的视频素材, 为其生成可以用于投稿 B 站的 bilipack.toml 配置文件.

素材目录：<我的视频、封面和字幕所在目录>
投稿要求：<填写你的要求，或请先和我讨论视频主题、标题、简介、分区、标签等内容>
```

### 2. 导入投稿页

登录 B 站并打开 [视频投稿页](https://member.bilibili.com/platform/upload/video/frame)。

- **新投稿**：点击「上传 Bilipack 目录」选择视频包文件夹上传
- **编辑稿件**：在右下角浮窗点击导入视频包，确认差异后点击「写入页面」

Edge 可能拒绝打开用户主目录下以点开头的文件夹及其子目录，例如 `%USERPROFILE%\.lody\` 下的视频包。如需写回，建议直接把视频包生成到「视频」下的独立子目录，再用默认入口导入。若复制已有视频包，写回只会修改所选副本。

如果浏览器提示「无法打开此文件夹」，点「取消」后再点一次原来的目录按钮，重新选择视频包。取消目录选择后，下一次点击会自动改用文件列表，可以上传和填写表单，但不能写回本地。需要写回时，可取消这次选择，再点一次目录按钮并选择浏览器允许访问的目录。

### 3. 写回本地（可选）

在 B 站修改标题、简介、标签或调整封面后，可以在浮窗中核对改动，点击「写回本地」保存到 `bilipack.toml`。如果想撤销这次写回，点击提示中的「撤回」即可。

### 4. 检查并提交

等待 bilipack 自动填写完成，确认无误后，投稿!

## 视频包结构

### 目录结构

视频包包含投稿清单配置和对应素材，目录结构如下：

```text
我的视频包/
├── bilipack.toml
├── video.mp4
├── cover.jpg
└── subtitles/
    └── zh.srt
```

### 清单文件

每个视频包的根目录都放一份 **`bilipack.toml`**，用于指定素材路径、投稿信息和设置。
清单示例如下：

```toml
[video]
file = "video.mp4"

[cover]
file = "cover.jpg"

[info]
title = "我的视频标题"
description = """
这里是视频简介。
可以直接换行。
"""
category = "动画"
tags = ["动画", "创作分享"]
declaration = "内容无需标注"

[[subtitles]]
file = "subtitles/zh.srt"
language = "中文"
```

只保留你这次需要设置的项目：没有封面或字幕，就删除对应的整个区块；
仅上传视频时，保留 `[video]` 和 `file` 两行即可。平台必填信息仍需补齐。
分区和创作声明等选项按页面上的名称填写。

素材名称可以自行安排，`file` 必须对应实际文件的相对路径。子目录用 `/` 分隔，
所有引用文件都要在选中的目录内。注意不要把配置保存成 `bilipack.toml.txt`。

完整配置结构与校验规则见 [配置 schema](packages/bilipack/src/config/schema.ts)。

#### 视频

| 配置字段 | 对应内容 | 写法示例 |
| --- | --- | --- |
| `video.file` | 单视频文件路径简写 | `"video.mp4"` |
| `videos[].file` | 每个 P 的视频文件路径 | `"videos/01.mp4"` |
| `videos[].title` | 分 P 名称，省略时保留平台名称 | `"正片"` |

多 P 或需要重命名时，使用 `[[videos]]`，不要同时配置 `[video]`：

```toml
[[videos]]
file = "videos/main.mp4"
title = "正片"

[[videos]]
file = "videos/instrumental.mp4"
title = "伴奏版"
```

列表顺序对应 P1、P2……，`info.title` 仍是整条稿件标题。已有视频页跳过上传，
列表必须与页面 P 数量一致，可省略 `file`，仅填写需要修改的 `title`；空项保留该 P。
省略整个列表可只更新稿件信息，不会自动追加、删除或重排视频。

#### 封面

| 配置字段 | 对应内容 | 写法示例 |
| --- | --- | --- |
| `cover.mode` | 封面模式：单图或独立双图，默认单图 | `"single"` / `"dual"` |
| `cover.file` | 单图模式的封面文件路径 | `"cover.jpg"` |
| `cover.wide_position` | 个人空间封面（16:9）裁剪位置，默认居中 | `[50, 50]` |
| `cover.standard_position` | 首页推荐封面（4:3）裁剪位置，默认居中 | `[65, 50]` |
| `cover.wide_zoom` | 个人空间封面（16:9）放大倍数，默认 1 | `1.5` |
| `cover.standard_zoom` | 首页推荐封面（4:3）放大倍数，默认 1 | `1.5` |
| `cover.wide_file` | 双图模式的个人空间封面（16:9）文件路径 | `"covers/16x9.jpg"` |
| `cover.standard_file` | 双图模式的首页推荐封面（4:3）文件路径 | `"covers/4x3.jpg"` |

单图和双图都可以分别调整 16:9 和 4:3 封面的裁剪位置和缩放。

下面的例子用同一张图做两种封面，只放大 4:3 封面，取景稍微偏右。

```toml
[cover]
file = "cover.jpg"
wide_position = [50, 50]      # 16:9 居中
standard_position = [65, 50]  # 4:3 取景偏右
standard_zoom = 1.5           # 放大到 1.5 倍
```

位置写作 `[水平百分比, 垂直百分比]`，范围是 0 到 100。
`[0, 0]` 为左上，`[50, 50]` 为居中，`[100, 100]` 为右下。
放大倍数为 `1` 时，图片刚好填满裁剪框。某个方向没有多余画面时，调整该方向的位置不会改变构图。

双图模式下，分别准备一张 16:9 和一张 4:3 的图片。如果图片比例不符，可以为这张图指定裁剪位置或放大倍数。

```toml
[cover]
mode = "dual"
wide_file = "covers/16x9.jpg"
standard_file = "covers/4x3.jpg"
```

#### 投稿信息

| 配置字段 | 对应内容 | 写法示例 |
| --- | --- | --- |
| `info.title` | 标题 | `"我的视频标题"` |
| `info.description` | 简介，支持多行文字 | `"这里是视频简介。"` |
| `info.category` | 分区，默认音乐 | `"动画"` |
| `info.tags` | 标签列表 | `["动画", "创作分享"]` |
| `info.topic` | 参与的话题或活动，填写页面上的完整名称 | `"上B站看播客"` |
| `info.declaration` | 创作声明 | `"内容无需标注"` |
| `info.source` | 转载来源，选择 `"内容为转载"` 时必填 | `"https://example.com/original-video"` |

#### 发布与合集

要把稿件加入已有合集，在清单中添加：

```toml
[publish]
collection = "我的创作日记"
```

| 配置字段 | 对应设置 | 写法示例 |
| --- | --- | --- |
| `publish.collection` | 当前账号可选的已有合集，名称须唯一匹配；空字符串清除已选合集 | `"我的创作日记"` |
| `publish.collection_update_push` | 是否生成合集更新推送，仅可与非空合集一起设置，省略时默认生成 | `false` |
| `publish.scheduled` | 开启定时发布时须同时填写 `at`，关闭时须省略 `at` | `true` |
| `publish.at` | 带时区的发布时间；单独填写时，页面须已开启定时发布 | `2027-01-10T18:30:00+08:00` |

#### 展示、授权与互动

| 配置字段 | 对应设置 | 写法示例 |
| --- | --- | --- |
| `display.watermark` | 添加水印 | `false` |
| `display.visibility` | 可见范围 | `"公开可见"` / `"仅自己可见"` |
| `display.hide_from_profile` | 在个人空间的投稿列表中隐藏 | `false` |
| `rights.allow_recreation` | 允许二创 | `false` |
| `interaction.dynamic` | 粉丝动态文案，支持多行文字 | `"这次分享我的创作过程。"` |
| `interaction.comments` | 允许评论 | `true` |
| `interaction.danmaku` | 允许弹幕 | `true` |
| `interaction.selected_comments` | 开启精选评论 | `false` |

#### 商业推广与音质

| 配置字段 | 对应设置 | 写法示例 |
| --- | --- | --- |
| `commercial.enabled` | 增加商业推广信息，开启后需在页面上核对并补齐商业资料 | `true` |
| `media.dolby_audio` | 开启杜比音效 | `true` |
| `media.hires_audio` | 开启 Hi-Res 无损音质 | `true` |

#### 联合投稿

发布自制视频时，可以邀请最多 10 位 UP 主联合投稿。按署名顺序为每人写一个 `[[staff]]`，不用填写你自己。

```toml
[[staff]]
mid = 123456
role = "字幕"

[[staff]]
mid = 654321
role = "剪辑"
```

- `mid` 填对方的 UID。打开对方的个人空间，复制网址中 `space.bilibili.com/` 后面的数字，替换示例中的号码。每人只填一次。
- `role` 填投稿页「联合投稿」里可选的职能名称。这里的「字幕」用于署名，上传字幕文件请看[字幕](#字幕)。

投稿前，到「更多设置 → 视频元素 → 联合投稿」核对昵称、职能和署名顺序。如果已有参与者的职能或顺序与清单不符，Bilipack 会停止添加，保留原名单。请在页面上手动调整。

转载或编辑已发布的稿件时，Bilipack 会跳过联合投稿。「写回本地」不会更新参与者名单。合作生效条件见 B 站的[联合投稿创作公约](https://www.bilibili.com/blackboard/activity-hezuogongyue.html)。

#### 字幕

每份字幕使用一个 `[[subtitles]]` 区块：

| 区块内字段 | 对应内容 | 写法示例 |
| --- | --- | --- |
| `file` | SRT 字幕文件路径 | `"subtitles/zh.srt"` |
| `language` | 字幕语言 | `"中文"` |
| `part` | 所属 P，从 1 开始；多 P 必填，单视频默认 1 | `2` |

```toml
[[subtitles]]
file = "subtitles/zh.srt"
language = "中文"
```

多 P 字幕可以配置归属和本地预览，当前自动上传路径尚未接入，会逐项提示到播放页处理。
同一 P 不能重复配置同一种语言，不同 P 可以使用相同语言。

## 开源协议

MIT License © 2026 [OneKuma](https://github.com/yjl9903)
