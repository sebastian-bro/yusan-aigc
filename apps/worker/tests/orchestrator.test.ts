// Offline unit tests for SINGLE_CLIP direct output, MULTI_SEGMENT stitching, refine, reroll, and fission.
import {
  AiHubError,
  DriverRegistry,
  mockDriver,
  type ChannelDriverAdapter,
} from '@yusan/ai-hub';
import { describe, expect, it } from 'vitest';
import type { ShotRefineJobPayload, ShotRerollJobPayload, ViralFissionJobPayload } from '../src/contracts.js';
import { WorkflowOrchestrator } from '../src/orchestrator/workflow-orchestrator.js';
import { PROGRESS_STAGE_LABELS } from '../src/progress-bus.js';
import {
  buildMockGlobalChannels,
  buildSampleFixMenuItems,
  buildSampleMenuItems,
  buildSampleSegments,
  buildSampleVoicePackMenuItem,
  buildVideoGeneratePayload,
} from './fixtures.js';
import { TEST_S3_ORIGIN, createMemoryHarness } from './harness.js';

function createFastOrchestrator(
  harness: ReturnType<typeof createMemoryHarness>,
  channels = buildMockGlobalChannels(),
  driverRegistry?: DriverRegistry,
): WorkflowOrchestrator {
  return new WorkflowOrchestrator({
    channelLoader: { async loadChannels() { return channels; } },
    stateStore: harness.stateStore,
    quota: harness.quota,
    progressBus: harness.progressBus,
    mediaPersister: harness.mediaPersister,
    postProd: harness.postProd,
    driverRegistry,
    pollIntervalMs: 1,
    pollTimeoutMs: 5000,
    sleep: async () => {},
  });
}

