// Regression tests for third-party audit remediation: relative URLs, non-PNG base64, ASS/FFmpeg sync.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DriverRegistry, mockDriver, type ChannelDriverAdapter } from '@yusan/ai-hub';
import { describe, expect, it } from 'vitest';
import {
  buildAssSubtitles,
  buildPostProdArgs,
  escapeAssText,
  escapeFilterPath,
  escapeFilterText,
  splitSubtitleLines,
  wrapEndingCardText,
} from '../src/ffmpeg/command-builder.js';
import type { FfmpegExecutor } from '../src/ffmpeg/runner.js';
import { isNonPublicMediaUrl } from '../src/media-magic.js';
import { resolveExternalImageUrl } from '../src/media-persister.js';
import { FfmpegPostProdProcessor, buildSyncedVoiceoverConcatArgs } from '../src/orchestrator/post-prod.js';
import { WorkflowOrchestrator } from '../src/orchestrator/workflow-orchestrator.js';
import { buildMockGlobalChannels, buildSampleSegments, buildVideoGeneratePayload } from './fixtures.js';
import { createMemoryHarness } from './harness.js';

const VALID_JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

describe('Audit remediation — relative URLs, non-PNG base64, and FFmpeg/ASS correctness', () => {
  it('resolves relative /api/v1/media/files/... to VLM imageBase64 and IMAGE/VIDEO data URI + detects JPEG base64', async () => {
    const harness = createMemoryHarness();
    const relAsset = '/api/v1/media/files/users/usr_demo/assets/hotpot.jpg';
    harness.seededMediaBuffers.set(relAsset, { buffer: VALID_JPEG_BYTES, mimeType: 'image/jpeg' });
    const capturedVlm: Array<{ imageUrl?: string; imageBase64?: string; imageMimeType?: string }> = [];
    const capturedImageRefs: Array<string | undefined> = [];
    const capturedVideoRefs: Array<string | undefined> = [];
    const persistedExts: string[] = [];
    const basePersister = harness.mediaPersister;
    harness.mediaPersister = {
      ...basePersister,
      async persistBuffer(params) {
        persistedExts.push(params.extension);
        return basePersister.persistBuffer(params);
      },
    };
    const spyDriver: ChannelDriverAdapter = {
      ...mockDriver,
      vlm: {
        async analyzeImage(channel, req, opts) {
          capturedVlm.push({ imageUrl: req.imageUrl, imageBase64: req.imageBase64, imageMimeType: req.imageMimeType });
          return mockDriver.vlm!.analyzeImage(channel, req, opts);
        },
      },
      image: {
        async generateImage(_ch, req) {
          capturedImageRefs.push(req.referenceImageUrl);
          return { images: [{ base64: VALID_JPEG_BYTES.toString('base64'), mimeType: 'image/png' }] };
        },
      },
      video: {
        async submitVideo(channel, req, opts) {
          capturedVideoRefs.push(req.imageUrl);
          return mockDriver.video!.submitVideo(channel, req, opts);
        },
        pollVideo: mockDriver.video!.pollVideo,
      },
    };
    const orchestrator = new WorkflowOrchestrator({
      channelLoader: { async loadChannels() { return buildMockGlobalChannels(); } },
      stateStore: harness.stateStore,
      quota: harness.quota,
      progressBus: harness.progressBus,
      mediaPersister: harness.mediaPersister,
      postProd: harness.postProd,
      driverRegistry: new DriverRegistry([spyDriver]),
      pollIntervalMs: 1,
      pollTimeoutMs: 5000,
      sleep: async () => {},
    });
    const result = await orchestrator.execute(
      buildVideoGeneratePayload({
        rescueBlurryPhotos: true,
        sourceAssets: [
          { id: 'asset-rel', publicUrl: relAsset, storageKey: 'users/usr_demo/assets/hotpot.jpg', kind: 'IMAGE', mimeType: 'image/jpeg' },
        ],
        confirmedSegments: buildSampleSegments(4).slice(0, 1),
      }),
    );
    expect(result.status).toBe('COMPLETED');
    expect(capturedVlm[0]?.imageUrl).toBeUndefined();
    expect(capturedVlm[0]?.imageBase64).toBe(VALID_JPEG_BYTES.toString('base64'));
    expect(capturedVlm[0]?.imageMimeType).toBe('image/jpeg');
    expect(capturedImageRefs[0]).toBe(`data:image/jpeg;base64,${VALID_JPEG_BYTES.toString('base64')}`);
    expect(persistedExts[0]).toBe('jpg');
    expect(capturedVideoRefs[0]).toBeTruthy();

    const publicCdnUrl = 'https://cdn.example.com/yusan-media/u/a.jpg';
    const minioUrl = 'http://minio:9000/yusan-media/u/a.jpg';
    const loopbackUrl = 'http://127.0.0.1:19000/yusan-media/u/a.jpg';
    expect(isNonPublicMediaUrl(publicCdnUrl)).toBe(false);
    expect(isNonPublicMediaUrl(minioUrl)).toBe(true);
    expect(isNonPublicMediaUrl(loopbackUrl)).toBe(true);
    harness.seededMediaBuffers.set(publicCdnUrl, { buffer: VALID_JPEG_BYTES, mimeType: 'image/jpeg' });
    harness.seededMediaBuffers.set(minioUrl, { buffer: VALID_JPEG_BYTES, mimeType: 'image/jpeg' });
    harness.seededMediaBuffers.set(loopbackUrl, { buffer: VALID_JPEG_BYTES, mimeType: 'image/jpeg' });
    expect(await resolveExternalImageUrl(publicCdnUrl, harness.mediaPersister)).toBe(publicCdnUrl);
    expect(await resolveExternalImageUrl(minioUrl, harness.mediaPersister)).toBe(
      `data:image/jpeg;base64,${VALID_JPEG_BYTES.toString('base64')}`,
    );
    expect(await resolveExternalImageUrl(loopbackUrl, harness.mediaPersister)).toBe(
      `data:image/jpeg;base64,${VALID_JPEG_BYTES.toString('base64')}`,
    );
  });

  it('preserves prices/English words in splitSubtitleLines, neutralizes ASS \\N/\\n/\\h, and wraps endingCardText', () => {
    const priceLines = splitSubtitleLines('今日进店点单只要99.9元超值双人餐', 12);
    expect(priceLines.some((line) => line.includes('99.9元'))).toBe(true);
    expect(priceLines.every((line) => Array.from(line).length <= 12)).toBe(true);

    const engLines = splitSubtitleLines('Welcome to Apple Watch Ultra Store', 14);
    expect(engLines.join(' ')).toBe('Welcome to Apple Watch Ultra Store');
    expect(engLines.some((line) => line.includes('Apple'))).toBe(true);
    expect(engLines.some((line) => line.includes('Watch'))).toBe(true);

    const escaped = escapeAssText('促销\\N换行\\n软换\\h硬空{override}');
    expect(escaped).not.toMatch(/\\[Nnh]/);
    expect(escaped).toContain('\\{override\\}');

    const wrapped = wrapEndingCardText("Let's Go！全场鲜切招牌牛油火锅双人餐限时88.8元扫码立即领券到店核销", 18);
    expect(wrapped.split('\n').length).toBeGreaterThanOrEqual(2);
    expect(wrapped).toContain("Let's Go");
    expect(wrapped).toContain('88.8元');
  });

  it('clamps ASS subtitles before endingCard window, escapes apostrophes safely, and pads voiceover+BGM without truncation', async () => {
    const clampedAss = buildAssSubtitles(
      [{ durationSec: 8, text: '第一句重点吸睛，第二句展示卖点，第三句引导下单' }],
      '9:16',
      undefined,
      { maxEndSec: 5.5 },
    );
    expect(clampedAss).toContain('Dialogue: 0,0:00:00.00,');
    expect(clampedAss).not.toContain('0:00:08.00');
    expect(clampedAss).toContain('0:00:05.50');

    expect(escapeFilterPath("/tmp/boss's/subtitles.ass")).toBe("/tmp/boss'\\\\\\''s/subtitles.ass");
    expect(escapeFilterText("Let's Go")).toBe("Let'\\\\\\''s Go");

    const postArgs = buildPostProdArgs({
      inputVideoPath: '/tmp/work/in.mp4',
      outputPath: '/tmp/work/out.mp4',
      aspectRatio: '9:16',
      totalDurationSec: 8,
      voiceoverAudioPath: '/tmp/work/voice.mp3',
      bgmAudioPath: '/tmp/work/bgm.mp3',
      endingCardTextFilePath: "/tmp/work/boss's-card.txt",
    });
    const filter = postArgs[postArgs.indexOf('-filter_complex') + 1] ?? '';
    expect(filter).toContain("font='Noto Sans CJK SC':textfile='/tmp/work/boss'\\\\\\''s-card.txt':expansion=none");
    expect(filter).toContain('apad=whole_dur=8.000,atrim=0:8.000,asetpts=PTS-STARTPTS,asplit=2[voice_main][voice_sc]');
    expect(filter).toContain('amix=inputs=2:duration=first:dropout_transition=2[aout]');

    const syncedArgs = buildSyncedVoiceoverConcatArgs(
      [
        { audioPath: '/tmp/a1.mp3', durationSec: 4 },
        { durationSec: 3 },
        { audioPath: '/tmp/a3.mp3', durationSec: 5 },
      ],
      '/tmp/merged.m4a',
    );
    const syncFilter = syncedArgs[syncedArgs.indexOf('-filter_complex') + 1] ?? '';
    expect(syncFilter).toContain('[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,apad=whole_dur=4.000,atrim=0:4.000,asetpts=PTS-STARTPTS[va0]');
    expect(syncFilter).toContain('anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:3.000,asetpts=PTS-STARTPTS[va1]');
    expect(syncFilter).toContain('[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,apad=whole_dur=5.000,atrim=0:5.000,asetpts=PTS-STARTPTS[va2]');
    expect(syncFilter).toContain('[va0][va1][va2]concat=n=3:v=0:a=1[aout]');

    let capturedCardFileContent = '';
    let capturedAssContent = '';
    const harness = createMemoryHarness();
    const fakeFfmpeg: FfmpegExecutor = {
      async run() { return { args: [], stderr: '', durationMs: 1 }; },
      async concatShots(o) { await writeFile(o.outputPath, Buffer.from('concat')); return { args: [], stderr: '', durationMs: 1 }; },
      async postProduce(o) {
        if (o.endingCardTextFilePath) capturedCardFileContent = await readFile(o.endingCardTextFilePath, 'utf8');
        if (o.subtitlePath) capturedAssContent = await readFile(o.subtitlePath, 'utf8');
        await writeFile(o.outputPath, Buffer.from('final'));
        return { args: [], stderr: '', durationMs: 1 };
      },
      async extractCover(o) { await writeFile(o.outputPath, Buffer.from('cover')); return { args: [], stderr: '', durationMs: 1 }; },
      async withTempWorkspace(_prefix, task) {
        const dir = await mkdtemp(join(tmpdir(), 'yusan-audit-'));
        try { return await task(dir); } finally { await rm(dir, { recursive: true, force: true }); }
      },
    };
    const fakePersister = {
      ...harness.mediaPersister,
      async downloadToFile(_u: string, targetPath: string) { await writeFile(targetPath, Buffer.from('clip')); },
    };
    await new FfmpegPostProdProcessor(fakeFfmpeg, fakePersister).compose({
      userId: 'usr_demo',
      workflowId: 'wf_card',
      aspectRatio: '9:16',
      segments: [{ segmentIndex: 1, videoUrl: '/api/v1/media/files/s1.mp4', durationSec: 8, subtitleText: '前半段清晰字幕展示，后半段不与片尾卡重叠' }],
      enableSubtitle: true,
      endingCardText: "Let's Go 门店招牌福利限时88.8元立即扫码领取",
    });
    expect(capturedCardFileContent).toContain("Let's Go");
    expect(capturedAssContent).toContain('0:00:05.50');
    expect(capturedAssContent).not.toContain('0:00:08.00');
  });
});
