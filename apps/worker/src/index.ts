// Public entrypoint and standalone BullMQ worker bootstrap for @yusan/worker.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerGracefulShutdown, startWorkflowWorker } from './runtime.js';

export { parseWorkerConfig, type WorkerConfig, type WorkerS3Config } from './config.js';
export { loadOrCreatePersistedSecrets, type PersistedSecrets } from './secret-store.js';
export {
  CompilableTemplateSchema,
  DEFAULT_BULL_PREFIX,
  JobExecutionContextSchema,
  SelectedSegmentImageMapSchema,
  ShotRefineJobPayloadSchema,
  ShotRerollJobPayloadSchema,
  SourceAssetInputSchema,
  TrafficPackSchema,
  VideoGenerateJobPayloadSchema,
  ViralFissionJobPayloadSchema,
  WORKER_JOB_TYPES,
  WORKFLOW_QUEUE_NAME,
  WorkerJobPayloadSchema,
  WorkerJobTypeSchema,
  parseWorkerJobPayload,
  type CompilableTemplateInput,
  type JobExecutionContext,
  type SelectedSegmentImageMap,
  type ShotRefineJobPayload,
  type ShotRerollJobPayload,
  type SourceAssetInput,
  type TrafficPack,
  type VideoGenerateJobPayload,
  type ViralFissionJobPayload,
  type WorkerJobPayload,
  type WorkerJobType,
} from './contracts.js';
export {
  ASPECT_RATIO_DIMENSIONS,
  DEFAULT_ENDING_CARD_DURATION_SEC,
  buildAssSubtitles,
  buildConcatArgs,
  buildCoverArgs,
  buildPostProdArgs,
  buildSrtSubtitles,
  computeEndingCardWindow,
  defaultMaxCharsForAspectRatio,
  escapeAssText,
  escapeFilterPath,
  escapeFilterText,
  splitSubtitleLines,
  wrapEndingCardText,
  type BuildAssOptions,
  type ConcatOptions,
  type ConcatShotInput,
  type CoverExtractOptions,
  type PostProdOptions,
  type SubtitleSegment,
  type VideoDimensions,
} from './ffmpeg/command-builder.js';
export {
  SpawnFfmpegRunner,
  type FfmpegExecutor,
  type FfmpegRunOptions,
  type FfmpegRunResult,
  type SpawnFfmpegRunnerOptions,
} from './ffmpeg/runner.js';
export {
  computeKeepSegmentsFromSilences,
  detectSilenceKeepSegments,
  extractMonoAudioForAsr,
  extractSampleKeyframes,
  parseSilenceDetectStderr,
  pickClosestAspectRatio,
  probeVideoMetadata,
  type ProbedVideoMetadata,
  type SilenceAnalysisResult,
  type SilenceInterval,
} from './ffmpeg/oral-analyze.js';
export {
  ORAL_ASS_THEMES,
  buildCirclePath,
  buildRoundedRectPath,
  highlightCodeLineAss,
  type OralAssTheme,
} from './ffmpeg/oral-syntax.js';
export {
  buildOralOverlaysAss,
  buildTimedAssSubtitles,
  computeOverlayCardRect,
  formatOralAssTimestamp,
} from './ffmpeg/oral-overlay-ass.js';
export {
  buildOralFilterGraph,
  renderOralEditVideo,
  type OralFilterGraphSpec,
  type RenderOralEditParams,
  type RenderOralEditResult,
} from './ffmpeg/oral-render.js';
export {
  EXTENSION_MIME_MAP,
  SAME_ORIGIN_MEDIA_PREFIX,
  assertNotMarkupPayload,
  detectMediaFormat,
  isNonPublicMediaUrl,
  type DetectedMediaFormat,
  type DetectedMediaKind,
} from './media-magic.js';
export {
  S3MediaPersister,
  buildUserOutputKey,
  resolveExternalImageUrl,
  resolveExternalImageUrlList,
  type MediaBufferResult,
  type MediaPersister,
  type PersistBufferParams,
  type PersistUrlParams,
  type PersistedMedia,
  type S3MediaPersisterOptions,
  type S3PutClient,
} from './media-persister.js';
export { classifyWorkerError, type ClassifiedWorkerError } from './orchestrator/error-mapper.js';
export {
  buildFissionNote,
  composeWorkflowMedia,
  defaultSleep,
  resolveEffectiveVoiceId,
} from './orchestrator/orchestrator-helpers.js';
export {
  FfmpegPostProdProcessor,
  buildSyncedVoiceoverConcatArgs,
  type VoiceoverSlot,
} from './orchestrator/post-prod.js';
export { mergeSplicedSegments } from './orchestrator/shot-flows.js';
export { runScriptStage, type ScriptStageInput, type ScriptStageResult } from './orchestrator/stage-script.js';
export {
  runSegmentsStage,
  runSingleSegment,
  type SegmentExecutionFailure,
  type SegmentsStageInput,
  type SegmentsStageResult,
  type SingleSegmentOutcome,
  type SingleSegmentRunInput,
} from './orchestrator/stage-shots.js';
export { runVlmStage, type VlmStageInput, type VlmStageResult } from './orchestrator/stage-vlm.js';
export {
  buildRoutingContext,
  createDecryptingChannelLoader,
  type ChannelLoader,
  type EncryptedChannelRecord,
  type FissionVariantOutcome,
  type PersistedSegmentMedia,
  type PostProdComposeInput,
  type PostProdComposeResult,
  type PostProdProcessor,
  type QuotaCallback,
  type ShotJobUpdate,
  type WorkflowCompletionRecord,
  type WorkflowExecutionResult,
  type WorkflowFailureRecord,
  type WorkflowStateStore,
} from './orchestrator/types.js';
export {
  WorkflowOrchestrator,
  type WorkflowOrchestratorDeps,
} from './orchestrator/workflow-orchestrator.js';
export {
  createPrismaChannelLoader,
  createPrismaQuotaCallback,
  createPrismaWorkflowStateStore,
  type GenerationJobCreatePayload,
  type PrismaAiChannelRow,
  type PrismaUserQuotaRow,
  type WorkerPrismaLike,
  type WorkerPrismaTxLike,
  type WorkflowUpdatePayload,
} from './prisma-adapters.js';
export {
  PROGRESS_STAGE_LABELS,
  ProgressBus,
  type ProgressBusOptions,
  type ProgressPublisher,
  type ProgressStageKey,
  type PublishProgressInput,
  type RedisPublishClient,
} from './progress-bus.js';
export {
  createMockChannelPool,
  parseBullConnection,
  registerGracefulShutdown,
  startWorkflowWorker,
  type RunningWorkerHandle,
  type WorkerRuntimeOverrides,
} from './runtime.js';

function isDirectExecution(): boolean {
  const entryPath = process.argv[1];
  if (!entryPath) {
    return false;
  }
  return resolve(entryPath) === resolve(fileURLToPath(import.meta.url));
}

if (isDirectExecution()) {
  const handle = startWorkflowWorker();
  registerGracefulShutdown(handle);
  process.stdout.write(
    `[yusan-worker] listening on queue "${handle.worker.name}" (prefix=${handle.config.bullPrefix}, concurrency=${handle.config.workerConcurrency})\n`,
  );
}
