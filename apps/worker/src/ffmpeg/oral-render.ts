// Single-pass FFmpeg composer for talking-head silence cutting, ASS overlays, subtitles, and cover.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { OralEditScript, OralKeepSegment, SubtitleConfig } from '@yusan/shared';
import { escapeFilterPath } from './command-builder.js';
import { buildOralOverlaysAss, buildTimedAssSubtitles } from './oral-overlay-ass.js';

const CONTROL_CHAR_RE = /[\0\r\n]/;
const PROGRESS_TIME_RE = /time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/;
const MIN_EFFECTIVE_CUT_SEC = 0.2;
const AUDIO_FADE_SEC = 0.015;
const INLINE_FILTER_LIMIT = 16_000;
const MAX_STDERR_CHARS = 8192;

export interface RenderOralEditParams {
  sourcePath: string;
  outputPath: string;
  coverPath: string;
  tempDir: string;
  width: number;
  height: number;
  hasAudio: boolean;
  cutSilence: boolean;
  keepSegments: readonly OralKeepSegment[];
  sourceDurationSec?: number;
  editScript: OralEditScript;
  enableSubtitle: boolean;
  subtitleConfig?: SubtitleConfig | null;
  ffmpegPath?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void | Promise<void>;
}

export interface RenderOralEditResult {
  outputPath: string;
  coverPath: string;
  trimmedDurationSec: number;
  usedSilenceCut: boolean;
}

export interface OralFilterGraphSpec {
  filterGraph: string;
  videoMap: string;
  audioMap: string | null;
}

const toEvenDimension = (value: number): number => Math.max(2, Math.floor(Math.max(2, Math.round(value)) / 2) * 2);

function assertSafeArg(value: string, label: string): string {
  if (value.trim().length === 0 || CONTROL_CHAR_RE.test(value)) {
    throw new Error(`Invalid FFmpeg argument for ${label}`);
  }
  return value;
}

function selectEffectiveCutSegments(
  cutSilence: boolean,
  keepSegments: readonly OralKeepSegment[],
  sourceDurationSec?: number,
): { apply: boolean; segments: OralKeepSegment[]; trimmedDurationSec: number } {
  const valid = keepSegments.filter((seg) => seg.endSec - seg.startSec >= 0.05);
  const keepSum = valid.reduce((sum, seg) => sum + (seg.endSec - seg.startSec), 0);
  if (!cutSilence || valid.length === 0) {
    return { apply: false, segments: [], trimmedDurationSec: Math.max(0.1, sourceDurationSec ?? keepSum) };
  }
  let removed = valid[0]?.startSec ?? 0;
  for (let i = 1; i < valid.length; i += 1) {
    removed += Math.max(0, (valid[i]?.startSec ?? 0) - (valid[i - 1]?.endSec ?? 0));
  }
  if (sourceDurationSec && sourceDurationSec > 0) {
    removed += Math.max(0, sourceDurationSec - (valid[valid.length - 1]?.endSec ?? 0));
  }
  if (removed < MIN_EFFECTIVE_CUT_SEC) {
    return { apply: false, segments: [], trimmedDurationSec: Math.max(0.1, sourceDurationSec ?? keepSum) };
  }
  return { apply: true, segments: valid, trimmedDurationSec: Math.round(keepSum * 1000) / 1000 };
}

