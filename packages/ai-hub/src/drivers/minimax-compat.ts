// MiniMax Hailuo async video generation submit, poll, and file_id download URL driver.
import { AiHubError } from '../errors.js';
import type {
  ChannelConfig,
  VideoPollRequest,
  VideoPollResult,
  VideoSubmitRequest,
  VideoSubmitResult,
} from '../types.js';
import { probeEndpoint, requestJson, resolveTemplatePath } from './http.js';
import { fetchModelsEndpoint } from './model-list.js';
import {
  collectUniqueImageUrls,
  isRecord,
  normalizeVideoStatus,
  readExtraString,
  readNumber,
  readString,
} from './parsers.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

function assertMiniMaxRespOk(payload: Record<string, unknown>, channelId: string): void {
  if (!isRecord(payload.base_resp)) return;
  const code = readNumber(payload.base_resp, 'status_code');
  if (code !== undefined && code !== 0) {
    throw new AiHubError(
      'UPSTREAM_SERVER_ERROR',
      readString(payload.base_resp, 'status_msg') ?? `MiniMax 视频接口错误(${code})`,
      { retryable: code >= 1000, channelId },
    );
  }
}

async function submitMiniMaxVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  const body: Record<string, unknown> = { model: channel.model, prompt: request.prompt };
  const first = request.imageUrl?.trim() ?? '';
  const last = request.endImageUrl?.trim() ?? '';
  const extraRefs = collectUniqueImageUrls(undefined, request.referenceImageUrls).filter(
    (u) => u !== first && u !== last,
  );
  if (first.length > 0) body.first_frame_image = first;
  if (last.length > 0) body.last_frame_image = last;
  if (first.length === 0 && last.length === 0 && extraRefs.length > 0) {
    body.subject_reference = [{ type: 'character', image: extraRefs }];
  }
  if (request.durationSeconds !== undefined) body.duration = request.durationSeconds;
  if (request.resolution !== undefined) body.resolution = request.resolution;
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'submitPath') ?? '/v1/video_generation',
    method: 'POST',
    body,
    options,
  });
  assertMiniMaxRespOk(payload, channel.id);
  const taskId = readString(payload, 'task_id');
  if (taskId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'MiniMax 海螺视频提交缺少 task_id', {
      channelId: channel.id,
    });
  }
  return { taskId, status: 'QUEUED', rawStatus: 'Preparing' };
}

async function retrieveMiniMaxDownloadUrl(
  channel: ChannelConfig,
  fileId: string,
  options?: DriverExecutionOptions,
): Promise<string | undefined> {
  const payload = await requestJson({
    channel,
    path: `/v1/files/retrieve?file_id=${encodeURIComponent(fileId)}`,
    method: 'GET',
    options,
  });
  assertMiniMaxRespOk(payload, channel.id);
  const fileObj = isRecord(payload.file) ? payload.file : payload;
  return readString(fileObj, 'download_url');
}

async function pollMiniMaxVideo(
  channel: ChannelConfig,
  request: VideoPollRequest,
  options?: DriverExecutionOptions,
): Promise<VideoPollResult> {
  const customPoll = readExtraString(channel, 'pollPath');
  const path =
    customPoll !== undefined
      ? resolveTemplatePath(customPoll, request.taskId)
      : `/v1/query/video_generation?task_id=${encodeURIComponent(request.taskId)}`;
  const payload = await requestJson({ channel, path, method: 'GET', options });
  assertMiniMaxRespOk(payload, channel.id);
  const rawStatus = readString(payload, 'status') ?? 'Processing';
  const status = normalizeVideoStatus(rawStatus);
  let videoUrl = readString(payload, 'video_url');
  const fileId = readString(payload, 'file_id');
  if (status === 'SUCCEEDED' && videoUrl === undefined && fileId !== undefined) {
    videoUrl = await retrieveMiniMaxDownloadUrl(channel, fileId, options);
  }
  return {
    taskId: request.taskId,
    status,
    progress: status === 'SUCCEEDED' ? 100 : status === 'PROCESSING' ? 50 : 10,
    videoUrl,
    errorMessage: status === 'FAILED' ? readString(payload, 'error_message') ?? '海螺视频生成失败' : undefined,
    rawStatus,
  };
}

export const miniMaxCompatDriver: ChannelDriverAdapter = {
  id: 'minimax-compat',
  supportedCapabilities: ['VIDEO'],
  video: { submitVideo: submitMiniMaxVideo, pollVideo: pollMiniMaxVideo },
  checkConnectivity(channel, options) {
    const healthPath = readExtraString(channel, 'healthPath') ?? '/v1/models';
    return probeEndpoint(channel, healthPath, options);
  },
  listModels(channel, options) {
    return fetchModelsEndpoint({
      channel,
      path: readExtraString(channel, 'healthPath') ?? '/v1/models',
      options,
      unsupportedOn404Message: 'MiniMax 该端点暂未返回模型列表，请使用上方预设或手动填写模型 ID。',
    });
  },
};
