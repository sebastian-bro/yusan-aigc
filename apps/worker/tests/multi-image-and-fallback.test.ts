// Unit tests for per-segment multi-image/end-frame binding, keyframe generation, and audit fixes.
import { DriverRegistry, mockDriver, type ChannelDriverAdapter } from '@yusan/ai-hub';
import { describe, expect, it } from 'vitest';
import {
  ViralFissionJobPayloadSchema,
  type ShotRefineJobPayload,
  type SourceAssetInput,
  type ViralFissionJobPayload,
} from '../src/contracts.js';
import { S3MediaPersister } from '../src/media-persister.js';
import { WorkflowOrchestrator } from '../src/orchestrator/workflow-orchestrator.js';
import { buildMockGlobalChannels, buildSampleSegments, buildVideoGeneratePayload } from './fixtures.js';
import { TEST_S3_ORIGIN, createMemoryHarness } from './harness.js';

function makeAssets(): SourceAssetInput[] {
  return [
    { id: 'asset-a', publicUrl: `${TEST_S3_ORIGIN}/users/usr_demo/assets/a.jpg`, storageKey: 'users/usr_demo/assets/a.jpg', kind: 'IMAGE', mimeType: 'image/jpeg' },
    { id: 'asset-b', publicUrl: `${TEST_S3_ORIGIN}/users/usr_demo/assets/b.jpg`, storageKey: 'users/usr_demo/assets/b.jpg', kind: 'IMAGE', mimeType: 'image/jpeg' },
    { id: 'asset-c', publicUrl: `${TEST_S3_ORIGIN}/users/usr_demo/assets/c.jpg`, storageKey: 'users/usr_demo/assets/c.jpg', kind: 'IMAGE', mimeType: 'image/jpeg' },
  ];
}

function createOrchestrator(
  harness: ReturnType<typeof createMemoryHarness>,
  channels = buildMockGlobalChannels(),
  driverRegistry?: DriverRegistry,
) {
  return new WorkflowOrchestrator({
    channelLoader: { async loadChannels() { return channels; } },
    stateStore: harness.stateStore, quota: harness.quota, progressBus: harness.progressBus,
    mediaPersister: harness.mediaPersister, postProd: harness.postProd, driverRegistry,
    pollIntervalMs: 1, pollTimeoutMs: 5000, sleep: async () => {},
  });
}