function buildSegmentTrimFilters(
  segments: readonly OralKeepSegment[],
  hasAudio: boolean,
): { parts: string[]; videoLabel: string; audioLabel: string | null } {
  const parts: string[] = [];
  const concatInputs: string[] = [];
  segments.forEach((seg, idx) => {
    const start = Math.max(0, seg.startSec).toFixed(3);
    const end = Math.max(seg.startSec + 0.05, seg.endSec).toFixed(3);
    const dur = Math.max(0.05, seg.endSec - seg.startSec);
    parts.push(`[0:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS[v${idx}]`);
    if (hasAudio) {
      const fade = Math.min(AUDIO_FADE_SEC, dur / 4);
      const fadeSuffix = fade >= 0.002
        ? `,afade=t=in:st=0:d=${fade.toFixed(4)},afade=t=out:st=${Math.max(0, dur - fade).toFixed(4)}:d=${fade.toFixed(4)}`
        : '';
      parts.push(`[0:a]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS${fadeSuffix}[a${idx}]`);
      concatInputs.push(`[v${idx}][a${idx}]`);
    } else {
      concatInputs.push(`[v${idx}]`);
    }
  });
  if (segments.length === 1) return { parts, videoLabel: '[v0]', audioLabel: hasAudio ? '[a0]' : null };
  parts.push(`${concatInputs.join('')}concat=n=${segments.length}:v=1:a=${hasAudio ? 1 : 0}[vcut]${hasAudio ? '[acut]' : ''}`);
  return { parts, videoLabel: '[vcut]', audioLabel: hasAudio ? '[acut]' : null };
}

export function buildOralFilterGraph(options: {
  width: number;
  height: number;
  hasAudio: boolean;
  cutSegments: readonly OralKeepSegment[];
  overlayAssPath?: string;
  subtitleAssPath?: string;
}): OralFilterGraphSpec {
  const postChain = [`scale=${toEvenDimension(options.width)}:${toEvenDimension(options.height)}`, 'setsar=1'];
  if (options.overlayAssPath) postChain.push(`ass='${escapeFilterPath(options.overlayAssPath)}'`);
  if (options.subtitleAssPath) postChain.push(`ass='${escapeFilterPath(options.subtitleAssPath)}'`);
  postChain.push('format=yuv420p');
  if (options.cutSegments.length > 0) {
    const trimmed = buildSegmentTrimFilters(options.cutSegments, options.hasAudio);
    trimmed.parts.push(`${trimmed.videoLabel}${postChain.join(',')}[vout]`);
    return { filterGraph: trimmed.parts.join(';'), videoMap: '[vout]', audioMap: trimmed.audioLabel };
  }
  return { filterGraph: `[0:v]${postChain.join(',')}[vout]`, videoMap: '[vout]', audioMap: options.hasAudio ? '0:a' : null };
}

function attachStderrMonitor(
  proc: ReturnType<typeof spawn>,
  expectedDurationSec: number,
  onProgress: ((percent: number) => void | Promise<void>) | undefined,
  onStderr: (next: string) => void,
): void {
  let stderr = '';
  let lastPct = 10;
  proc.stderr?.on('data', (buf: Buffer) => {
    const text = buf.toString('utf8');
    const combined = stderr + text;
    stderr = combined.length <= MAX_STDERR_CHARS ? combined : combined.slice(combined.length - MAX_STDERR_CHARS);
    onStderr(stderr);
    if (!onProgress || expectedDurationSec <= 0) return;
    const match = PROGRESS_TIME_RE.exec(text);
    if (!match?.[1] || !match[2] || !match[3]) return;
    const secs = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    const pct = Math.max(10, Math.min(92, Math.round(10 + (secs / expectedDurationSec) * 82)));
    if (pct > lastPct) {
      lastPct = pct;
      void Promise.resolve(onProgress(pct)).catch(() => {});
    }
  });
}

function spawnFfmpegOral(
  ffmpegPath: string,
  args: readonly string[],
  timeoutMs: number,
  expectedDurationSec: number,
  signal?: AbortSignal,
  onProgress?: (percent: number) => void | Promise<void>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(assertSafeArg(ffmpegPath, 'ffmpegPath'), [...args], {
      shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    let settled = false;
    let timedOut = false;
    const finish = (err?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve();
    };
    const onAbort = (): void => {
      proc.kill('SIGTERM');
      finish(new Error('Oral-edit FFmpeg execution aborted'));
    };
    const timer = setTimeout(() => { timedOut = true; proc.kill('SIGTERM'); }, Math.max(5000, timeoutMs));
    timer.unref();
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    attachStderrMonitor(proc, expectedDurationSec, onProgress, (s) => { stderr = s; });
    proc.on('error', (err) => finish(new Error(`Failed to spawn FFmpeg: ${err.message}`)));
    proc.on('close', (code) => {
      if (timedOut) finish(new Error(`Oral-edit FFmpeg timed out after ${timeoutMs}ms`));
      else if (code !== 0) finish(new Error(`Oral-edit FFmpeg failed (exit ${String(code)}): ${stderr.trim()}`));
      else finish();
    });
  });
}

