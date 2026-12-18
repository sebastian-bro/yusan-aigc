// Redis Pub/Sub progress bus publishing validated WorkflowProgressEvent updates to yusan:wf:{id}.
import {
  WorkflowProgressEventSchema,
  type ErrorCode,
  type JobStatus,
  type WorkflowProgressEvent,
  type WorkflowStatus,
} from '@yusan/shared';

export const PROGRESS_STAGE_LABELS = {
  VLM_TAGGING: 'AI 识图归类中',
  SCRIPT_WRITING: '爆款导演编剧中',
  SHOT_GENERATION: '多模型并行拍摄中',
  POST_PRODUCTION: '音频字幕与片尾精装合成中',
  COMPLETED: '成片已就绪',
  COPY_READY: '核心文案已生成',
  VISUAL_READY: '画面方案已生成，待确认',
  FAILED: '任务执行失败',
} as const;

export type ProgressStageKey = keyof typeof PROGRESS_STAGE_LABELS;

export interface RedisPublishClient {
  publish(channel: string, message: string): Promise<number>;
}

export interface PublishProgressInput {
  workflowId: string;
  jobId?: string;
  status: WorkflowStatus;
  jobStatus?: JobStatus;
  stage: ProgressStageKey;
  progress: number;
  messageZh?: string;
  segmentIndex?: number;
  outputUrl?: string;
  coverUrl?: string;
  errorCode?: ErrorCode;
  timestamp?: string;
}

export interface ProgressPublisher {
  getChannelName(workflowId: string): string;
  publish(input: PublishProgressInput): Promise<WorkflowProgressEvent>;
  publishStage(
    workflowId: string,
    stage: ProgressStageKey,
    progress: number,
    status?: WorkflowStatus,
    messageZh?: string,
  ): Promise<WorkflowProgressEvent>;
  publishCompleted(
    workflowId: string,
    outputUrl: string,
    coverUrl?: string,
  ): Promise<WorkflowProgressEvent>;
  publishFailed(
    workflowId: string,
    errorCode: ErrorCode,
    messageZh: string,
  ): Promise<WorkflowProgressEvent>;
}

export interface ProgressBusOptions {
  redisPrefix?: string;
  now?: () => Date;
}

function clampProgress(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function buildValidatedEvent(
  input: PublishProgressInput,
  now: () => Date,
): WorkflowProgressEvent {
  return WorkflowProgressEventSchema.parse({
    workflowId: input.workflowId,
    jobId: input.jobId,
    status: input.status,
    jobStatus: input.jobStatus,
    stage: input.stage,
    progress: clampProgress(input.progress),
    messageZh: input.messageZh ?? PROGRESS_STAGE_LABELS[input.stage],
    segmentIndex: input.segmentIndex,
    outputUrl: input.outputUrl,
    coverUrl: input.coverUrl,
    errorCode: input.errorCode,
    timestamp: input.timestamp ?? now().toISOString(),
  });
}

export class ProgressBus implements ProgressPublisher {
  private readonly redis: RedisPublishClient;
  private readonly redisPrefix: string;
  private readonly now: () => Date;

  constructor(redis: RedisPublishClient, options: ProgressBusOptions = {}) {
    this.redis = redis;
    const rawPrefix = options.redisPrefix ?? 'yusan:';
    this.redisPrefix = rawPrefix.endsWith(':') ? rawPrefix : `${rawPrefix}:`;
    this.now = options.now ?? (() => new Date());
  }

  getChannelName(workflowId: string): string {
    return `${this.redisPrefix}wf:${workflowId}`;
  }

  async publish(input: PublishProgressInput): Promise<WorkflowProgressEvent> {
    const event = buildValidatedEvent(input, this.now);
    await this.redis.publish(this.getChannelName(input.workflowId), JSON.stringify(event));
    return event;
  }

  publishStage(
    workflowId: string,
    stage: ProgressStageKey,
    progress: number,
    status: WorkflowStatus = 'PROCESSING',
    messageZh?: string,
  ): Promise<WorkflowProgressEvent> {
    return this.publish({ workflowId, stage, progress, status, messageZh });
  }

  publishCompleted(
    workflowId: string,
    outputUrl: string,
    coverUrl?: string,
  ): Promise<WorkflowProgressEvent> {
    return this.publish({
      workflowId,
      status: 'COMPLETED',
      stage: 'COMPLETED',
      progress: 100,
      messageZh: PROGRESS_STAGE_LABELS.COMPLETED,
      outputUrl,
      coverUrl,
    });
  }

  publishFailed(
    workflowId: string,
    errorCode: ErrorCode,
    messageZh: string,
  ): Promise<WorkflowProgressEvent> {
    return this.publish({
      workflowId,
      status: 'FAILED',
      stage: 'FAILED',
      progress: 100,
      errorCode,
      messageZh,
    });
  }
}
