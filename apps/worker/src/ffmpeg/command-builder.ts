// Pure watermark-free FFmpeg argument-array builders for cover extraction, concat, and post-prod.
import type { AspectRatio } from '@yusan/shared';
import {
  ASPECT_RATIO_DIMENSIONS,
  buildAssSubtitles,
  buildSrtSubtitles,
  defaultMaxCharsForAspectRatio,
  escapeAssText,
  splitSubtitleLines,
  wrapEndingCardText,
  type BuildAssOptions,
  type SubtitleSegment,
  type VideoDimensions,
} from './subtitles.js';

export {
  ASPECT_RATIO_DIMENSIONS,
  buildAssSubtitles,
  buildSrtSubtitles,
  defaultMaxCharsForAspectRatio,
  escapeAssText,
  splitSubtitleLines,
  wrapEndingCardText,
  type BuildAssOptions,
  type SubtitleSegment,
  type VideoDimensions,
};

export const DEFAULT_ENDING_CARD_DURATION_SEC = 2.5;

export interface CoverExtractOptions {
  inputPath: string;
  outputPath: string;
  timestampSec?: number;
  aspectRatio?: AspectRatio;
  quality?: number;
}

export interface ConcatShotInput {
  path: string;
  durationSec: number;
  hasAudio?: boolean;
}

export interface ConcatOptions {
  shots: readonly ConcatShotInput[];
  outputPath: string;
  aspectRatio: AspectRatio;
  fps?: number;
}

export interface PostProdOptions {
  inputVideoPath: string;
  outputPath: string;
  aspectRatio: AspectRatio;
  totalDurationSec: number;
  subtitlePath?: string;
  voiceoverAudioPath?: string;
  bgmAudioPath?: string;
  bgmVolume?: number;
  endingCardText?: string;
  endingCardTextFilePath?: string;
  endingCardDurationSec?: number;
  fontFilePath?: string;
}

const CONTROL_CHAR_RE = /[\0\r\n]/;

function assertSafeArg(value: string, fieldName: string): string {
  if (value.trim().length === 0) {
    throw new Error(`FFmpeg argument ${fieldName} must not be empty`);
  }
  if (CONTROL_CHAR_RE.test(value)) {
    throw new Error(`FFmpeg argument ${fieldName} contains forbidden control characters`);
  }
  return value;
}

export function escapeFilterText(raw: string): string {
  const safe = assertSafeArg(raw, 'filterText');
  return safe
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "'\\\\\\''")
    .replace(/%/g, '\\%')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

export function escapeFilterPath(rawPath: string): string {
  const safe = assertSafeArg(rawPath, 'filterPath').replace(/\\/g, '/');
  return safe.replace(/:/g, '\\:').replace(/'/g, "'\\\\\\''").replace(/,/g, '\\,').replace(/;/g, '\\;');
}

export function computeEndingCardWindow(
  totalDurationSec: number,
  endingCardDurationSec?: number,
): { startSec: number; endSec: number } {
  const safeTotal = Math.max(0.5, totalDurationSec);
  const cardDur = Math.max(1, Math.min(safeTotal, endingCardDurationSec ?? DEFAULT_ENDING_CARD_DURATION_SEC));
  return { startSec: Math.max(0, safeTotal - cardDur), endSec: safeTotal };
}

function buildScaleCropFilter(aspectRatio: AspectRatio, fps?: number): string {
  const { width, height } = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  const chain = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    'setsar=1',
  ];
  if (fps !== undefined) chain.push(`fps=${fps}`);
  chain.push('format=yuv420p');
  return chain.join(',');
}

export function buildCoverArgs(options: CoverExtractOptions): string[] {
  const inputPath = assertSafeArg(options.inputPath, 'inputPath');
  const outputPath = assertSafeArg(options.outputPath, 'outputPath');
  const timestampSec = Math.max(0, options.timestampSec ?? 0.5);
  const quality = Math.max(1, Math.min(100, Math.round(options.quality ?? 88)));
  const dims = ASPECT_RATIO_DIMENSIONS[options.aspectRatio ?? '9:16'];
  const vf = `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase,crop=${dims.width}:${dims.height}`;
  return [
    '-hide_banner', '-loglevel', 'error', '-y', '-ss', timestampSec.toFixed(3),
    '-i', inputPath, '-frames:v', '1', '-vf', vf, '-c:v', 'libwebp', '-quality', String(quality), outputPath,
  ];
}

function buildShotFilterSpec(
  shot: ConcatShotInput,
  idx: number,
  scaleFilter: string,
): { videoFilter: string; audioFilter: string } {
  const safeDur = Math.max(0.5, shot.durationSec);
  const videoFilter = `[${idx}:v]${scaleFilter},setpts=PTS-STARTPTS[v${idx}]`;
  const audioFilter =
    shot.hasAudio === true
      ? `[${idx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,aresample=async=1,asetpts=PTS-STARTPTS[a${idx}]`
      : `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${safeDur.toFixed(3)},asetpts=PTS-STARTPTS[a${idx}]`;
  return { videoFilter, audioFilter };
}

