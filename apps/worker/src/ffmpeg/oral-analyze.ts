// Talking-head video metadata probing, silence keep-segment detection, keyframes, and ASR audio.
import { execFile } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { AspectRatio, OralKeepSegment, OralSilenceMode } from '@yusan/shared';
import { z } from 'zod';

const CONTROL_CHAR_RE = /[\0\r\n]/;
const SILENCE_START_RE = /silence_start:\s*([0-9.]+)/;
const SILENCE_END_RE = /silence_end:\s*([0-9.]+)/;
const MAX_EXEC_BUFFER = 16 * 1024 * 1024;
const MERGE_GAP_SEC = 0.14;
const MIN_KEEP_SEC = 0.05;

export interface ProbedVideoMetadata {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
  aspectRatio: AspectRatio;
}

export interface SilenceInterval {
  start: number;
  end: number;
}

export interface SilenceAnalysisResult {
  keepSegments: OralKeepSegment[];
  trimmedDurationSec: number;
  silenceRemovedSec: number;
  silenceCount: number;
}

const SILENCE_PRESETS: Readonly<Record<OralSilenceMode, { noiseDb: number; minDurSec: number; padSec: number }>> = {
  GENTLE: { noiseDb: -36, minDurSec: 0.7, padSec: 0.12 },
  BALANCED: { noiseDb: -32, minDurSec: 0.45, padSec: 0.08 },
  TIGHT: { noiseDb: -28, minDurSec: 0.3, padSec: 0.05 },
};

const ASPECT_CANDIDATES: ReadonlyArray<{ ratio: AspectRatio; value: number }> = [
  { ratio: '9:16', value: 9 / 16 },
  { ratio: '16:9', value: 16 / 9 },
  { ratio: '1:1', value: 1 },
  { ratio: '3:4', value: 3 / 4 },
  { ratio: '4:3', value: 4 / 3 },
];

const FfprobeStreamSchema = z.object({
  codec_type: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  duration: z.union([z.string(), z.number()]).optional(),
  tags: z.record(z.string(), z.unknown()).optional(),
  side_data_list: z.array(z.record(z.string(), z.unknown())).optional(),
});

const FfprobeOutputSchema = z.object({
  format: z.object({ duration: z.union([z.string(), z.number()]).optional() }).optional(),
  streams: z.array(FfprobeStreamSchema).default([]),
});

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

function assertSafePath(value: string, label: string): string {
  if (value.trim().length === 0 || CONTROL_CHAR_RE.test(value)) {
    throw new Error(`Invalid file path for ${label}`);
  }
  return value;
}

function execMediaTool(
  binary: string,
  args: readonly string[],
  timeoutMs = 120_000,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      assertSafePath(binary, 'binary'),
      [...args],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: MAX_EXEC_BUFFER },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`${binary} failed: ${(stderr.trim() || err.message).slice(0, 500)}`));
        else resolve({ stdout, stderr });
      },
    );
  });
}

function parsePositiveNumber(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function readRotationDegrees(stream: z.infer<typeof FfprobeStreamSchema>): number {
  const tagRot = stream.tags?.rotate;
  if (typeof tagRot === 'string' || typeof tagRot === 'number') {
    const parsed = Number(tagRot);
    if (Number.isFinite(parsed)) return parsed;
  }
  const side = (stream.side_data_list ?? []).find((item) => typeof item.rotation === 'number' && Number.isFinite(item.rotation));
  return typeof side?.rotation === 'number' ? side.rotation : 0;
}

export function pickClosestAspectRatio(width: number, height: number): AspectRatio {
  const target = width / Math.max(1, height);
  let best: AspectRatio = '9:16';
  let minDiff = Number.POSITIVE_INFINITY;
  for (const candidate of ASPECT_CANDIDATES) {
    const diff = Math.abs(Math.log(target / candidate.value));
    if (diff < minDiff) {
      minDiff = diff;
      best = candidate.ratio;
    }
  }
  return best;
}

export async function probeVideoMetadata(filePath: string, ffprobePath = 'ffprobe'): Promise<ProbedVideoMetadata> {
  const { stdout } = await execMediaTool(ffprobePath, [
    '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', assertSafePath(filePath, 'filePath'),
  ]);
  const parsed = FfprobeOutputSchema.parse(JSON.parse(stdout) as unknown);
  const videoStream = parsed.streams.find((s) => s.codec_type === 'video');
  if (!videoStream?.width || !videoStream.height) {
    throw new Error('Input video does not contain a valid video stream');
  }
  const rotated = Math.abs(Math.round(readRotationDegrees(videoStream))) % 180 === 90;
  const width = Math.round(rotated ? videoStream.height : videoStream.width);
  const height = Math.round(rotated ? videoStream.width : videoStream.height);
  const durationSec = round3(parsePositiveNumber(parsed.format?.duration) || parsePositiveNumber(videoStream.duration));
  if (durationSec <= 0) throw new Error('Unable to determine positive video duration');
  const hasAudio = parsed.streams.some((s) => s.codec_type === 'audio');
  return { durationSec, width, height, hasAudio, aspectRatio: pickClosestAspectRatio(width, height) };
}

function mergeNormalizedIntervals(intervals: readonly SilenceInterval[], gapThreshold: number): SilenceInterval[] {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: SilenceInterval[] = [];
  for (const cur of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && cur.start - prev.end < gapThreshold) prev.end = Math.max(prev.end, cur.end);
    else merged.push({ start: cur.start, end: cur.end });
  }
  return merged;
}

