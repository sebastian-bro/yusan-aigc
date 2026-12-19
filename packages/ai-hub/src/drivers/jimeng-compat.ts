// Jimeng and Seedance-compatible async video generation submit and poll driver.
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

const DEFAULT_SUBMIT_PATH = '/contents/generations/tasks';

function buildSeedanceContent(request: VideoSubmitRequest): Array<Record<string, unknown>> {
  const items: Array<Record<string, unknown>> = [{ type: 'text', text: request.prompt }];
  const used = new Set<string>();
  const firstFrame = request.imageUrl?.trim() ?? '';
  if (firstFrame.length > 0) {
    used.add(firstFrame);
    items.push({ type: 'image_url', image_url: { url: firstFrame }, role: 'first_frame' });
  }
  const lastFrame = request.endImageUrl?.trim() ?? '';
  if (lastFrame.length > 0) {
    used.add(lastFrame);
    items.push({ type: 'image_url', image_url: { url: lastFrame }, role: 'last_frame' });
  }
  for (const url of collectUniqueImageUrls(undefined, request.referenceImageUrls)) {
    if (!used.has(url)) {
      used.add(url);
      items.push({ type: 'image_url', image_url: { url }, role: 'reference_image' });
    }
  }
  return items;
}

function extractJimengMedia(payload: Record<string, unknown>): {
  videoUrl?: string;
  coverUrl?: string;
} {
  const content = payload.content;
  if (isRecord(content)) {
    return {
      videoUrl: readString(content, 'video_url') ?? readString(content, 'url'),
      coverUrl: readString(content, 'cover_url') ?? readString(content, 'last_frame_url'),
    };
  }
  const output = payload.output;
  if (isRecord(output)) {
    return {
      videoUrl: readString(output, 'video_url') ?? readString(output, 'url'),
      coverUrl: readString(output, 'cover_url'),
    };
  }
  return {
    videoUrl: readString(payload, 'video_url'),
    coverUrl: readString(payload, 'cover_url'),
  };
}

function extractJimengError(payload: Record<string, unknown>): string | undefined {
  const errorObj = payload.error;
  if (isRecord(errorObj)) {
    return readString(errorObj, 'message') ?? readString(errorObj, 'code');
  }
  return readString(payload, 'error_message') ?? readString(payload, 'message');
}

async function submitJimengVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  const submitPath = readExtraString(channel, 'submitPath') ?? DEFAULT_SUBMIT_PATH;
  const body: Record<string, unknown> = {
    model: channel.model,
    content: buildSeedanceContent(request),
  };
  if (request.aspectRatio !== undefined) {
    body.ratio = request.aspectRatio;
  }
  if (request.durationSeconds !== undefined) {
    body.duration = request.durationSeconds;
  }
  if (request.resolution !== undefined) {
    body.resolution = request.resolution;
  }
  if (request.seed !== undefined) {
    body.seed = request.seed;
  }
  const payload = await requestJson({
    channel,
    path: submitPath,
    method: 'POST',
    body,
    options,
  });
  const data = isRecord(payload.data) ? payload.data : payload;
  const taskId = readString(data, 'id') ?? readString(data, 'task_id');
  if (taskId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '即梦/Seedance 提交响应缺少任务编号', {
      channelId: channel.id,
    });
  }
  const rawStatus = readString(data, 'status') ?? 'queued';
  return {
    taskId,
    status: normalizeVideoStatus(rawStatus),
    rawStatus,
  };
}

async function pollJimengVideo(
  channel: ChannelConfig,
  request: VideoPollRequest,
  options?: DriverExecutionOptions,
): Promise<VideoPollResult> {
  const submitPath = readExtraString(channel, 'submitPath') ?? DEFAULT_SUBMIT_PATH;
  const pollTemplate = readExtraString(channel, 'pollPath') ?? `${submitPath.replace(/\/+$/, '')}/{id}`;
  const payload = await requestJson({
    channel,
    path: resolveTemplatePath(pollTemplate, request.taskId),
    method: 'GET',
    options,
  });
  const data = isRecord(payload.data) ? payload.data : payload;
  const rawStatus = readString(data, 'status') ?? 'running';
  const status = normalizeVideoStatus(rawStatus);
  const media = extractJimengMedia(data);
  return {
    taskId: request.taskId,
    status,
    progress: readNumber(data, 'progress') ?? (status === 'SUCCEEDED' ? 100 : 40),
    videoUrl: media.videoUrl,
    coverUrl: media.coverUrl,
    durationSeconds: readNumber(data, 'duration'),
    errorMessage: extractJimengError(data),
    rawStatus,
  };
}

export const jimengCompatDriver: ChannelDriverAdapter = {
  id: 'jimeng-compat',
  supportedCapabilities: ['VIDEO'],
  video: {
    submitVideo: submitJimengVideo,
    pollVideo: pollJimengVideo,
  },
  checkConnectivity(channel, options) {
    const healthPath = readExtraString(channel, 'healthPath') ?? '/models';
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