describe('Multi-image binding, endImageUrl, generateKeyframes, and graceful fallbacks', () => {
  it('binds per-segment boundAssetId, round-robin assets, and endImageUrl into submitVideo', async () => {
    const harness = createMemoryHarness();
    const assets = makeAssets();
    const endFrameUrl = `${TEST_S3_ORIGIN}/users/usr_demo/assets/end-1.jpg`;
    const submitted = new Map<string, { imageUrl?: string; endImageUrl?: string; refs?: string[] }>();
    const spyDriver: ChannelDriverAdapter = {
      ...mockDriver,
      video: {
        async submitVideo(channel, req, opts) {
          submitted.set(req.prompt.split('。')[0] ?? req.prompt, {
            imageUrl: req.imageUrl, endImageUrl: req.endImageUrl, refs: req.referenceImageUrls,
          });
          return mockDriver.video!.submitVideo(channel, req, opts);
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const segs = buildSampleSegments(4);
    const res = await createOrchestrator(harness, buildMockGlobalChannels(), new DriverRegistry([spyDriver])).execute(
      buildVideoGeneratePayload({
        structureMode: 'MULTI_SEGMENT', sourceAssets: assets, reservedVideos: 3,
        confirmedSegments: [
          { ...segs[0]!, segmentIndex: 1, visualPrompt: 'seg-prompt-1', boundAssetId: 'asset-c', endImageUrl: endFrameUrl },
          { ...segs[1]!, segmentIndex: 2, visualPrompt: 'seg-prompt-2', boundAssetId: null, endImageUrl: null },
          { ...segs[0]!, segmentIndex: 3, visualPrompt: 'seg-prompt-3', boundAssetId: null, endImageUrl: null },
        ],
      }),
    );
    expect(res.status).toBe('COMPLETED');
    expect(submitted.size).toBe(3);
    expect(submitted.get('seg-prompt-1')?.imageUrl).toBe(assets[2]!.publicUrl);
    expect(submitted.get('seg-prompt-1')?.endImageUrl).toBe(endFrameUrl);
    expect(submitted.get('seg-prompt-2')?.imageUrl).toBe(assets[1]!.publicUrl);
    expect(submitted.get('seg-prompt-3')?.imageUrl).toBe(assets[2]!.publicUrl);
  });

  it('forwards single-clip multi-image referenceImageUrls to generateImage and submitVideo', async () => {
    const harness = createMemoryHarness();
    const assets = makeAssets();
    const imageRefs: Array<string[] | undefined> = [];
    const videoRefs: Array<string[] | undefined> = [];
    const spyDriver: ChannelDriverAdapter = {
      ...mockDriver,
      image: {
        async generateImage(channel, req, opts) {
          imageRefs.push(req.referenceImageUrls);
          return mockDriver.image!.generateImage(channel, req, opts);
        },
      },
      video: {
        async submitVideo(channel, req, opts) {
          videoRefs.push(req.referenceImageUrls);
          return mockDriver.video!.submitVideo(channel, req, opts);
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const res = await createOrchestrator(harness, buildMockGlobalChannels(), new DriverRegistry([spyDriver])).execute(
      buildVideoGeneratePayload({ structureMode: 'SINGLE_CLIP', sourceAssets: assets, generateKeyframes: true, rescueBlurryPhotos: false }),
    );
    expect(res.status).toBe('COMPLETED');
    expect(imageRefs[0]).toEqual(assets.map((a) => a.publicUrl));
    expect(videoRefs[0]).toEqual(assets.map((a) => a.publicUrl));
  });

  it('generates per-segment keyframes from each segment bound asset when generateKeyframes is true', async () => {
    const harness = createMemoryHarness();
    const assets = makeAssets();
    const keyframeRefByPrompt = new Map<string, string | undefined>();
    const videoImgByCall: Array<string | undefined> = [];
    const spyDriver: ChannelDriverAdapter = {
      ...mockDriver,
      image: {
        async generateImage(channel, req, opts) {
          keyframeRefByPrompt.set(req.prompt, req.referenceImageUrl);
          return mockDriver.image!.generateImage(channel, req, opts);
        },
      },
      video: {
        async submitVideo(channel, req, opts) {
          videoImgByCall.push(req.imageUrl);
          return mockDriver.video!.submitVideo(channel, req, opts);
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const segs = buildSampleSegments(5);
    const res = await createOrchestrator(harness, buildMockGlobalChannels(), new DriverRegistry([spyDriver])).execute(
      buildVideoGeneratePayload({
        structureMode: 'MULTI_SEGMENT', sourceAssets: assets, generateKeyframes: true, rescueBlurryPhotos: false,
        confirmedSegments: [
          { ...segs[0]!, segmentIndex: 1, imagePrompt: 'kf-prompt-1', boundAssetId: 'asset-b' },
          { ...segs[1]!, segmentIndex: 2, imagePrompt: 'kf-prompt-2', boundAssetId: 'asset-a' },
        ],
      }),
    );
    expect(res.status).toBe('COMPLETED');
    expect(keyframeRefByPrompt.get('kf-prompt-1')).toBe(assets[1]!.publicUrl);
    expect(keyframeRefByPrompt.get('kf-prompt-2')).toBe(assets[0]!.publicUrl);
    expect(harness.jobs.filter((j) => j.kind === 'IMAGE')).toHaveLength(2);
    expect(videoImgByCall.every((u) => typeof u === 'string' && u.includes('/outputs/'))).toBe(true);
  });

  it('succeeds with VIDEO-only channel (no VLM/LLM/IMAGE/AUDIO), honors fission segmentCount, and fails on empty channels', async () => {
    const videoOnlyChannels = buildMockGlobalChannels().filter((c) => c.capability === 'VIDEO');
    const assets = makeAssets();
    const harnessVideoOnly = createMemoryHarness();
    const submittedUrls: Array<string | undefined> = [];
    const spyDriver: ChannelDriverAdapter = {
      ...mockDriver,
      video: {
        async submitVideo(channel, req, opts) {
          submittedUrls.push(req.imageUrl);
          return mockDriver.video!.submitVideo(channel, req, opts);
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const okRes = await createOrchestrator(harnessVideoOnly, videoOnlyChannels, new DriverRegistry([spyDriver])).execute(
      buildVideoGeneratePayload({ structureMode: 'SINGLE_CLIP', sourceAssets: assets, rescueBlurryPhotos: true, enableAudio: true }),
    );
    expect(okRes.status).toBe('COMPLETED');
    expect(submittedUrls).toEqual([assets[0]!.publicUrl]);
    expect(harnessVideoOnly.commits).toHaveLength(1);

    const harnessFission = createMemoryHarness();
    const base = buildVideoGeneratePayload({ sourceAssets: assets });
    const fissionPayload: ViralFissionJobPayload = {
      jobType: 'viral_fission', workflowId: 'wf_fission_3seg', userId: base.userId,
      idempotencyKey: 'idem_fission_3seg', reservedVideos: 6, sourceWorkflowId: 'wf_src',
      variantIndex: 1, variantCount: 2, variantWorkflowIds: ['wf_f1', 'wf_f2'],
      varyHook: true, varyCamera: true, varyStyle: false, varyVoiceover: false,
      structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16', clipDurationSec: 4, segmentCount: 3,
      sourceAssets: assets, template: base.template, menuItems: base.menuItems,
      enableAudio: false, enableSubtitle: true, rescueBlurryPhotos: false,
    };
    const fisRes = await createOrchestrator(harnessFission, videoOnlyChannels).execute(fissionPayload);
    expect(fisRes.status).toBe('COMPLETED');
    expect(fisRes.committedVideos).toBe(6);
    expect(harnessFission.jobs.filter((j) => j.kind === 'VIDEO')).toHaveLength(6);

    const harnessEmpty = createMemoryHarness();
    const emptyRes = await createOrchestrator(harnessEmpty, []).execute(
      buildVideoGeneratePayload({ sourceAssets: assets, reservedVideos: 2 }),
    );
    expect(emptyRes.status).toBe('FAILED');
    expect(emptyRes.errorCode).toBe('CHANNEL_UNAVAILABLE');
    expect(emptyRes.refundedVideos).toBe(2);
  });

  it('clamps SINGLE_CLIP to 1 segment, blocks cross-user keys, degrades shot_refine in VIDEO-only, and refunds bad payloads', async () => {
    const assets = makeAssets();
    const videoOnlyChannels = buildMockGlobalChannels().filter((c) => c.capability === 'VIDEO');
    const segs = buildSampleSegments(4);

    const harnessSingle = createMemoryHarness();
    const singleRes = await createOrchestrator(harnessSingle, videoOnlyChannels).execute(
      buildVideoGeneratePayload({
        structureMode: 'SINGLE_CLIP', sourceAssets: assets, generateKeyframes: true, reservedVideos: 1,
        confirmedSegments: [{ ...segs[0]!, segmentIndex: 1 }, { ...segs[1]!, segmentIndex: 2 }, { ...segs[0]!, segmentIndex: 3 }],
      }),
    );
    expect(singleRes.status).toBe('COMPLETED');
    expect(singleRes.visualPlan?.segments).toHaveLength(1);
    expect(harnessSingle.jobs.filter((j) => j.kind === 'VIDEO')).toHaveLength(1);

    const persister = new S3MediaPersister({
      s3: { endpoint: 'http://127.0.0.1:19000', publicUrl: '', region: 'us-east-1', bucket: 'yusan-media', accessKey: 'a', secretKey: 's', forcePathStyle: true },
      putClient: {
        async putObject() {},
        async getObject() { return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); },
      },
    });
    await expect(persister.readBuffer('/api/v1/media/files/users/other_user/assets/s.png', undefined, 'usr_demo')).rejects.toThrow(/Cross-user/);
    await expect(persister.downloadToFile('/api/v1/media/files/users/other_user/assets/s.png', '/tmp/x.png', undefined, 'usr_demo')).rejects.toThrow(/Cross-user/);
    expect((await persister.readBuffer('/api/v1/media/files/users/usr_demo/assets/ok.png', undefined, 'usr_demo'))?.mimeType).toBe('image/png');

    const harnessRefine = createMemoryHarness();
    const refinePayload: ShotRefineJobPayload = {
      jobType: 'shot_refine', workflowId: 'wf_refine_vidonly', userId: 'usr_demo', idempotencyKey: 'idem_refine_vidonly',
      reservedVideos: 1, segmentIndex: 1, boxes: [{ x: 0.1, y: 0.1, width: 0.3, height: 0.3, label: '主体' }],
      actionPreset: 'BOOST_STEAM', fixMenuItems: [], originalSegment: segs[0]!, allSegments: [segs[0]!],
      existingSegmentVideos: [], referenceImageUrl: assets[0]!.publicUrl, aspectRatio: '9:16',
      generateKeyframe: true, enableAudio: false, enableSubtitle: true,
    };
    const refineRes = await createOrchestrator(harnessRefine, videoOnlyChannels).execute(refinePayload);
    expect(refineRes.status).toBe('COMPLETED');
    expect(harnessRefine.jobs.filter((j) => j.kind === 'VIDEO')).toHaveLength(1);

    const harnessInvalid = createMemoryHarness();
    const invalidRes = await createOrchestrator(harnessInvalid, videoOnlyChannels).execute({
      jobType: 'video_generate', workflowId: 'wf_bad_payload', userId: 'usr_demo',
      idempotencyKey: 'idem_bad_payload_01', reservedVideos: 3, aspectRatio: 'INVALID_RATIO',
    });
    expect(invalidRes.status).toBe('FAILED');
    expect(invalidRes.errorCode).toBe('VALIDATION_ERROR');
    expect(invalidRes.refundedVideos).toBe(3);

    const base = buildVideoGeneratePayload({ sourceAssets: assets });
    const parsed = ViralFissionJobPayloadSchema.parse({
      jobType: 'viral_fission', workflowId: 'wf_fis_10', userId: base.userId, idempotencyKey: 'idem_fis_10_segs',
      reservedVideos: 10, sourceWorkflowId: 'wf_src', segmentCount: 10, structureMode: 'MULTI_SEGMENT',
      aspectRatio: '9:16', clipDurationSec: 4, template: base.template,
    });
    expect(parsed.segmentCount).toBe(10);
  });

  it('forwards pollVideo and immediate submitVideo downloadHeaders only to video persistFromUrl', async () => {
    const assets = makeAssets();
    const veoUrl = 'https://generativelanguage.googleapis.com/v1beta/files/veo-clip:download?alt=media';
    const veoHeaders = { 'x-goog-api-key': 'gem-key-123', Accept: '*/*' };
    const polledHarness = createMemoryHarness();
    const polledDriver: ChannelDriverAdapter = {
      ...mockDriver,
      image: {
        async generateImage() {
          return { images: [{ url: 'https://img.example.com/kf.png', mimeType: 'image/png' }] };
        },
      },
      video: {
        async submitVideo() {
          return { taskId: 'veo-op-1', status: 'PROCESSING' };
        },
        async pollVideo() {
          return { taskId: 'veo-op-1', status: 'SUCCEEDED', videoUrl: veoUrl, downloadHeaders: veoHeaders };
        },
      },
    };
    const polledRes = await createOrchestrator(polledHarness, buildMockGlobalChannels(), new DriverRegistry([polledDriver])).execute(
      buildVideoGeneratePayload({ structureMode: 'SINGLE_CLIP', sourceAssets: assets, generateKeyframes: true, rescueBlurryPhotos: false }),
    );
    expect(polledRes.status).toBe('COMPLETED');
    const videoReq = polledHarness.persistedUrlRequests.find((r) => r.sourceUrl === veoUrl);
    const imgReq = polledHarness.persistedUrlRequests.find((r) => r.sourceUrl === 'https://img.example.com/kf.png');
    expect(videoReq?.headers).toEqual(veoHeaders);
    expect(imgReq?.headers).toBeUndefined();

    const syncHarness = createMemoryHarness();
    const syncDriver: ChannelDriverAdapter = {
      ...mockDriver,
      video: {
        async submitVideo() {
          return { taskId: 'veo-sync-1', status: 'SUCCEEDED', videoUrl: veoUrl, downloadHeaders: veoHeaders };
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const syncRes = await createOrchestrator(syncHarness, buildMockGlobalChannels(), new DriverRegistry([syncDriver])).execute(
      buildVideoGeneratePayload({ structureMode: 'SINGLE_CLIP', sourceAssets: assets, generateKeyframes: false, rescueBlurryPhotos: false }),
    );
    expect(syncRes.status).toBe('COMPLETED');
    expect(syncHarness.persistedUrlRequests.find((r) => r.sourceUrl === veoUrl)?.headers).toEqual(veoHeaders);
  });
});
