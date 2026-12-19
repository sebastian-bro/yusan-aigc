// Offline unit tests verifying all 4 BullMQ payload builders align 1:1 with @yusan/worker contracts.
import { describe, expect, it } from 'vitest';
import type { VisualSegment } from '@yusan/shared';
import {
  buildShotRefinePayload,
  buildShotRerollPayload,
  buildVideoGeneratePayload,
  buildViralFissionPayload,
} from '../src/routes/workflow-payloads.js';
import type { QueueExecutionContext } from '../src/services/queue-contracts.js';

const BASE_CTX: QueueExecutionContext = {
  workflowId: 'wf_1',
  userId: 'usr_1',
  idempotencyKey: 'idem-key-0001',
  reservedVideos: 1,
};

const SAMPLE_SEGMENT: VisualSegment = {
  segmentIndex: 1,
  title: '热气招牌特写一镜到底',
  durationSec: 8,
  narration: '现炒手工老牛油锅底，点击左下角 9.9 元直接开吃！',
  visualPrompt: '九宫格滚烫红油锅底沸腾特写，鲜切吊龙下锅热气升腾，自然暖光实拍',
  cameraHint: '微距缓推平滑拉远',
  imagePrompt: '9:16 高清首帧定妆画面，九宫格红油沸腾与鲜切牛肉',
  boundAssetId: 'ast_1',
  selectedImageUrl: '/api/v1/media/files/users/usr_1/assets/img-1.png',
};

const SAMPLE_ASSET = {
  id: 'ast_1',
  userId: 'usr_1',
  kind: 'IMAGE',
  fileName: 'dish.jpg',
  storageKey: 'users/usr_1/assets/dish.jpg',
  publicUrl: 'https://storage.example.com/yusan-media/users/usr_1/assets/dish.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 2048,
  width: 1080,
  height: 1920,
  durationSec: null,
  roleTag: '主菜特写',
  vlmTags: null,
  createdAt: new Date(),
};

describe('workflow BullMQ payload builders (4-job union)', () => {
  it('builds video_generate, shot_refine, shot_reroll, and viral_fission payloads matching worker schema', () => {
    const video = buildVideoGeneratePayload({
      ctx: BASE_CTX,
      structureMode: 'SINGLE_CLIP',
      aspectRatio: '9:16',
      clipDurationSec: 8,
      assets: [SAMPLE_ASSET],
      templateRow: null,
      fallbackTemplate: { id: 'tpl_1', title: '爆款测试', suggestedStructureMode: 'SINGLE_CLIP' },
      menuItems: [],
      copyText: SAMPLE_SEGMENT.narration,
      businessName: '老灶记忆火锅',
      promoHook: '9.9元抢锅底',
      rescueBlurryPhotos: true,
      confirmedSegments: [SAMPLE_SEGMENT],
      selectedSegmentImageUrls: { '1': '/api/v1/media/files/users/usr_1/assets/img-1.png' },
      enableAudio: true,
      enableSubtitle: true,
      voiceId: 'mock_voice_12345678',
      subtitleConfig: {
        enabled: true,
        positionPreset: 'LOWER_MID',
        marginBottomPct: 35,
        fontSize: 'LG',
        stylePreset: 'GOLD_HIGHLIGHT',
      },
      bgmUrl: '/api/v1/media/files/users/usr_1/assets/bgm.mp3',
      endingCardText: '限时 9.9 元锅底立即抢购',
    });
    expect(video.jobType).toBe('video_generate');
    expect(video.structureMode).toBe('SINGLE_CLIP');
    expect(video.clipDurationSec).toBe(8);
    expect(video.selectedSegmentImageUrls['1']).toBe('/api/v1/media/files/users/usr_1/assets/img-1.png');
    expect(video.template.styleGuideSummary.length).toBeGreaterThan(0);
    expect(video.voiceId).toBe('mock_voice_12345678');
    expect(video.subtitleConfig?.marginBottomPct).toBe(35);
    expect(video.subtitleConfig?.stylePreset).toBe('GOLD_HIGHLIGHT');
    expect(video.bgmUrl).toBe('/api/v1/media/files/users/usr_1/assets/bgm.mp3');
    expect(video.endingCardText).toBe('限时 9.9 元锅底立即抢购');

    const refine = buildShotRefinePayload({
      ctx: BASE_CTX,
      segmentIndex: 1,
      boxes: [{ x: 0.1, y: 0.1, width: 0.4, height: 0.4 }],
      actionPreset: 'BOOST_STEAM',
      fixMenuItems: [],
      originalSegment: SAMPLE_SEGMENT,
      allSegments: [SAMPLE_SEGMENT],
      existingSegmentVideos: ['/api/v1/media/files/users/usr_1/outputs/wf_1/vid-1.mp4'],
      aspectRatio: '9:16',
      voiceId: 'mock_voice_12345678',
      subtitleConfig: {
        enabled: true,
        positionPreset: 'TOP_SAFE',
        marginBottomPct: 74,
        fontSize: 'SM',
        stylePreset: 'DARK_PILL',
      },
    });
    expect(refine.jobType).toBe('shot_refine');
    expect(refine.segmentIndex).toBe(1);
    expect(refine.existingSegmentVideos).toEqual(['/api/v1/media/files/users/usr_1/outputs/wf_1/vid-1.mp4']);
    expect(refine.voiceId).toBe('mock_voice_12345678');
    expect(refine.subtitleConfig?.marginBottomPct).toBe(74);

    const reroll = buildShotRerollPayload({
      ctx: BASE_CTX,
      segmentIndex: 1,
      segment: SAMPLE_SEGMENT,
      allSegments: [SAMPLE_SEGMENT],
      existingSegmentVideos: [],
      customPrompt: '换个更有张力的俯拍角度',
      aspectRatio: '16:9',
    });
    expect(reroll.jobType).toBe('shot_reroll');
    expect(reroll.segmentIndex).toBe(1);
    expect(reroll.customPrompt).toContain('俯拍');

    const fission = buildViralFissionPayload({
      ctx: BASE_CTX,
      sourceWorkflowId: 'wf_src',
      variantIndex: 1,
      variantCount: 1,
      variantWorkflowIds: ['wf_v1'],
      varyHook: true,
      varyCamera: true,
      varyStyle: false,
      varyVoiceover: true,
      structureMode: 'MULTI_SEGMENT',
      aspectRatio: '9:16',
      clipDurationSec: 5,
      assets: [SAMPLE_ASSET],
      templateRow: null,
      fallbackTemplate: { id: 'tpl_1', title: '裂变模板', suggestedStructureMode: 'MULTI_SEGMENT' },
      menuItems: [],
      copyText: SAMPLE_SEGMENT.narration,
    });
    expect(fission.jobType).toBe('viral_fission');
    expect(fission.structureMode).toBe('MULTI_SEGMENT');
    expect(fission.clipDurationSec).toBe(5);
    expect(fission.variantWorkflowIds).toEqual(['wf_v1']);
  });
});