export function buildConcatArgs(options: ConcatOptions): string[] {
  if (options.shots.length === 0) throw new Error('buildConcatArgs requires at least one shot input');
  const outputPath = assertSafeArg(options.outputPath, 'outputPath');
  const fps = Math.max(15, Math.min(60, Math.round(options.fps ?? 30)));
  const args: string[] = ['-hide_banner', '-loglevel', 'error', '-y'];
  const filterParts: string[] = [];
  const concatInputs: string[] = [];
  const scaleFilter = buildScaleCropFilter(options.aspectRatio, fps);
  options.shots.forEach((shot, idx) => {
    args.push('-i', assertSafeArg(shot.path, `shots[${idx}].path`));
    const spec = buildShotFilterSpec(shot, idx, scaleFilter);
    filterParts.push(spec.videoFilter, spec.audioFilter);
    concatInputs.push(`[v${idx}][a${idx}]`);
  });
  filterParts.push(`${concatInputs.join('')}concat=n=${options.shots.length}:v=1:a=1[vout][aout]`);
  args.push(
    '-filter_complex', filterParts.join(';'), '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputPath,
  );
  return args;
}

function buildEndingCardFilters(options: PostProdOptions, fontPrefix: string): string[] {
  const hasFile = Boolean(options.endingCardTextFilePath?.trim());
  const hasInline = Boolean(options.endingCardText?.trim());
  if (!hasFile && !hasInline) return [];
  const win = computeEndingCardWindow(options.totalDurationSec, options.endingCardDurationSec);
  const startSec = win.startSec.toFixed(2);
  const endSec = win.endSec.toFixed(2);
  const textClause = hasFile
    ? `textfile='${escapeFilterPath(options.endingCardTextFilePath ?? '')}':expansion=none`
    : `text='${escapeFilterText(options.endingCardText?.trim() ?? '')}'`;
  return [
    `drawbox=x=0:y=ih*0.72:w=iw:h=ih*0.24:color=black@0.62:t=fill:enable='between(t,${startSec},${endSec})'`,
    `drawtext=${fontPrefix}${textClause}:fontcolor=white:fontsize=44:line_spacing=10:x=(w-text_w)/2:y=h*0.77:enable='between(t,${startSec},${endSec})'`,
  ];
}

function buildVideoPostFilters(options: PostProdOptions): string[] {
  const filters: string[] = [buildScaleCropFilter(options.aspectRatio)];
  const fontPrefix = options.fontFilePath
    ? `fontfile='${escapeFilterPath(options.fontFilePath)}':`
    : "font='Noto Sans CJK SC':";
  if (options.subtitlePath) {
    const escapedPath = escapeFilterPath(options.subtitlePath);
    const filterName = options.subtitlePath.toLowerCase().endsWith('.ass') ? 'ass' : 'subtitles';
    filters.push(`${filterName}='${escapedPath}'`);
  }
  filters.push(...buildEndingCardFilters(options, fontPrefix));
  return filters;
}

function buildAudioPostSection(
  options: PostProdOptions,
  inputArgs: string[],
): { filters: string[]; audioMap: string; shortest: boolean } {
  let nextIdx = 1;
  let voiceIdx: number | null = null;
  let bgmIdx: number | null = null;
  if (options.voiceoverAudioPath) {
    inputArgs.push('-i', assertSafeArg(options.voiceoverAudioPath, 'voiceoverAudioPath'));
    voiceIdx = nextIdx;
    nextIdx += 1;
  }
  if (options.bgmAudioPath) {
    inputArgs.push('-stream_loop', '-1', '-i', assertSafeArg(options.bgmAudioPath, 'bgmAudioPath'));
    bgmIdx = nextIdx;
  }
  const dur = Math.max(0.5, options.totalDurationSec).toFixed(3);
  const bgmVol = Math.max(0.05, Math.min(1, options.bgmVolume ?? 0.22)).toFixed(2);
  if (voiceIdx !== null && bgmIdx !== null) {
    return {
      filters: [
        `[${voiceIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${dur},atrim=0:${dur},asetpts=PTS-STARTPTS,asplit=2[voice_main][voice_sc]`,
        `[${bgmIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${bgmVol}[bgm_lvl]`,
        '[bgm_lvl][voice_sc]sidechaincompress=threshold=0.05:ratio=6:attack=20:release=250[bgm_duck]',
        '[voice_main][bgm_duck]amix=inputs=2:duration=first:dropout_transition=2[aout]',
      ],
      audioMap: '[aout]',
      shortest: true,
    };
  }
  if (voiceIdx !== null) {
    return {
      filters: [
        `[${voiceIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${dur},atrim=0:${dur},asetpts=PTS-STARTPTS[aout]`,
      ],
      audioMap: '[aout]',
      shortest: false,
    };
  }
  if (bgmIdx !== null) {
    return {
      filters: [
        `[${bgmIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${bgmVol},atrim=0:${dur},asetpts=PTS-STARTPTS[aout]`,
      ],
      audioMap: '[aout]',
      shortest: true,
    };
  }
  return { filters: [], audioMap: '0:a?', shortest: false };
}

export function buildPostProdArgs(options: PostProdOptions): string[] {
  const inputVideoPath = assertSafeArg(options.inputVideoPath, 'inputVideoPath');
  const outputPath = assertSafeArg(options.outputPath, 'outputPath');
  const args: string[] = ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputVideoPath];
  const videoChain = `[0:v]${buildVideoPostFilters(options).join(',')}[vout]`;
  const audioSection = buildAudioPostSection(options, args);
  const filterGraph = [videoChain, ...audioSection.filters].join(';');
  args.push('-filter_complex', filterGraph, '-map', '[vout]', '-map', audioSection.audioMap);
  if (audioSection.shortest) args.push('-shortest');
  args.push(
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputPath,
  );
  return args;
}
