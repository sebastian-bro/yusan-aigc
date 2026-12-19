// Kling-compatible async video submit and poll driver.
import { AiHubError } from '../errors.js';
import type {
  ChannelConfig,
  VideoPollRequest,
  VideoPollResult,
  VideoSubmitRequest,
  VideoSubmitResult,
} from '../types.js';
import { probeEndpoint, requestJson, resolveTemplatePath } from './http.js';
import { fetchModelsEndpoint, unsupportedModelList } from './model-list.js';
import {
  collectUniqueImageUrls,
  isRecord,
  normalizeVideoStatus,
  readExtraString,
  readNumber,
  readString,
} from './parsers.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

const DEFAULT_I2V_PATH = '/v1/videos/image2video';
const DEFAULT_T2V_PATH = '/v1/videos/text2video';

function resolveModeAndRawId(taskId: string): { mode: 'i2v' | 't2v'; rawId: string } {
  if (taskId.startsWith('i2v:')) {
    return { mode: 'i2v', rawId: taskId.slice(4) };
  }
  if (taskId.startsWith('t2v:')) {
    return { mode: 't2v', rawId: taskId.slice(4) };
  }
  return { mode: 'i2v', rawId: taskId };
}

function unwrapKlingData(payload: Record<string, unknown>, channelId: string): Record<string, unknown> {
  const code = readNumber(payload, 'code');
  if (code !== undefined && code !== 0) {
    const message = readString(payload, 'message') ?? `Kling 接口错误码 ${code}`;
    throw new AiHubError('UPSTREAM_SERVER_ERROR', message, {
      retryable: code >= 500 || code === 1302,
      channelId,
    });
  }
  return isRecord(payload.data) ? payload.data : payload;
}

function extractKlingVideo(data: Record<string, unknown>): {
  videoUrl?: string;
  durationSeconds?: number;
} {
  const result = data.task_result;
  if (!isRecord(result) || !Array.isArray(result.videos) || result.videos.length === 0) {
    return {};
  }
  const first = result.videos[0];
  if (!isRecord(first)) {
    return {};
  }
  const durationRaw = first.duration;
  const durationSeconds =
    typeof durationRaw === 'number'
      ? durationRaw
      : typeof durationRaw === 'string' && !Number.isNaN(Number(durationRaw))
        ? Number(durationRaw)
        : undefined;
  return {
    videoUrl: readString(first, 'url'),
    durationSeconds,
  };
}

async function submitKlingVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  const refs = collectUniqueImageUrls(undefined, request.referenceImageUrls);
  const trimmedImage = request.imageUrl?.trim() ?? '';
  const primaryImage = trimmedImage.length > 0 ? trimmedImage : refs[0];
  const isImageToVideo = primaryImage !== undefined && primaryImage.length > 0;
  const customSubmit = readExtraString(channel, 'submitPath');
  const path =
    customSubmit ??
    (isImageToVideo
      ? (readExtraString(channel, 'i2vPath') ?? DEFAULT_I2V_PATH)
      : (readExtraString(channel, 't2vPath') ?? DEFAULT_T2V_PATH));
  const body: Record<string, unknown> = {
    model_name: channel.model,
    prompt: request.prompt,
    mode: request.mode ?? readExtraString(channel, 'mode') ?? 'std',
  };
  if (request.negativePrompt !== undefined) body.negative_prompt = request.negativePrompt;
  if (isImageToVideo) body.image = primaryImage;
  if (request.endImageUrl !== undefined && request.endImageUrl.trim().length > 0) {
    body.image_tail = request.endImageUrl.trim();
  }
  if (refs.length > 1) body.reference_images = refs;
  if (request.aspectRatio !== undefined) body.aspect_ratio = request.aspectRatio;
  if (request.durationSeconds !== undefined) body.duration = String(request.durationSeconds);
  const payload = await requestJson({ channel, path, method: 'POST', body, options });
  const data = unwrapKlingData(payload, channel.id);
  const rawTaskId = readString(data, 'task_id') ?? readString(data, 'id');
  if (rawTaskId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'Kling 提交响应缺少 task_id', {
      channelId: channel.id,
    });
  }
  const rawStatus = readString(data, 'task_status') ?? 'submitted';
  return {
    taskId: `${isImageToVideo ? 'i2v' : 't2v'}:${rawTaskId}`,
    status: normalizeVideoStatus(rawStatus),
    rawStatus,
  };
}

async function pollKlingVideo(
  channel: ChannelConfig,
  request: VideoPollRequest,
  options?: DriverExecutionOptions,
): Promise<VideoPollResult> {
  const { mode, rawId } = resolveModeAndRawId(request.taskId);
  const customPoll = readExtraString(channel, 'pollPath');
  const basePath =
    mode === 'i2v'
      ? (readExtraString(channel, 'i2vPath') ?? DEFAULT_I2V_PATH)
      : (readExtraString(channel, 't2vPath') ?? DEFAULT_T2V_PATH);
  const pollTemplate = customPoll ?? `${basePath.replace(/\/+$/, '')}/{id}`;
  const payload = await requestJson({
    channel,
    path: resolveTemplatePath(pollTemplate, rawId),
    method: 'GET',
    options,
  });
  const data = unwrapKlingData(payload, channel.id);
  const rawStatus = readString(data, 'task_status') ?? 'processing';
  const status = normalizeVideoStatus(rawStatus);
  const media = extractKlingVideo(data);
  return {
    taskId: request.taskId,
    status,
    progress: status === 'SUCCEEDED' ? 100 : status === 'PROCESSING' ? 50 : 10,
    videoUrl: media.videoUrl,
    durationSeconds: media.durationSeconds,
    errorMessage: readString(data, 'task_status_msg'),
    rawStatus,
  };
}

export const klingCompatDriver: ChannelDriverAdapter = {
  id: 'kling-compat',
  supportedCapabilities: ['VIDEO'],
  video: {
    submitVideo: submitKlingVideo,
    pollVideo: pollKlingVideo,
  },
  checkConnectivity(channel, options) {
    const healthPath =
      readExtraString(channel, 'healthPath') ?? `${DEFAULT_T2V_PATH}?pageNum=1&pageSize=1`;
    return probeEndpoint(channel, healthPath, options);
  },
  listModels(channel, options) {
    const customHealth = readExtraString(channel, 'healthPath');
    if (customHealth !== undefined) {
      return fetchModelsEndpoint({ channel, path: customHealth, options });
    }
    return Promise.resolve(
      unsupportedModelList('该厂商原生视频接口暂不提供在线模型列表，请点选上方 2026 预设或手动填写模型 ID。'),
    );
  },
};
