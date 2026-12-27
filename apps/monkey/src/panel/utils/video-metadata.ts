import type { AudioTrack, TextTrack, Track, VideoTrack } from 'mediainfo.js';
import { aspectRatio, formatSize } from './media-metadata';

type Dimensions = { width: number; height: number };
type Row = { label: string; value: string; truncate?: boolean };

function rows(fields: Record<string, string | number | undefined>): Row[] {
  return Object.entries(fields).flatMap(([label, value]) =>
    value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value))
      ? []
      : [{ label, value: String(value) }]
  );
}

function duration(seconds?: number) {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return;
  const ms = Math.round(seconds * 1000);
  const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
  return (
    parts.map((part) => String(part).padStart(2, '0')).join(':') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  );
}

function bitrate(bits?: number) {
  if (!bits || !Number.isFinite(bits) || bits < 0) return;
  if (bits < 1000) return `${Math.round(bits)} bps`;
  const mb = bits >= 1e6;
  return `${Number((bits / (mb ? 1e6 : 1e3)).toFixed(2))} ${mb ? 'Mbps' : 'kbps'}`;
}

function language(code?: string) {
  if (!code) return;
  try {
    return new Intl.DisplayNames('zh-CN', { type: 'language' }).of(code);
  } catch {
    return code;
  }
}

function resolution(width?: number, height?: number) {
  return width && height ? `${width} × ${height}` : undefined;
}

function dynamicRange(track: VideoTrack) {
  const hdr = track.HDR_Format_Commercial || track.HDR_Format;
  if (hdr) return hdr;
  const transfer = track.transfer_characteristics;
  if (transfer === 'PQ' || transfer === 'HLG') return `HDR · ${transfer}`;
  if (transfer === 'BT.709') return 'SDR';
}

function videoRows(track: VideoTrack) {
  const mode = track.FrameRate_Mode;
  const scan = track.ScanType;
  return rows({
    视频编码:
      track.Format === 'AVC'
        ? 'H.264 / AVC'
        : track.Format === 'HEVC'
          ? 'H.265 / HEVC'
          : track.Format,
    编码规格: [
      track.Format_Profile,
      track.Format_Level && `L${track.Format_Level}`,
      track.Format_Tier
    ]
      .filter(Boolean)
      .join('@'),
    视频码率: bitrate(track.BitRate),
    视频时长: duration(track.Duration),
    分辨率: resolution(track.Width, track.Height),
    帧率: track.FrameRate && `${track.FrameRate} FPS`,
    帧率模式: mode === 'CFR' ? '恒定帧率（CFR）' : mode === 'VFR' ? '可变帧率（VFR）' : mode,
    总帧数: track.FrameCount?.toLocaleString('zh-CN'),
    色彩空间: track.ColorSpace,
    色度采样: track.ChromaSubsampling,
    色彩位深: track.BitDepth && `${track.BitDepth} bit`,
    色彩原色: track.colour_primaries,
    传输特性: track.transfer_characteristics,
    动态范围: dynamicRange(track),
    扫描方式: scan === 'Progressive' ? '逐行扫描' : scan === 'Interlaced' ? '隔行扫描' : scan,
    旋转角度: track.Rotation && `${Number(track.Rotation)}°`,
    编码工具: track.Encoded_Library
  });
}

function audioCodec(track: AudioTrack) {
  return (
    track.Format_Commercial_IfAny ||
    [track.Format, track.Format_AdditionalFeatures].filter(Boolean).join(' ')
  );
}

function audioRows(track: AudioTrack) {
  const layout = track.ChannelLayout;
  return rows({
    音频编码: audioCodec(track),
    音频码率: bitrate(track.BitRate),
    采样率: track.SamplingRate && `${track.SamplingRate / 1000} kHz`,
    采样位深: track.BitDepth && `${track.BitDepth} bit`,
    声道数: track.Channels,
    声道布局: layout === 'L R' ? '立体声（L R）' : layout,
    音频时长: duration(track.Duration),
    音轨语言: language(track.Language),
    音轨名称: track.Title,
    压缩方式:
      track.Compression_Mode === 'Lossless'
        ? '无损'
        : track.Compression_Mode === 'Lossy'
          ? '有损'
          : track.Compression_Mode
  });
}

function textRows(track: TextTrack) {
  return rows({
    字幕格式: track.Format,
    字幕语言: language(track.Language),
    字幕名称: track.Title,
    字幕时长: duration(track.Duration),
    默认字幕: track.Default === 'Yes' ? '是' : track.Default === 'No' ? '否' : undefined
  });
}

export function videoMetadata(
  file: File,
  path: string,
  tracks: Track[],
  seconds?: number,
  size?: Dimensions
) {
  const general = tracks.find((t) => t['@type'] === 'General');
  const videos = tracks.filter((t) => t['@type'] === 'Video');
  const audio = tracks.filter((t) => t['@type'] === 'Audio');
  const text = tracks.filter((t) => t['@type'] === 'Text');
  const video = videos[0];
  if (!size && video?.Width && video.Height) {
    size =
      Math.abs(Number(video.Rotation)) % 180 === 90
        ? { width: video.Height, height: video.Width }
        : { width: video.Width, height: video.Height };
  }
  const length = general?.Duration ?? seconds ?? video?.Duration;
  const rate = general?.OverallBitRate ?? (length && (file.size * 8) / length);
  const summary: Row[] = [
    { label: '文件名', value: file.name, truncate: true },
    ...rows({
      文件大小: formatSize(file.size),
      时长: duration(length) ?? '—',
      分辨率: resolution(size?.width, size?.height) ?? '—',
      画面比例: size ? aspectRatio(size.width, size.height) : '—',
      总体码率: bitrate(rate)
    })
  ];
  const groups = [
    ...videos.map((track, i) => ({
      title: videos.length > 1 ? `视频轨道 ${i + 1}` : '视频轨道',
      description: track.Format,
      items: videoRows(track)
    })),
    ...audio.map((track, i) => ({
      title: audio.length > 1 ? `音频轨道 ${i + 1}` : '音频轨道',
      description: [
        audioCodec(track),
        language(track.Language),
        audio.length > 1 && track.Default === 'Yes' && '默认'
      ]
        .filter(Boolean)
        .join(' · '),
      items: audioRows(track)
    })),
    {
      title: '容器与文件',
      description: general?.Format,
      items: rows({
        相对路径: path,
        封装格式: general?.Format,
        文件格式: file.name.includes('.')
          ? file.name.split('.').at(-1)?.toUpperCase() || '未知'
          : '未知',
        媒体类型: file.type || '未知',
        视频轨道数: video && videos.length,
        音轨数量: video && audio.length,
        内嵌字幕数: video && text.length,
        编码工具: general?.Encoded_Application || general?.Encoded_Library,
        编码时间: general?.Encoded_Date,
        修改时间: new Date(file.lastModified).toLocaleString('zh-CN', { hour12: false })
      })
    },
    ...text.map((track, i) => ({
      title: text.length > 1 ? `内嵌字幕 ${i + 1}` : '内嵌字幕',
      description: [language(track.Language), track.Format].filter(Boolean).join(' · '),
      items: textRows(track)
    }))
  ].filter((group) => group.items.length);

  return { summary, groups };
}
