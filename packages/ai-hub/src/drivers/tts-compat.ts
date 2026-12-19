// OpenAI and MiniMax-compatible audio synthesis driver for AUDIO capability.
import { AiHubError } from '../errors.js';
import type {
  AudioFormat,
  AudioSynthesizeRequest,
  AudioSynthesizeResult,
  ChannelConfig,
} from '../types.js';
import { probeEndpoint, requestBinaryOrJson, requestJson } from './http.js';
import { fetchModelsEndpoint, unsupportedModelList } from './model-list.js';
import { isRecord, readExtraString, readNumber, readString } from './parsers.js';
import { cloneTtsVoice } from './tts-clone.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

const MIME_BY_FORMAT: Record<AudioFormat, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  opus: 'audio/opus',
};

const HEX_PATTERN = /^[0-9a-fA-F]+$/;

function resolveAudioFormat(format: AudioFormat | undefined): AudioFormat {
  return format ?? 'mp3';
}

async function synthesizeOpenAiAudio(
  channel: ChannelConfig,
  request: AudioSynthesizeRequest,
  options?: DriverExecutionOptions,
): Promise<AudioSynthesizeResult> {
  const format = resolveAudioFormat(request.format);
  const path = readExtraString(channel, 'ttsPath') ?? '/audio/speech';
  const body = {
    model: channel.model,
    input: request.text,
    voice: request.voice ?? readExtraString(channel, 'defaultVoice') ?? 'alloy',
    speed: request.speed ?? 1,
    response_format: format,
  };
  const result = await requestBinaryOrJson({
    channel,
    path,
    method: 'POST',
    body,
    options,
  });
  if (result.buffer !== undefined && result.buffer.length > 0) {
    return {
      audioBase64: result.buffer.toString('base64'),
      format,
      mimeType: result.contentType.startsWith('audio/') ? result.contentType : MIME_BY_FORMAT[format],
    };
  }
  if (result.json !== undefined) {
    const audioUrl = readString(result.json, 'audio_url') ?? readString(result.json, 'url');
    const audioBase64 = readString(result.json, 'audio_base64') ?? readString(result.json, 'audio');
    if (audioUrl !== undefined || audioBase64 !== undefined) {
      return {
        audioUrl,
        audioBase64,
        format,
        durationMs: readNumber(result.json, 'duration_ms'),
        mimeType: MIME_BY_FORMAT[format],
      };
    }
  }
  throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '语音合成接口未返回音频数据', {
    channelId: channel.id,
  });
}

function assertMiniMaxRespOk(payload: Record<string, unknown>, channelId: string): void {
  const baseResp = payload.base_resp;
  if (!isRecord(baseResp)) {
    return;
  }
  const statusCode = readNumber(baseResp, 'status_code');
  if (statusCode !== undefined && statusCode !== 0) {
    throw new AiHubError(
      'UPSTREAM_SERVER_ERROR',
      readString(baseResp, 'status_msg') ?? `MiniMax 语音错误(${statusCode})`,
      { retryable: statusCode >= 1000, channelId },
    );
  }
}

function decodeMiniMaxAudio(rawAudio: string | undefined): string | undefined {
  if (rawAudio === undefined) {
    return undefined;
  }
  if (HEX_PATTERN.test(rawAudio) && rawAudio.length % 2 === 0) {
    return Buffer.from(rawAudio, 'hex').toString('base64');
  }
  return rawAudio;
}

