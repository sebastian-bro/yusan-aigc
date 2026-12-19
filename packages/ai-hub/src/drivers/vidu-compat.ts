// Shengshu Vidu async video driver with start-end, reference, img2video, and text2video routing.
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
  readString,
} from './parsers.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

function resolveViduRoute(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
): { path: string; images?: string[] } {
  const customSubmit = readExtraString(channel, 'submitPath');
  const first = request.imageUrl?.trim() ?? '';
  const last = request.endImageUrl?.trim() ?? '';
  const refs = collectUniqueImageUrls(request.imageUrl, request.referenceImageUrls);
  if (first.length > 0 && last.length > 0) {
    return { path: customSubmit ?? '/ent/v2/start-end2video', images: [first, last] };
  }
  if (refs.length > 1) {
    return { path: customSubmit ?? '/ent/v2/reference2video', images: refs };
  }
  if (first.length > 0) {
    return { path: customSubmit ?? '/ent/v2/img2video', images: [first] };
  }
  return { path: customSubmit ?? '/ent/v2/text2video' };
}

async function submitViduVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  const route = resolveViduRoute(channel, request);
  const body: Record<string, unknown> = { model: channel.model, prompt: request.prompt };
  if (route.images !== undefined && route.images.length > 0) body.images = route.images;
  if (request.durationSeconds !== undefined) body.duration = request.durationSeconds;
  if (request.aspectRatio !== undefined) body.aspect_ratio = request.aspectRatio;
  if (request.resolution !== undefined) body.resolution = request.resolution;
  if (request.seed !== undefined) body.seed = request.seed;
  const payload = await requestJson({
    channel,
    path: route.path,
    method: 'POST',
    body,
    options,
    defaultAuthMode: 'token',
  });
  const taskId = readString(payload, 'task_id') ?? readString(payload, 'id');
  if (taskId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'Vidu 视频提交响应缺少 task_id', {
      channelId: channel.id,
    });
  }
  const rawStatus = readString(payload, 'state') ?? 'created';
  return { taskId, status: normalizeVideoStatus(rawStatus), rawStatus };
}

async function pollViduVideo(
  channel: ChannelConfig,
  request: VideoPollRequest,
  options?: DriverExecutionOptions,
): Promise<VideoPollResult> {
  const pollTemplate = readExtraString(channel, 'pollPath') ?? '/ent/v2/tasks/{id}/creations';
  const payload = await requestJson({
    channel,
    path: resolveTemplatePath(pollTemplate, request.taskId),
    method: 'GET',
    options,
    defaultAuthMode: 'token',
  });
  const rawStatus = readString(payload, 'state') ?? 'processing';
  const status = normalizeVideoStatus(rawStatus);
  const firstCreation =
    Array.isArray(payload.creations) && isRecord(payload.creations[0]) ? payload.creations[0] : undefined;
  return {
    taskId: request.taskId,
    status,
    progress: status === 'SUCCEEDED' ? 100 : status === 'PROCESSING' ? 50 : 10,
    videoUrl: firstCreation !== undefined ? readString(firstCreation, 'url') : undefined,
    coverUrl: firstCreation !== undefined ? readString(firstCreation, 'cover_url') : undefined,
    errorMessage: readString(payload, 'err_code') ?? readString(payload, 'message'),
    rawStatus,
  };
}

export const viduCompatDriver: ChannelDriverAdapter = {
  id: 'vidu-compat',
  supportedCapabilities: ['VIDEO'],
  video: { submitVideo: submitViduVideo, pollVideo: pollViduVideo },
  checkConnectivity(channel, options) {
    const healthPath = readExtraString(channel, 'healthPath') ?? '/ent/v2/tasks?page_size=1';
    return probeEndpoint(channel, healthPath, options, undefined, 'token');
  },
  listModels(channel, options) {
    const customHealth = readExtraString(channel, 'healthPath');
    if (customHealth !== undefined) {
      return fetchModelsEndpoint({ channel, path: customHealth, options, defaultAuthMode: 'token' });
    }
    return Promise.resolve(
      unsupportedModelList('该厂商原生视频接口暂不提供在线模型列表，请点选上方 2026 预设或手动填写模型 ID。'),
    );
  },
};