export function computeKeepSegmentsFromSilences(
  durationSec: number,
  silences: readonly SilenceInterval[],
  padSec: number,
): SilenceAnalysisResult {
  const safeDur = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  if (safeDur <= 0) return { keepSegments: [], trimmedDurationSec: 0, silenceRemovedSec: 0, silenceCount: 0 };
  const clamped = silences
    .map((s) => ({ start: Math.max(0, Math.min(safeDur, s.start)), end: Math.max(0, Math.min(safeDur, s.end)) }))
    .filter((s) => s.end > s.start);
  const mergedSilences = mergeNormalizedIntervals(clamped, 0.001);
  const spoken: SilenceInterval[] = [];
  let cursor = 0;
  for (const silence of mergedSilences) {
    if (silence.start > cursor) spoken.push({ start: cursor, end: silence.start });
    cursor = Math.max(cursor, silence.end);
  }
  if (cursor < safeDur) spoken.push({ start: cursor, end: safeDur });
  const pad = Math.max(0, Number.isFinite(padSec) ? padSec : 0);
  const padded = spoken
    .map((seg) => ({ start: Math.max(0, seg.start - pad), end: Math.min(safeDur, seg.end + pad) }))
    .filter((seg) => seg.end - seg.start >= MIN_KEEP_SEC);
  const kept = mergeNormalizedIntervals(padded, MERGE_GAP_SEC);
  if (kept.length === 0) {
    const full = round3(safeDur);
    return { keepSegments: [{ startSec: 0, endSec: full, durationSec: full }], trimmedDurationSec: full, silenceRemovedSec: 0, silenceCount: mergedSilences.length };
  }
  const keepSegments: OralKeepSegment[] = kept.map((seg) => {
    const startSec = round3(seg.start);
    const endSec = round3(seg.end);
    return { startSec, endSec, durationSec: round3(Math.max(0, endSec - startSec)) };
  });
  const trimmedDurationSec = round3(keepSegments.reduce((sum, seg) => sum + seg.durationSec, 0));
  return { keepSegments, trimmedDurationSec, silenceRemovedSec: round3(Math.max(0, safeDur - trimmedDurationSec)), silenceCount: mergedSilences.length };
}

export function parseSilenceDetectStderr(stderr: string, durationSec: number): SilenceInterval[] {
  const intervals: SilenceInterval[] = [];
  let openStart: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = SILENCE_START_RE.exec(line);
    if (startMatch?.[1]) {
      const val = Number(startMatch[1]);
      if (Number.isFinite(val)) openStart = val;
      continue;
    }
    const endMatch = SILENCE_END_RE.exec(line);
    if (endMatch?.[1]) {
      const end = Number(endMatch[1]);
      if (Number.isFinite(end)) {
        intervals.push({ start: openStart ?? 0, end });
        openStart = null;
      }
    }
  }
  if (openStart !== null && durationSec > openStart) intervals.push({ start: openStart, end: durationSec });
  return intervals;
}

export async function detectSilenceKeepSegments(
  filePath: string,
  mode: OralSilenceMode,
  durationSec: number,
  ffmpegPath = 'ffmpeg',
): Promise<SilenceAnalysisResult> {
  const preset = SILENCE_PRESETS[mode];
  try {
    const { stderr } = await execMediaTool(ffmpegPath, [
      '-hide_banner', '-nostats', '-i', assertSafePath(filePath, 'filePath'), '-vn',
      '-af', `silencedetect=noise=${preset.noiseDb}dB:d=${preset.minDurSec.toFixed(2)}`, '-f', 'null', '-',
    ]);
    return computeKeepSegmentsFromSilences(durationSec, parseSilenceDetectStderr(stderr, durationSec), preset.padSec);
  } catch (error) {
    if (error instanceof Error && /does not contain any stream|Output file #0/i.test(error.message)) {
      return computeKeepSegmentsFromSilences(durationSec, [], preset.padSec);
    }
    throw error;
  }
}

export async function extractSampleKeyframes(
  filePath: string,
  durationSec: number,
  outDir: string,
  count = 4,
  ffmpegPath = 'ffmpeg',
): Promise<string[]> {
  const safePath = assertSafePath(filePath, 'filePath');
  const safeOutDir = assertSafePath(outDir, 'outDir');
  await mkdir(safeOutDir, { recursive: true });
  const targetCount = Math.max(1, Math.min(4, Math.floor(count)));
  const safeDur = Math.max(0.2, durationSec);
  const paths: string[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const ts = Math.min(Math.max(0, safeDur - 0.1), safeDur * ((i + 0.5) / targetCount));
    const outPath = join(safeOutDir, `keyframe-${i + 1}.jpg`);
    await execMediaTool(ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-y', '-ss', ts.toFixed(3),
      '-i', safePath, '-frames:v', '1', '-vf', 'scale=512:-2', '-q:v', '4', outPath,
    ]);
    const info = await stat(outPath).catch(() => null);
    if (info && info.size > 0) paths.push(outPath);
  }
  return paths;
}

export async function extractMonoAudioForAsr(
  filePath: string,
  outPath: string,
  ffmpegPath = 'ffmpeg',
): Promise<boolean> {
  try {
    const safeOut = assertSafePath(outPath, 'outPath');
    await execMediaTool(ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', assertSafePath(filePath, 'filePath'),
      '-vn', '-t', '180', '-ac', '1', '-ar', '16000', '-b:a', '32k', '-c:a', 'libmp3lame', safeOut,
    ]);
    const info = await stat(safeOut).catch(() => null);
    return Boolean(info && info.size > 0);
  } catch {
    return false;
  }
}