async function synthesizeMiniMaxAudio(
  channel: ChannelConfig,
  request: AudioSynthesizeRequest,
  options?: DriverExecutionOptions,
): Promise<AudioSynthesizeResult> {
  const format = resolveAudioFormat(request.format);
  const path = readExtraString(channel, 'ttsPath') ?? '/v1/t2a_v2';
  const body = {
    model: channel.model,
    text: request.text,
    voice_setting: {
      voice_id: request.voice ?? readExtraString(channel, 'defaultVoice') ?? 'male-qn-qingse',
      speed: request.speed ?? 1,
    },
    audio_setting: { format },
  };
  const payload = await requestJson({ channel, path, method: 'POST', body, options });
  assertMiniMaxRespOk(payload, channel.id);
  const data = isRecord(payload.data) ? payload.data : payload;
  const extraInfo = isRecord(payload.extra_info) ? payload.extra_info : undefined;
  const audioUrl = readString(data, 'audio_file') ?? readString(data, 'audio_url');
  const audioBase64 = decodeMiniMaxAudio(readString(data, 'audio'));
  if (audioUrl === undefined && audioBase64 === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'MiniMax 语音合成未返回音频内容', {
      channelId: channel.id,
    });
  }
  return {
    audioUrl,
    audioBase64,
    format,
    durationMs: extraInfo !== undefined ? readNumber(extraInfo, 'audio_length') : undefined,
    mimeType: MIME_BY_FORMAT[format],
  };
}

async function synthesizeFishAudio(
  channel: ChannelConfig,
  request: AudioSynthesizeRequest,
  options?: DriverExecutionOptions,
): Promise<AudioSynthesizeResult> {
  const format = resolveAudioFormat(request.format);
  const path = readExtraString(channel, 'ttsPath') ?? '/v1/tts';
  const voice = request.voice ?? readExtraString(channel, 'defaultVoice');
  const body: Record<string, unknown> = { text: request.text, format };
  if (voice !== undefined && voice.trim().length > 0) body.reference_id = voice.trim();
  const result = await requestBinaryOrJson({
    channel,
    path,
    method: 'POST',
    body,
    options,
    extraHeaders: channel.model.trim().length > 0 ? { model: channel.model.trim() } : undefined,
  });
  if (result.buffer !== undefined && result.buffer.length > 0) {
    return {
      audioBase64: result.buffer.toString('base64'),
      format,
      mimeType: result.contentType.startsWith('audio/') ? result.contentType : MIME_BY_FORMAT[format],
    };
  }
  if (result.json !== undefined) {
    const audioUrl = readString(result.json, 'audio_url') ?? readString(result.json, 'url');
    const audioBase64 = readString(result.json, 'audio_base64') ?? readString(result.json, 'audio');
    if (audioUrl !== undefined || audioBase64 !== undefined) {
      return { audioUrl, audioBase64, format, mimeType: MIME_BY_FORMAT[format] };
    }
  }
  throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'Fish Audio 接口未返回音频数据', {
    channelId: channel.id,
  });
}

export const ttsCompatDriver: ChannelDriverAdapter = {
  id: 'tts-compat',
  supportedCapabilities: ['AUDIO'],
  audio: {
    synthesizeAudio(channel, request, options) {
      const protocol = readExtraString(channel, 'protocol') ?? 'openai';
      if (protocol === 'minimax') return synthesizeMiniMaxAudio(channel, request, options);
      if (protocol === 'fish') return synthesizeFishAudio(channel, request, options);
      return synthesizeOpenAiAudio(channel, request, options);
    },
    cloneVoice: cloneTtsVoice,
  },
  checkConnectivity(channel, options) {
    const protocol = readExtraString(channel, 'protocol') ?? 'openai';
    const defaultHealth =
      protocol === 'fish' ? '/model?page_size=1' : protocol === 'minimax' ? '/v1/models' : '/models';
    const healthPath = readExtraString(channel, 'healthPath') ?? defaultHealth;
    return probeEndpoint(channel, healthPath, options);
  },
  listModels(channel, options) {
    const protocol = readExtraString(channel, 'protocol') ?? 'openai';
    const customHealth = readExtraString(channel, 'healthPath');
    if (protocol === 'fish' && customHealth === undefined) {
      return Promise.resolve(
        unsupportedModelList('Fish Audio 引擎模型请直接使用预设（如 s3-pro）；如需从自定义中转站拉取请在高级配置填写探测路径。'),
      );
    }
    const path = customHealth ?? (protocol === 'minimax' ? '/v1/models' : '/models');
    return fetchModelsEndpoint({
      channel,
      path,
      options,
      unsupportedOn404Message:
        protocol === 'minimax' ? 'MiniMax 该端点暂未返回模型列表，请使用上方预设或手动填写模型 ID。' : undefined,
    });
  },
};
