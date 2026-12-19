// Watermark-free FFmpeg post-prod processor with synced voiceover slots and non-overlapping ASS.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  buildAssSubtitles,
  computeEndingCardWindow,
  wrapEndingCardText,
  type ConcatShotInput,
} from '../ffmpeg/command-builder.js';
import type { FfmpegExecutor } from '../ffmpeg/runner.js';
import type { MediaPersister } from '../media-persister.js';
import type {
  PersistedSegmentMedia,
  PostProdComposeInput,
  PostProdComposeResult,
  PostProdProcessor,
} from './types.js';

export interface VoiceoverSlot {
  audioPath?: string;
  durationSec: number;
}

export function buildSyncedVoiceoverConcatArgs(
  slots: readonly VoiceoverSlot[],
  outputPath: string,
): string[] {
  const args: string[] = ['-hide_banner', '-loglevel', 'error', '-y'];
  const filterParts: string[] = [];
  const concatLabels: string[] = [];
  let inputIdx = 0;
  slots.forEach((slot, idx) => {
    const dur = Math.max(0.5, slot.durationSec).toFixed(3);
    if (slot.audioPath) {
      args.push('-i', slot.audioPath);
      filterParts.push(
        `[${inputIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${dur},atrim=0:${dur},asetpts=PTS-STARTPTS[va${idx}]`,
      );
      inputIdx += 1;
    } else {
      filterParts.push(
        `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:${dur},asetpts=PTS-STARTPTS[va${idx}]`,
      );
    }
    concatLabels.push(`[va${idx}]`);
  });
  const finalMap = slots.length === 1 ? '[va0]' : '[aout]';
  if (slots.length > 1) {
    filterParts.push(`${concatLabels.join('')}concat=n=${slots.length}:v=0:a=1[aout]`);
  }
  args.push('-filter_complex', filterParts.join(';'), '-map', finalMap, '-c:a', 'aac', '-b:a', '128k', outputPath);
  return args;
}

async function prepareVoiceoverTrack(
  dir: string,
  segments: readonly PersistedSegmentMedia[],
  mediaPersister: MediaPersister,
  ffmpeg: FfmpegExecutor,
  userId: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const hasAnyAudio = segments.some((s) => typeof s.audioUrl === 'string' && s.audioUrl.length > 0);
  if (!hasAnyAudio) return undefined;
  const slots: VoiceoverSlot[] = [];
  for (const seg of segments) {
    if (typeof seg.audioUrl === 'string' && seg.audioUrl.length > 0) {
      const dest = join(dir, `audio-${seg.segmentIndex}.mp3`);
      await mediaPersister.downloadToFile(seg.audioUrl, dest, signal, userId);
      slots.push({ audioPath: dest, durationSec: seg.durationSec });
    } else {
      slots.push({ durationSec: seg.durationSec });
    }
  }
  if (slots.length === 1 && slots[0]?.audioPath) {
    return slots[0].audioPath;
  }
  const mergedPath = join(dir, 'audio-merged.m4a');
  await ffmpeg.run(buildSyncedVoiceoverConcatArgs(slots, mergedPath), { signal });
  return mergedPath;
}

async function prepareBaseVideo(
  dir: string,
  input: PostProdComposeInput,
  mediaPersister: MediaPersister,
  ffmpeg: FfmpegExecutor,
): Promise<string> {
  const clipInputs: ConcatShotInput[] = [];
  for (const seg of input.segments) {
    const localVideo = join(dir, `segment-${seg.segmentIndex}.mp4`);
    await mediaPersister.downloadToFile(seg.videoUrl, localVideo, input.signal, input.userId);
    clipInputs.push({ path: localVideo, durationSec: seg.durationSec, hasAudio: false });
  }
  if (clipInputs.length === 1 && clipInputs[0]) return clipInputs[0].path;
  const concatPath = join(dir, 'concat.mp4');
  await ffmpeg.concatShots(
    { shots: clipInputs, outputPath: concatPath, aspectRatio: input.aspectRatio },
    { signal: input.signal },
  );
  return concatPath;
}

async function prepareSubtitles(
  dir: string,
  input: PostProdComposeInput,
  maxEndSec?: number,
): Promise<string | undefined> {
  if (!input.enableSubtitle || !(input.subtitleConfig?.enabled ?? true)) return undefined;
  const ass = buildAssSubtitles(
    input.segments.map((seg) => ({ durationSec: seg.durationSec, text: seg.subtitleText })),
    input.aspectRatio,
    input.subtitleConfig,
    maxEndSec !== undefined ? { maxEndSec } : undefined,
  );
  if (ass.length === 0) return undefined;
  const assPath = join(dir, 'subtitles.ass');
  await writeFile(assPath, ass, 'utf8');
  return assPath;
}

