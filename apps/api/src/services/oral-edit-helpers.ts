// Media probing, keyframe extraction, and multimodal inline-media helpers for oral-edit service.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { InlineMediaAttachment } from '@yusan/ai-hub';
import type { AspectRatio, OralKeepSegment, OralSilenceMode } from '@yusan/shared';
import {
  detectSilenceKeepSegments,
  extractMonoAudioForAsr,
  extractSampleKeyframes,
  probeVideoMetadata,
} from '@yusan/worker';
import { AppError } from '../lib/errors.js';
import { extractOwnStorageKey } from '../lib/storage-url.js';
import type { ApiEnv } from './env.js';
import { resolveFfprobePath } from './oral-edit-runner.js';
import { buildSafeStorageKey, validateUploadBuffer } from './storage-magic.js';
import type { StoragePort } from './storage.service.js';

export const ORAL_MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export interface AnalyzedUploadResult {
  safeFileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  publicUrl: string;
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: AspectRatio;
  keepSegments: OralKeepSegment[];
  trimmedDurationSec: number;
  silenceRemovedSec: number;
  silenceCount: number;
  keyframeUrls: string[];
  uploadedKeys: string[];
}

async function uploadExtractedKeyframes(params: {
  userId: string;
  projectId: string;
  kfPaths: readonly string[];
  storage: StoragePort;
  uploadedKeys: string[];
}): Promise<string[]> {
  const keyframeUrls: string[] = [];
  for (let i = 0; i < params.kfPaths.length; i += 1) {
    const kfBuf = await readFile(params.kfPaths[i]!);
    const kfKey = `users/${params.userId}/outputs/oral-${params.projectId}/kf-${i + 1}.jpg`;
    keyframeUrls.push(await params.storage.putRawObject(kfKey, kfBuf, 'image/jpeg'));
    params.uploadedKeys.push(kfKey);
  }
  return keyframeUrls;
}

export async function analyzeUploadedOralVideo(params: {
  userId: string;
  projectId: string;
  fileName: string;
  buffer: Buffer;
  silenceMode: OralSilenceMode;
  ffmpegPath: string;
  storage: StoragePort;
}): Promise<AnalyzedUploadResult> {
  const validated = validateUploadBuffer(params.buffer, params.fileName, ORAL_MAX_VIDEO_BYTES);
  if (validated.kind !== 'VIDEO') {
    throw new AppError('UPLOAD_INVALID_FORMAT', '请上传 MP4、MOV 或 WebM 格式的口播视频文件。');
  }
  const uploadedKeys: string[] = [];
  const workDir = await mkdtemp(path.join(tmpdir(), 'yusan-oral-upload-'));
  try {
    const storageKey = buildSafeStorageKey(params.userId, 'uploads', validated.extension);
    const publicUrl = await params.storage.putRawObject(storageKey, params.buffer, validated.mimeType);
    uploadedKeys.push(storageKey);

    const videoPath = path.join(workDir, `source.${validated.extension}`);
    await writeFile(videoPath, params.buffer);
    const meta = await probeVideoMetadata(videoPath, resolveFfprobePath(params.ffmpegPath));
    const silence = await detectSilenceKeepSegments(videoPath, params.silenceMode, meta.durationSec, params.ffmpegPath);
    const kfPaths = await extractSampleKeyframes(videoPath, meta.durationSec, path.join(workDir, 'kf'), 4, params.ffmpegPath);
    const keyframeUrls = await uploadExtractedKeyframes({
      userId: params.userId, projectId: params.projectId, kfPaths, storage: params.storage, uploadedKeys,
    });
    return {
      safeFileName: validated.safeFileName, mimeType: validated.mimeType, sizeBytes: validated.sizeBytes,
      storageKey, publicUrl, durationSec: meta.durationSec, width: meta.width, height: meta.height,
      aspectRatio: meta.aspectRatio, keepSegments: silence.keepSegments, trimmedDurationSec: silence.trimmedDurationSec,
      silenceRemovedSec: silence.silenceRemovedSec, silenceCount: silence.silenceCount, keyframeUrls, uploadedKeys,
    };
  } catch (err) {
    for (const key of uploadedKeys) await params.storage.deleteKey(key).catch(() => undefined);
    if (err instanceof AppError) throw err;
    throw new AppError('VIDEO_ANALYZE_FAILED');
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function reanalyzeStoredOralSilence(params: {
  userId: string;
  sourceVideoUrl: string;
  sourceDurationSec: number;
  silenceMode: OralSilenceMode;
  env: ApiEnv;
  storage: StoragePort;
}) {
  const sourceKey = extractOwnStorageKey(params.sourceVideoUrl, params.env);
  if (!sourceKey || !sourceKey.startsWith(`users/${params.userId}/`)) {
    throw new AppError('ASSET_NOT_FOUND', '未找到对应的源口播视频文件。');
  }
  const workDir = await mkdtemp(path.join(tmpdir(), 'yusan-oral-reanalyze-'));
  try {
    const videoPath = path.join(workDir, `source${path.extname(sourceKey) || '.mp4'}`);
    await writeFile(videoPath, await params.storage.getObjectBuffer(sourceKey));
    return await detectSilenceKeepSegments(
      videoPath, params.silenceMode, params.sourceDurationSec, params.env.FFMPEG_PATH,
    );
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('VIDEO_ANALYZE_FAILED');
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function loadInlineMediaForCodeVideo(params: {
  userId: string;
  sourceVideoUrl: string;
  keyframeUrls: readonly string[];
  includeAudio: boolean;
  env: ApiEnv;
  storage: StoragePort;
}): Promise<{ inlineImages: InlineMediaAttachment[]; inlineAudio?: InlineMediaAttachment }> {
  const inlineImages: InlineMediaAttachment[] = [];
  for (const url of params.keyframeUrls.slice(0, 4)) {
    const key = extractOwnStorageKey(url, params.env);
    if (!key || !key.startsWith(`users/${params.userId}/`)) continue;
    const buf = await params.storage.getObjectBuffer(key).catch(() => null);
    if (buf && buf.length > 0) {
      inlineImages.push({ base64: buf.toString('base64'), mimeType: 'image/jpeg' });
    }
  }
  if (!params.includeAudio) return { inlineImages };

  const sourceKey = extractOwnStorageKey(params.sourceVideoUrl, params.env);
  if (!sourceKey || !sourceKey.startsWith(`users/${params.userId}/`)) return { inlineImages };
  const workDir = await mkdtemp(path.join(tmpdir(), 'yusan-oral-asr-'));
  try {
    const videoPath = path.join(workDir, `source${path.extname(sourceKey) || '.mp4'}`);
    const mp3Path = path.join(workDir, 'asr.mp3');
    await writeFile(videoPath, await params.storage.getObjectBuffer(sourceKey));
    if (!(await extractMonoAudioForAsr(videoPath, mp3Path, params.env.FFMPEG_PATH))) return { inlineImages };
    const audioBuf = await readFile(mp3Path);
    return { inlineImages, inlineAudio: { base64: audioBuf.toString('base64'), mimeType: 'audio/mpeg' } };
  } catch {
    return { inlineImages };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
