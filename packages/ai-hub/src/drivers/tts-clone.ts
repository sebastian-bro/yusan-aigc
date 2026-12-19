// SSRF-guarded MiniMax and OpenAI-compatible multipart voice cloning helpers for TTS drivers.
import { randomBytes } from 'node:crypto';
import { AiHubError } from '../errors.js';
import { safeFetch } from '../http-guard.js';
import type { ChannelConfig, VoiceCloneRequest, VoiceCloneResult } from '../types.js';
import {
  DEFAULT_TIMEOUT_MS,
  buildAuthHeaders,
  buildEndpointUrl,
  buildGuardOptions,
  classifyHttpError,
  createTimeoutController,
  readErrorDetail,
  requestJson,
} from './http.js';
import { detectAudioMime, isRecord, readExtraString, readString } from './parsers.js';
import type { DriverExecutionOptions } from './types.js';

const DEFAULT_PREVIEW_TEXT = '您好，这是为您克隆的专属门店口播试听音色。';
const HEX_PATTERN = /^[0-9a-fA-F]+$/;

function assertMiniMaxOk(payload: Record<string, unknown>, channelId: string): void {
  const baseResp = payload.base_resp;
  if (!isRecord(baseResp)) {
    return;
  }
  const statusCode = baseResp.status_code;
  if (typeof statusCode === 'number' && statusCode !== 0) {
    throw new AiHubError(
      'UPSTREAM_SERVER_ERROR',
      readString(baseResp, 'status_msg') ?? `MiniMax 声音克隆失败(${statusCode})`,
      { retryable: statusCode >= 1000, channelId },
    );
  }
}

function decodeHexOrBase64(rawAudio: string | undefined): string | undefined {
  if (rawAudio === undefined) {
    return undefined;
  }
  if (HEX_PATTERN.test(rawAudio) && rawAudio.length % 2 === 0) {
    return Buffer.from(rawAudio, 'hex').toString('base64');
  }
  return rawAudio;
}

async function postMultipartJson(
  channel: ChannelConfig,
  path: string,
  formData: FormData,
  options?: DriverExecutionOptions,
): Promise<Record<string, unknown>> {
  const timeoutMs = options?.timeoutMs ?? channel.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = buildEndpointUrl(channel.baseUrl, path);
  const { signal, cleanup } = createTimeoutController(timeoutMs, options?.signal);
  try {
    const response = await safeFetch(url, {
      method: 'POST',
      headers: buildAuthHeaders(channel),
      body: formData,
      ...buildGuardOptions(signal, options),
    });
    if (!response.ok) {
      throw classifyHttpError(response.status, channel.id, await readErrorDetail(response));
    }
    const json: unknown = await response.json();
    if (!isRecord(json)) {
      throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '声音克隆接口返回非对象 JSON 响应', {
        channelId: channel.id,
      });
    }
    return json;
  } catch (error) {
    if (error instanceof AiHubError) {
      throw error;
    }
    throw new AiHubError('UPSTREAM_TIMEOUT', '声音克隆网络请求超时或中断', {
      retryable: true,
      channelId: channel.id,
      cause: error,
    });
  } finally {
    cleanup();
  }
}

function extractMiniMaxFileId(payload: Record<string, unknown>): string | undefined {
  const fileObj = payload.file;
  if (isRecord(fileObj)) {
    const id = fileObj.file_id;
    if (typeof id === 'string' && id.length > 0) return id;
    if (typeof id === 'number' && Number.isFinite(id)) return String(id);
  }
  const direct = payload.file_id;
  if (typeof direct === 'string' && direct.length > 0) return direct;
  if (typeof direct === 'number' && Number.isFinite(direct)) return String(direct);
  return undefined;
}

async function uploadMiniMaxSampleFile(
  channel: ChannelConfig,
  request: VoiceCloneRequest,
  options?: DriverExecutionOptions,
): Promise<string> {
  const uploadForm = new FormData();
  uploadForm.append('purpose', 'voice_clone');
  uploadForm.append(
    'file',
    new Blob([new Uint8Array(request.audioBuffer)], { type: request.mimeType }),
    request.fileName,
  );
  const uploadPath = readExtraString(channel, 'uploadPath') ?? '/v1/files/upload';
  const uploadPayload = await postMultipartJson(channel, uploadPath, uploadForm, options);
  assertMiniMaxOk(uploadPayload, channel.id);
  const fileId = extractMiniMaxFileId(uploadPayload);
  if (fileId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'MiniMax 文件上传响应缺少 file_id', {
      channelId: channel.id,
    });
  }
  return fileId;
}

