// Watermark-free FFmpeg post-prod processor skipping concat for SINGLE_CLIP and stitching MULTI_SEGMENT.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildAssSubtitles, type ConcatShotInput } from '../ffmpeg/command-builder.js';
import type { FfmpegExecutor } from '../ffmpeg/runner.js';
import type { MediaPersister } from '../media-persister.js';
import type {
  PersistedSegmentMedia,
  PostProdComposeInput,
  PostProdComposeResult,
  PostProdProcessor,
} from './types.js';

function buildAudioConcatArgs(audioPaths: readonly string[], outputPath: string): string[] {
  const args: string[] = ['-hide_banner', '-loglevel', 'error', '-y'];
  const inputs: string[] = [];
  audioPaths.forEach((filePath, idx) => {
    args.push('-i', filePath);
    inputs.push(`[${idx}:a]`);
  });
  args.push(
    '-filter_complex',
    `${inputs.join('')}concat=n=${audioPaths.length}:v=0:a=1[aout]`,
    '-map',
    '[aout]',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    outputPath,
  );
  return args;
}

async function prepareVoiceoverTrack(
  dir: string,
  segments: readonly PersistedSegmentMedia[],
  mediaPersister: MediaPersister,
  ffmpeg: FfmpegExecutor,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const audioSegs = segments.filter((s) => typeof s.audioUrl === 'string' && s.audioUrl.length > 0);
  if (audioSegs.length === 0) {
    return undefined;
  }
  const localPaths: string[] = [];
  for (const seg of audioSegs) {
    const dest = join(dir, `audio-${seg.segmentIndex}.mp3`);
    await mediaPersister.downloadToFile(seg.audioUrl ?? '', dest, signal);
    localPaths.push(dest);
  }
  if (localPaths.length === 1) {
    return localPaths[0];
  }
  const mergedPath = join(dir, 'audio-merged.m4a');
  await ffmpeg.run(buildAudioConcatArgs(localPaths, mergedPath), { signal });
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
    await mediaPersister.downloadToFile(seg.videoUrl, localVideo, input.signal);
    clipInputs.push({ path: localVideo, durationSec: seg.durationSec, hasAudio: false });
  }
  if (clipInputs.length === 1 && clipInputs[0]) {
    return clipInputs[0].path;
  }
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
): Promise<string | undefined> {
  if (!input.enableSubtitle || !(input.subtitleConfig?.enabled ?? true)) {
    return undefined;
  }
  const ass = buildAssSubtitles(
    input.segments.map((seg) => ({ durationSec: seg.durationSec, text: seg.subtitleText })),
    input.aspectRatio,
    input.subtitleConfig,
  );
  if (ass.length === 0) {
    return undefined;
  }
  const assPath = join(dir, 'subtitles.ass');
  await writeFile(assPath, ass, 'utf8');
  return assPath;
}

async function persistFinalArtifacts(
  finalVideoPath: string,
  coverPath: string,
  input: PostProdComposeInput,
  mediaPersister: MediaPersister,
): Promise<PostProdComposeResult> {
  const [videoBuffer, coverBuffer] = await Promise.all([
    readFile(finalVideoPath),
    readFile(coverPath),
  ]);
  const [persistedVideo, persistedCover] = await Promise.all([
    mediaPersister.persistBuffer({
      buffer: videoBuffer,
      userId: input.userId,
      workflowId: input.workflowId,
      extension: 'mp4',
      contentType: 'video/mp4',
    }),
    mediaPersister.persistBuffer({
      buffer: coverBuffer,
      userId: input.userId,
      workflowId: input.workflowId,
      extension: 'webp',
      contentType: 'image/webp',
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
    if (input.segments.length === 0) {
      throw new Error('Post-production requires at least one generated segment');
    }
    return this.ffmpeg.withTempWorkspace(`yusan-${input.workflowId}`, async (dir) => {
      const baseVideoPath = await prepareBaseVideo(dir, input, this.mediaPersister, this.ffmpeg);
      const subtitlePath = await prepareSubtitles(dir, input);
      const voiceoverAudioPath = await prepareVoiceoverTrack(
        dir,
        input.segments,
        this.mediaPersister,
        this.ffmpeg,
        input.signal,
      );
      const bgmAudioPath = input.bgmUrl ? join(dir, 'bgm.mp3') : undefined;
      if (input.bgmUrl && bgmAudioPath) {
        await this.mediaPersister.downloadToFile(input.bgmUrl, bgmAudioPath, input.signal);
      }
      const needsOverlayOrMix = Boolean(
        subtitlePath || voiceoverAudioPath || bgmAudioPath || input.endingCardText?.trim(),
      );
      const finalVideoPath = needsOverlayOrMix ? join(dir, 'final.mp4') : baseVideoPath;
      if (needsOverlayOrMix) {
        const totalDurationSec = input.segments.reduce((sum, s) => sum + s.durationSec, 0);
        await this.ffmpeg.postProduce(
          {
            inputVideoPath: baseVideoPath,
            outputPath: finalVideoPath,
            aspectRatio: input.aspectRatio,
            totalDurationSec,
            subtitlePath,
            voiceoverAudioPath,
            bgmAudioPath,
            endingCardText: input.endingCardText,
          },
          { signal: input.signal },
        );
      }
      const coverPath = join(dir, 'cover.webp');
      await this.ffmpeg.extractCover(
        { inputPath: finalVideoPath, outputPath: coverPath, aspectRatio: input.aspectRatio },
        { signal: input.signal },
      );
      return persistFinalArtifacts(finalVideoPath, coverPath, input, this.mediaPersister);
    });
  }
}
