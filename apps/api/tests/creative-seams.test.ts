// Unit tests for VLM asset tagging, LLM VisualPlan JSON merging, and external keyframe URL persistence.
import type { AiHubRouter, ChannelConfig } from '@yusan/ai-hub';
import type { CompiledVisualPlanBundle } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from '../src/lib/demo-pack.js';
import { parseEnhancedVisualPlanResponse } from '../src/services/creative-parsers.js';
import { CreativeAssistService } from '../src/services/creative.service.js';
import type { StoragePort } from '../src/services/storage.service.js';

function createStubStorage() {
  const uploadedKeys: string[] = [];
  const storage: StoragePort = {
    async uploadValidatedAsset(userId, fileName, buffer) {
      const storageKey = `users/${userId}/assets/saved-${uploadedKeys.length + 1}-${fileName}`;
      uploadedKeys.push(storageKey);
      return {
        kind: 'IMAGE',
        storageKey,
        publicUrl: `/api/v1/media/files/${storageKey}`,
        mimeType: 'image/png',
        sizeBytes: buffer.length,
        safeFileName: fileName,
      };
    },
    async uploadValidatedLogo(fileName, buffer) {
      return {
        kind: 'IMAGE',
        storageKey: 'branding/logo-1.png',
        publicUrl: '/api/v1/media/files/branding/logo-1.png',
        mimeType: 'image/png',
        sizeBytes: buffer.length,
        safeFileName: fileName,
      };
    },
    async getObjectBuffer() {
      return createMinimalValidPngBuffer();
    },
    async getObjectWithMeta() {
      return { buffer: createMinimalValidPngBuffer(), contentType: 'image/png' };
    },
    async deleteKey() {
      return undefined;
    },
    async deletePrefix() {
      return 0;
    },
  };
  return { uploadedKeys, storage };
}

function createSampleBundle(): CompiledVisualPlanBundle {
  return {
    systemPrompt: 'director-system',
    directorPrompt: 'director-prompt',
    negativePrompt: '',
    appliedDimensions: {
      STORY_HOOK: [],
      VISUAL_STYLE: [],
      CAMERA_ACTION: [],
      CONVERSION_HOOK: [],
      VOICE_PACK: [],
    },
    visualPlan: {
      structureMode: 'SINGLE_CLIP',
      aspectRatio: '9:16',
      clipDurationSec: 8,
      totalDurationSec: 8,
      summary: '原始摘要',
      segments: [
        {
          segmentIndex: 1,
          title: '原始标题',
          durationSec: 8,
          narration: '原始口播文案',
          visualPrompt: '原始画面提示词',
          cameraHint: '原始运镜',
          imagePrompt: '原始首帧提示词',
          boundAssetId: 'ast_1',
          selectedImageUrl: '/api/v1/media/files/users/u1/assets/ref.png',
        },
      ],
    },
  };
}

describe('CreativeAssistService AI seams (VLM tagging, LLM JSON visual plan, external image persistence)', () => {
  it('merges fenced LLM JSON into VisualPlan while preserving segment timing and safely falling back on invalid JSON', async () => {
    const bundle = createSampleBundle();
    const fencedJson = [
      '```json',
      JSON.stringify({
        summary: '电影级重构摘要',
        segments: [
          {
            segmentIndex: 1,
            title: '沸腾红油爆款开场',
            narration: '现炒老牛油沸腾直拍，点左下角 9.9 元直接抢！',
            visualPrompt: '九宫格红油沸腾慢动作特写，暖金高显色光影',
            cameraHint: '微距缓推转拉远',
            imagePrompt: '9:16 电影级九宫格红油沸腾首帧海报',
          },
        ],
      }),
      '```',
    ].join('\n');

    const merged = parseEnhancedVisualPlanResponse(fencedJson, bundle.visualPlan);
    expect(merged.summary).toBe('电影级重构摘要');
    expect(merged.segments[0]!.title).toBe('沸腾红油爆款开场');
    expect(merged.segments[0]!.durationSec).toBe(8);
    expect(merged.segments[0]!.selectedImageUrl).toBe('/api/v1/media/files/users/u1/assets/ref.png');

    const fallback = parseEnhancedVisualPlanResponse('invalid non-json text', bundle.visualPlan);
    expect(fallback).toEqual(bundle.visualPlan);

    const stub = createStubStorage();
    const pngBytes = createMinimalValidPngBuffer();
    const mockChannel: ChannelConfig = {
      id: 'ch_mock_1',
      name: 'Mock',
      capability: 'IMAGE',
      driver: 'mock',
      baseUrl: 'https://mock.local',
      apiKey: 'mock-key',
      model: 'mock-model',
      enabled: true,
      weight: 100,
      featureTags: [],
    };
    const fakeRouter = {
      completeText: async () => ({ data: { content: fencedJson } }),
      generateImage: async () => ({
        data: { images: [{ url: 'https://93.184.216.34/temp-keyframe.png' }] },
      }),
      analyzeImage: async () => ({
        data: {
          tags: {
            category: '餐饮火锅',
            subjects: ['九宫格红油锅底', '鲜切吊龙'],
            colors: ['红金', '暖白'],
            scene: '暖光烟火气实拍',
            mood: '食欲满满',
            sellingPoints: ['现炒牛油', '屠场鲜切'],
            composition: '中近景俯拍特写',
          },
          summary: '红油翻滚极具食欲感',
          rawContent: '',
        },
      }),
    } as unknown as AiHubRouter;

    const creative = new CreativeAssistService(
      { getActiveHubChannels: async () => [mockChannel] },
      stub.storage,
      {
        createRouter: () => fakeRouter,
        allowPrivateHosts: false,
        fetchImpl: async () =>
          new Response(new Uint8Array(pngBytes), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
      },
    );

    const enhanced = await creative.enhanceVisualPlan(bundle);
    expect(enhanced.segments[0]!.title).toBe('沸腾红油爆款开场');

    const persistedUrl = await creative.generateKeyframeImage('usr_1', '红油火锅', '9:16');
    expect(persistedUrl).toMatch(/^\/api\/v1\/media\/files\/users\/usr_1\/assets\//);
    expect(persistedUrl).not.toContain('93.184.216.34');
    expect(stub.uploadedKeys).toHaveLength(1);

    const vlm = await creative.analyzeImageAsset({ buffer: pngBytes, mimeType: 'image/png' }, '主菜特写');
    expect(vlm?.category).toBe('餐饮火锅');
    expect(vlm?.subject).toContain('九宫格红油锅底');
    expect(vlm?.suggestedSellingPoints).toEqual(['现炒牛油', '屠场鲜切']);
  });
});