async function writeOralAssFiles(
  params: RenderOralEditParams,
  evenW: number,
  evenH: number,
): Promise<{ overlayAssPath?: string; subtitleAssPath?: string }> {
  const dims = { width: evenW, height: evenH };
  let overlayAssPath: string | undefined;
  let subtitleAssPath: string | undefined;
  if (params.editScript.overlays.length > 0) {
    const ass = buildOralOverlaysAss(params.editScript, dims);
    if (ass.length > 0) {
      overlayAssPath = join(params.tempDir, 'oral-overlays.ass');
      await writeFile(overlayAssPath, ass, 'utf8');
    }
  }
  if (params.enableSubtitle && params.editScript.subtitles.length > 0) {
    const ass = buildTimedAssSubtitles(params.editScript.subtitles, dims, params.subtitleConfig);
    if (ass.length > 0) {
      subtitleAssPath = join(params.tempDir, 'oral-subtitles.ass');
      await writeFile(subtitleAssPath, ass, 'utf8');
    }
  }
  return { overlayAssPath, subtitleAssPath };
}

export async function renderOralEditVideo(params: RenderOralEditParams): Promise<RenderOralEditResult> {
  const sourcePath = assertSafeArg(params.sourcePath, 'sourcePath');
  const outputPath = assertSafeArg(params.outputPath, 'outputPath');
  const coverPath = assertSafeArg(params.coverPath, 'coverPath');
  const ffmpegPath = params.ffmpegPath ?? 'ffmpeg';
  await Promise.all([mkdir(params.tempDir, { recursive: true }), mkdir(dirname(outputPath), { recursive: true }), mkdir(dirname(coverPath), { recursive: true })]);
  const evenW = toEvenDimension(params.width);
  const evenH = toEvenDimension(params.height);
  const cutPlan = selectEffectiveCutSegments(params.cutSilence, params.keepSegments, params.sourceDurationSec);
  const { overlayAssPath, subtitleAssPath } = await writeOralAssFiles(params, evenW, evenH);
  const graph = buildOralFilterGraph({ width: evenW, height: evenH, hasAudio: params.hasAudio, cutSegments: cutPlan.apply ? cutPlan.segments : [], overlayAssPath, subtitleAssPath });
  const args: string[] = ['-hide_banner', '-y', '-i', sourcePath];
  if (graph.filterGraph.length <= INLINE_FILTER_LIMIT) {
    args.push('-filter_complex', graph.filterGraph);
  } else {
    const scriptPath = join(params.tempDir, 'oral-filter.txt');
    await writeFile(scriptPath, graph.filterGraph, 'utf8');
    args.push('-filter_complex_script', scriptPath);
  }
  args.push('-map', graph.videoMap, ...(graph.audioMap ? ['-map', graph.audioMap] : ['-an']));
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p');
  if (graph.audioMap) args.push('-c:a', 'aac', '-b:a', '128k');
  args.push('-movflags', '+faststart', outputPath);
  await params.onProgress?.(10);
  await spawnFfmpegOral(ffmpegPath, args, params.timeoutMs ?? 300_000, cutPlan.trimmedDurationSec, params.signal, params.onProgress);
  await params.onProgress?.(94);
  const coverTs = Math.min(0.5, Math.max(0, cutPlan.trimmedDurationSec * 0.25));
  await spawnFfmpegOral(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', coverTs.toFixed(3), '-i', outputPath, '-frames:v', '1', '-q:v', '3', coverPath], 30_000, 0, params.signal);
  await params.onProgress?.(100);
  return { outputPath, coverPath, trimmedDurationSec: cutPlan.trimmedDurationSec, usedSilenceCut: cutPlan.apply };
}