async function cloneMiniMaxVoice(
  channel: ChannelConfig,
  request: VoiceCloneRequest,
  options?: DriverExecutionOptions,
): Promise<VoiceCloneResult> {
  const fileId = await uploadMiniMaxSampleFile(channel, request, options);
  const generatedVoiceId = `yusan_v_${randomBytes(8).toString('hex')}`;
  const clonePath = readExtraString(channel, 'clonePath') ?? '/v1/voice_clone';
  const clonePayload = await requestJson({
    channel,
    path: clonePath,
    method: 'POST',
    body: {
      file_id: fileId,
      voice_id: generatedVoiceId,
      text: request.previewText ?? DEFAULT_PREVIEW_TEXT,
      model: channel.model,
    },
    options,
  });
  assertMiniMaxOk(clonePayload, channel.id);
  const data = isRecord(clonePayload.data) ? clonePayload.data : clonePayload;
  const providerVoiceId = readString(clonePayload, 'voice_id') ?? readString(data, 'voice_id') ?? generatedVoiceId;
  const previewAudioUrl = readString(clonePayload, 'demo_audio') ?? readString(data, 'demo_audio') ?? readString(data, 'audio_url');
  const previewAudioBase64 = decodeHexOrBase64(readString(data, 'audio') ?? readString(clonePayload, 'audio_base64'));
  return {
    providerVoiceId,
    previewAudioUrl,
    previewAudioBase64,
    previewMimeType: detectAudioMime(
      readString(clonePayload, 'preview_mime_type') ?? readString(data, 'mime_type'),
      previewAudioBase64,
      previewAudioUrl,
    ),
  };
}

async function cloneGenericVoice(
  channel: ChannelConfig,
  request: VoiceCloneRequest,
  options?: DriverExecutionOptions,
): Promise<VoiceCloneResult> {
  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(request.audioBuffer)], { type: request.mimeType }),
    request.fileName,
  );
  form.append('name', request.voiceName);
  form.append('model', channel.model);
  if (request.previewText !== undefined && request.previewText.trim().length > 0) {
    form.append('preview_text', request.previewText.trim());
  }
  const clonePath = readExtraString(channel, 'clonePath') ?? '/audio/voices/clone';
  const payload = await postMultipartJson(channel, clonePath, form, options);
  const data = isRecord(payload.data) ? payload.data : payload;
  const providerVoiceId =
    readString(data, 'voice_id') ??
    readString(data, 'provider_voice_id') ??
    readString(data, 'id') ??
    readString(payload, 'voice_id') ??
    readString(payload, 'id');
  if (providerVoiceId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '声音克隆接口未返回有效音色编号', {
      channelId: channel.id,
    });
  }
  const previewAudioUrl =
    readString(data, 'preview_audio_url') ?? readString(data, 'audio_url') ?? readString(data, 'demo_audio');
  const previewAudioBase64 = readString(data, 'preview_audio_base64') ?? readString(data, 'audio_base64');
  const previewMimeType = detectAudioMime(
    readString(data, 'preview_mime_type') ?? readString(data, 'mime_type'),
    previewAudioBase64,
    previewAudioUrl,
  );
  return { providerVoiceId, previewAudioUrl, previewAudioBase64, previewMimeType };
}

async function cloneFishVoice(
  channel: ChannelConfig,
  request: VoiceCloneRequest,
  options?: DriverExecutionOptions,
): Promise<VoiceCloneResult> {
  const form = new FormData();
  form.append('type', 'tts');
  form.append('train_mode', 'fast');
  form.append('visibility', 'private');
  form.append('title', request.voiceName);
  form.append(
    'voices',
    new Blob([new Uint8Array(request.audioBuffer)], { type: request.mimeType }),
    request.fileName,
  );
  if (request.previewText !== undefined && request.previewText.trim().length > 0) {
    form.append('texts', request.previewText.trim());
  }
  const clonePath = readExtraString(channel, 'clonePath') ?? '/model';
  const payload = await postMultipartJson(channel, clonePath, form, options);
  const providerVoiceId =
    readString(payload, '_id') ?? readString(payload, 'id') ?? readString(payload, 'voice_id');
  if (providerVoiceId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'Fish Audio 声音克隆响应缺少模型编号', {
      channelId: channel.id,
    });
  }
  const previewAudioUrl = readString(payload, 'preview_audio_url') ?? readString(payload, 'audio_url');
  return {
    providerVoiceId,
    previewAudioUrl,
    previewMimeType: detectAudioMime(readString(payload, 'preview_mime_type'), undefined, previewAudioUrl),
  };
}

export function cloneTtsVoice(
  channel: ChannelConfig,
  request: VoiceCloneRequest,
  options?: DriverExecutionOptions,
): Promise<VoiceCloneResult> {
  const protocol = readExtraString(channel, 'protocol') ?? 'openai';
  if (protocol === 'minimax') return cloneMiniMaxVoice(channel, request, options);
  if (protocol === 'fish') return cloneFishVoice(channel, request, options);
  return cloneGenericVoice(channel, request, options);
}