describe('WorkflowOrchestrator (SINGLE_CLIP + MULTI_SEGMENT)', () => {
  it('runs SINGLE_CLIP 1-clip generation (8s) without forced multi-shot splitting and commits 1 video', async () => {
    const harness = createMemoryHarness();
    const submittedDurations: number[] = [];
    const spyDriver: ChannelDriverAdapter = {
      ...mockDriver,
      video: {
        async submitVideo(channel, req, opts) {
          submittedDurations.push(req.durationSeconds ?? 0);
          return mockDriver.video!.submitVideo(channel, req, opts);
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const orchestrator = createFastOrchestrator(
      harness,
      buildMockGlobalChannels(),
      new DriverRegistry([spyDriver]),
    );
    const result = await orchestrator.execute(
      buildVideoGeneratePayload({ structureMode: 'SINGLE_CLIP', aspectRatio: '16:9', clipDurationSec: 8 }),
    );

    expect(result.status).toBe('COMPLETED');
    expect(result.visualPlan?.structureMode).toBe('SINGLE_CLIP');
    expect(result.visualPlan?.segments).toHaveLength(1);
    expect(submittedDurations).toEqual([8]);
    expect(harness.composeInputs[0]?.segments).toHaveLength(1);
    expect(harness.commits).toEqual([{ userId: 'usr_demo', videoCount: 1, workflowId: 'wf_demo_01' }]);
    const messages = harness.publishedEvents.map((e) => e.event.messageZh);
    expect(messages).toContain(PROGRESS_STAGE_LABELS.VLM_TAGGING);
    expect(messages).toContain(PROGRESS_STAGE_LABELS.SCRIPT_WRITING);
    expect(messages).toContain(PROGRESS_STAGE_LABELS.SHOT_GENERATION);
    expect(messages).toContain(PROGRESS_STAGE_LABELS.POST_PRODUCTION);
    expect(messages).toContain(PROGRESS_STAGE_LABELS.COMPLETED);
  });

  it('runs MULTI_SEGMENT generation honoring selectedSegmentImageUrls and segmentIndex SSE events', async () => {
    const harness = createMemoryHarness();
    const submittedImageUrls: Array<string | undefined> = [];
    const spyDriver: ChannelDriverAdapter = {
      ...mockDriver,
      video: {
        async submitVideo(channel, req, opts) {
          submittedImageUrls.push(req.imageUrl);
          return mockDriver.video!.submitVideo(channel, req, opts);
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const orchestrator = createFastOrchestrator(
      harness,
      buildMockGlobalChannels(),
      new DriverRegistry([spyDriver]),
    );
    const chosen1 = `${TEST_S3_ORIGIN}/users/usr_demo/keyframes/seg-1.png`;
    const chosen2 = '/api/v1/media/files/users/usr_demo/keyframes/seg-2.png';
    const result = await orchestrator.execute(
      buildVideoGeneratePayload({
        structureMode: 'MULTI_SEGMENT',
        aspectRatio: '9:16',
        clipDurationSec: 5,
        sourceAssets: [],
        confirmedSegments: buildSampleSegments(5),
        selectedSegmentImageUrls: { '1': chosen1, '2': chosen2 },
        generateKeyframes: true,
      }),
    );

    expect(result.status).toBe('COMPLETED');
    expect(harness.jobs.filter((j) => j.kind === 'VLM')).toHaveLength(0);
    expect(harness.jobs.filter((j) => j.kind === 'LLM')).toHaveLength(0);
    expect(harness.jobs.filter((j) => j.kind === 'IMAGE')).toHaveLength(0);
    expect(submittedImageUrls).toEqual([chosen1, chosen2]);
    expect(harness.composeInputs[0]?.segments).toHaveLength(2);
    const segmentIndices = harness.publishedEvents
      .map((e) => e.event.segmentIndex)
      .filter((n): n is number => n !== undefined);
    expect(segmentIndices.sort()).toEqual([1, 2]);
  });

  it('refunds reserved video cleanly on missing channel or segment generation failure', async () => {
    const harnessMissing = createMemoryHarness();
    const resMissing = await createFastOrchestrator(harnessMissing, []).execute(
      buildVideoGeneratePayload({ reservedVideos: 1 }),
    );
    expect(resMissing.status).toBe('FAILED');
    expect(resMissing.errorCode).toBe('CHANNEL_UNAVAILABLE');
    expect(resMissing.refundedVideos).toBe(1);
    expect(harnessMissing.refunds).toHaveLength(1);

    const harnessFail = createMemoryHarness();
    const failDriver: ChannelDriverAdapter = {
      ...mockDriver,
      video: {
        async submitVideo() {
          throw new AiHubError('UPSTREAM_BAD_REQUEST', '模拟视频生成失败', { retryable: false });
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const resFail = await createFastOrchestrator(
      harnessFail,
      buildMockGlobalChannels(),
      new DriverRegistry([failDriver]),
    ).execute(buildVideoGeneratePayload({ reservedVideos: 1 }));
    expect(resFail.status).toBe('FAILED');
    expect(resFail.refundedVideos).toBe(1);
    expect(harnessFail.commits).toHaveLength(0);
  });

  it('compiles multi-box shot_refine with fixMenuItems and supports shot_reroll with customPrompt', async () => {
    const harness = createMemoryHarness();
    const orchestrator = createFastOrchestrator(harness);
    const segments = buildSampleSegments(5);
    const refinePayload: ShotRefineJobPayload = {
      jobType: 'shot_refine',
      workflowId: 'wf_refine_02',
      userId: 'usr_demo',
      idempotencyKey: 'idem_refine_0002',
      reservedVideos: 1,
      segmentIndex: 2,
      boxes: [
        { x: 0.25, y: 0.3, width: 0.4, height: 0.35, label: '牛肉盘' },
        { x: 0.65, y: 0.1, width: 0.2, height: 0.2, label: '蒸汽区' },
      ],
      actionPreset: 'BOOST_STEAM',
      fixMenuItems: buildSampleFixMenuItems(),
      instruction: '高光油润感更强',
      originalSegment: segments[1]!,
      allSegments: segments,
      existingSegmentVideos: [
        `${TEST_S3_ORIGIN}/users/usr_demo/outputs/old/s1.mp4`,
        `${TEST_S3_ORIGIN}/users/usr_demo/outputs/old/s2.mp4`,
      ],
      aspectRatio: '9:16',
      generateKeyframe: true,
      enableAudio: false,
      enableSubtitle: true,
    };
    const refineRes = await orchestrator.execute(refinePayload);
    expect(refineRes.status).toBe('COMPLETED');
    expect(refineRes.refinedSegment?.visualPrompt).toContain('共 2 处');
    expect(refineRes.refinedSegment?.visualPrompt).toContain('增强热气腾腾的细腻蒸汽与红油高光质感');
    expect(harness.composeInputs[0]?.segments).toHaveLength(2);
    expect(harness.composeInputs[0]?.segments[1]?.videoUrl).not.toContain('/old/s2.mp4');

    const rerollPayload: ShotRerollJobPayload = {
      jobType: 'shot_reroll',
      workflowId: 'wf_reroll_03',
      userId: 'usr_demo',
      idempotencyKey: 'idem_reroll_0003',
      reservedVideos: 1,
      segmentIndex: 1,
      segment: segments[0]!,
      allSegments: segments,
      existingSegmentVideos: [],
      customPrompt: '镜头拉近呈现翻滚红油气泡',
      aspectRatio: '9:16',
      seed: 42,
      enableAudio: false,
      enableSubtitle: true,
    };
    const rerollRes = await orchestrator.execute(rerollPayload);
    expect(rerollRes.status).toBe('COMPLETED');
    expect(harness.commits).toHaveLength(2);
  });

  it('commits succeeded variants and refunds failed variants on multi-variant viral_fission partial failure', async () => {
    const harness = createMemoryHarness();
    let vlmCalls = 0;
    const flakyVlmDriver: ChannelDriverAdapter = {
      ...mockDriver,
      vlm: {
        async analyzeImage(channel, req, opts) {
          vlmCalls += 1;
          if (vlmCalls === 2) {
            throw new AiHubError('UPSTREAM_BAD_REQUEST', '模拟第二条裂变识图失败', { retryable: false });
          }
          return mockDriver.vlm!.analyzeImage(channel, req, opts);
        },
      },
    };
    const orchestrator = createFastOrchestrator(
      harness,
      buildMockGlobalChannels(),
      new DriverRegistry([flakyVlmDriver]),
    );
    const base = buildVideoGeneratePayload({ workflowId: 'wf_fission_batch', idempotencyKey: 'idem_fission_batch' });
    const fissionPayload: ViralFissionJobPayload = {
      jobType: 'viral_fission',
      workflowId: base.workflowId,
      userId: base.userId,
      idempotencyKey: base.idempotencyKey,
      reservedVideos: 3,
      sourceWorkflowId: 'wf_demo_01',
      variantIndex: 1,
      variantCount: 3,
      variantWorkflowIds: ['wf_fis_1', 'wf_fis_2', 'wf_fis_3'],
      varyHook: true,
      varyCamera: true,
      varyStyle: false,
      varyVoiceover: true,
      structureMode: 'SINGLE_CLIP',
      aspectRatio: '9:16',
      clipDurationSec: 5,
      sourceAssets: base.sourceAssets,
      template: base.template,
      menuItems: base.menuItems,
      businessName: base.businessName,
      productHighlights: base.productHighlights,
      promoHook: base.promoHook,
      enableAudio: true,
      enableSubtitle: true,
      rescueBlurryPhotos: false,
    };

    const result = await orchestrator.execute(fissionPayload);
    expect(result.status).toBe('COMPLETED');
    expect(result.committedVideos).toBe(2);
    expect(result.refundedVideos).toBe(1);
    expect(harness.commits).toEqual([{ userId: 'usr_demo', videoCount: 2, workflowId: 'wf_fission_batch' }]);
    expect(harness.refunds).toHaveLength(1);
    expect(harness.refunds[0]?.videoCount).toBe(1);
  });

  it('prefers cloned voiceId over VOICE_PACK chip default and forwards subtitleConfig to postProd', async () => {
    const synthesizedVoices: Array<string | undefined> = [];
    const spyAudioDriver: ChannelDriverAdapter = {
      ...mockDriver,
      audio: {
        async synthesizeAudio(channel, req, opts) {
          synthesizedVoices.push(req.voice);
          return mockDriver.audio!.synthesizeAudio(channel, req, opts);
        },
      },
    };
    const menuWithVoice = [...buildSampleMenuItems(), buildSampleVoicePackMenuItem('warm-boss')];
    const customSub = {
      enabled: true, positionPreset: 'LOWER_MID' as const, marginBottomPct: 35, fontSize: 'LG' as const, stylePreset: 'GOLD_HIGHLIGHT' as const,
    };
    const harnessA = createMemoryHarness();
    const resA = await createFastOrchestrator(harnessA, buildMockGlobalChannels(), new DriverRegistry([spyAudioDriver])).execute(
      buildVideoGeneratePayload({ menuItems: menuWithVoice, voiceId: 'cloned_boss_01', subtitleConfig: customSub }),
    );
    const harnessB = createMemoryHarness();
    const resB = await createFastOrchestrator(harnessB, buildMockGlobalChannels(), new DriverRegistry([spyAudioDriver])).execute(
      buildVideoGeneratePayload({ workflowId: 'wf_demo_02', menuItems: menuWithVoice }),
    );
    expect(resA.status).toBe('COMPLETED');
    expect(resB.status).toBe('COMPLETED');
    expect(synthesizedVoices).toEqual(['cloned_boss_01', 'warm-boss']);
    expect(harnessA.composeInputs[0]?.subtitleConfig).toEqual(customSub);
  });
});