async function prepareEndingCardFile(dir: string, rawText?: string): Promise<string | undefined> {
  const wrapped = rawText?.trim() ? wrapEndingCardText(rawText, 18) : '';
  if (wrapped.length === 0) return undefined;
  const filePath = join(dir, 'ending-card.txt');
  await writeFile(filePath, wrapped, 'utf8');
  return filePath;
}

async function persistFinalArtifacts(
  finalVideoPath: string,
  coverPath: string,
  input: PostProdComposeInput,
  mediaPersister: MediaPersister,
): Promise<PostProdComposeResult> {
  const [videoBuffer, coverBuffer] = await Promise.all([readFile(finalVideoPath), readFile(coverPath)]);
  const [persistedVideo, persistedCover] = await Promise.all([
    mediaPersister.persistBuffer({
      buffer: videoBuffer, userId: input.userId, workflowId: input.workflowId, extension: 'mp4', contentType: 'video/mp4',
    }),
    mediaPersister.persistBuffer({
      buffer: coverBuffer, userId: input.userId, workflowId: input.workflowId, extension: 'webp', contentType: 'image/webp',
    }),
  ]);
  return {
    finalVideoUrl: persistedVideo.publicUrl,
    coverUrl: persistedCover.publicUrl,
    finalVideoKey: persistedVideo.storageKey,
    coverKey: persistedCover.storageKey,
  };
}

export class FfmpegPostProdProcessor implements PostProdProcessor {
  private readonly ffmpeg: FfmpegExecutor;
  private readonly mediaPersister: MediaPersister;

  constructor(ffmpeg: FfmpegExecutor, mediaPersister: MediaPersister) {
    this.ffmpeg = ffmpeg;
    this.mediaPersister = mediaPersister;
  }

  compose(input: PostProdComposeInput): Promise<PostProdComposeResult> {
    if (input.segments.length === 0) throw new Error('Post-production requires at least one generated segment');
    return this.ffmpeg.withTempWorkspace(`yusan-${input.workflowId}`, async (dir) => {
      const totalDurationSec = input.segments.reduce((sum, s) => sum + s.durationSec, 0);
      const endingCardTextFilePath = await prepareEndingCardFile(dir, input.endingCardText);
      const maxSubEndSec = endingCardTextFilePath ? computeEndingCardWindow(totalDurationSec).startSec : undefined;
      try {
        const baseVideoPath = await prepareBaseVideo(dir, input, this.mediaPersister, this.ffmpeg);
        const subtitlePath = await prepareSubtitles(dir, input, maxSubEndSec);
        const voiceoverAudioPath = await prepareVoiceoverTrack(
          dir, input.segments, this.mediaPersister, this.ffmpeg, input.userId, input.signal,
        );
        const bgmAudioPath = input.bgmUrl ? join(dir, 'bgm.mp3') : undefined;
        if (input.bgmUrl && bgmAudioPath) {
          await this.mediaPersister.downloadToFile(input.bgmUrl, bgmAudioPath, input.signal, input.userId);
        }
        const needsOverlayOrMix = Boolean(subtitlePath || voiceoverAudioPath || bgmAudioPath || endingCardTextFilePath);
        const finalVideoPath = needsOverlayOrMix ? join(dir, 'final.mp4') : baseVideoPath;
        if (needsOverlayOrMix) {
          await this.ffmpeg.postProduce(
            {
              inputVideoPath: baseVideoPath, outputPath: finalVideoPath, aspectRatio: input.aspectRatio,
              totalDurationSec, subtitlePath, voiceoverAudioPath, bgmAudioPath, endingCardTextFilePath,
            },
            { signal: input.signal },
          );
        }
        const coverPath = join(dir, 'cover.webp');
        await this.ffmpeg.extractCover(
          { inputPath: finalVideoPath, outputPath: coverPath, aspectRatio: input.aspectRatio },
          { signal: input.signal },
        );
        return await persistFinalArtifacts(finalVideoPath, coverPath, input, this.mediaPersister);
      } finally {
        if (endingCardTextFilePath) {
          await rm(endingCardTextFilePath, { force: true }).catch(() => undefined);
        }
      }
    });
  }
}
