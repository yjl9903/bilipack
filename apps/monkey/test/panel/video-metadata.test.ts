import { expect, it } from 'vitest';
import type { Track } from 'mediainfo.js';
import { videoMetadata } from '../../src/panel/utils/video-metadata';

const file = new File(['video'], 'clip.mp4');
const path = 'parts/clip.mp4';

it('keeps technical parameters in the corresponding track details', () => {
  const tracks: Track[] = [
    { '@type': 'General', Duration: 421.234, Format: 'MPEG-4', OverallBitRate: 25920000 },
    {
      '@type': 'Video',
      Format: 'HEVC',
      Format_Profile: 'Main 10',
      Format_Level: '5.1',
      Width: 3840,
      Height: 2160,
      Rotation: '90.000',
      FrameRate: 59.94,
      FrameRate_Mode: 'CFR',
      BitDepth: 10,
      HDR_Format_Commercial: 'HDR10',
      Duration: 421.234
    },
    {
      '@type': 'Audio',
      Format: 'AAC',
      Format_AdditionalFeatures: 'LC',
      Language: 'ja',
      BitRate: 320000,
      SamplingRate: 48000,
      ChannelLayout: 'L R',
      Duration: 421.2
    },
    { '@type': 'Audio', Format: 'FLAC', Compression_Mode: 'Lossless', Duration: 420.234 },
    { '@type': 'Text', Format: 'UTF-8', Language: 'zh' }
  ];
  const { groups, summary } = videoMetadata(file, path, tracks);
  expect(groups[0].items.map((row) => row.value)).toEqual(
    expect.arrayContaining(['59.94 FPS', 'HDR10', '10 bit'])
  );
  expect(groups[2].items).toContainEqual({ label: '压缩方式', value: '无损' });
  expect(summary.map((row) => row.value)).toEqual([
    'clip.mp4',
    '5 B',
    '00:07:01.234',
    '2160 × 3840',
    '9:16',
    '25.92 Mbps'
  ]);
  expect(groups.map((group) => group.title)).toEqual([
    '视频轨道',
    '音频轨道 1',
    '音频轨道 2',
    '容器与文件',
    '内嵌字幕'
  ]);
  expect(groups[0].items).toContainEqual({ label: '编码规格', value: 'Main 10@L5.1' });
  expect(groups[1].description).toBe('AAC LC · 日语');
  expect(groups[1].items.map((row) => row.value)).toContain('48 kHz');
  expect(groups[1].items.map((row) => row.value)).toContain('320 kbps');
  expect(groups[4].description).toBe('中文 · UTF-8');
});

it('keeps unknown track information distinct from a video without audio', () => {
  const basic = videoMetadata(file, path, [], 3599.9999);
  expect(basic.summary).toContainEqual({ label: '时长', value: '01:00:00.000' });
  expect(basic.groups[0].items.map((row) => row.label)).not.toContain('音轨数量');
  const silent = videoMetadata(file, path, [{ '@type': 'Video', Format: 'AVC', BitDepth: 10 }]);
  expect(silent.groups[1].items).toContainEqual({ label: '音轨数量', value: '0' });
  expect(silent.groups[0].items.map((row) => row.label)).not.toContain('帧率');
});
