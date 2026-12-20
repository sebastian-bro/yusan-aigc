// Unit tests for VLM tagging, lenient LLM JSON parsing, data-URI reference resolution, and magic-byte keyframes.
import { Readable } from 'node:stream';
import type { AiHubRouter, ChannelConfig } from '@yusan/ai-hub';
import type { CompiledVisualPlanBundle } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from './helpers/png.js';
import { resolveExternalReferenceImageUrl } from '../src/lib/storage-url.js';
import { parseEnhancedVisualPlanResponse } from '../src/services/creative-parsers.js';
import { CreativeAssistService } from '../src/services/creative.service.js';
import type { StoragePort } from '../src/services/storage.service.js';

const MINIMAL_JPEG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

function createStubStorage() {
  const uploadedFiles: string[] = [];
  const pngBytes = createMinimalValidPngBuffer();
  const storage: StoragePort = {
    async putRawObject(storageKey) { return `/api/v1/media/files/${storageKey}`; },
    async uploadValidatedAsset(userId, fileName, buffer) {
      const storageKey = `users/${userId}/assets/saved-${uploadedFiles.length + 1}-${fileName}`;
      uploadedFiles.push(fileName);
      return {
        kind: 'IMAGE', storageKey, publicUrl: `/api/v1/media/files/${storageKey}`,
        mimeType: fileName.endsWith('.jpg') ? 'image/jpeg' : 'image/png',
        sizeBytes: buffer.length, safeFileName: fileName,
      };
    },
    async uploadValidatedLogo(fileName, buffer) {
      return {
        kind: 'IMAGE', storageKey: 'branding/logo-1.png',
        publicUrl: '/api/v1/media/files/branding/logo-1.png',
        mimeType: 'image/png', sizeBytes: buffer.length, safeFileName: fileName,
      };
    },
    async headObject() {
      return { contentLength: pngBytes.length, contentType: 'image/png' };
    },
    async getObjectStream() {
      return { stream: Readable.from(pngBytes), contentLength: pngBytes.length, contentType: 'image/png' };
    },
    async getObjectBuffer() {
      return pngBytes;
    },
    async getObjectWithMeta() {
      return { buffer: pngBytes, contentType: 'image/png' };
    },
    async deleteKey() {
      return undefined;
    },
    async deletePrefix() {
      return 0;
    },
  };
  return { uploadedFiles, storage };
}

function createSampleBundle(): CompiledVisualPlanBundle {
  return {
    systemPrompt: 'director-system',
    directorPrompt: 'director-prompt',
    negativePrompt: '',
    appliedDimensions: { STORY_HOOK: [], VISUAL_STYLE: [], CAMERA_ACTION: [], CONVERSION_HOOK: [], VOICE_PACK: [] },
    visualPlan: {
      structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 8, totalDurationSec: 8, summary: '原始摘要',
      segments: [
        {
          segmentIndex: 1, title: '原始标题', durationSec: 8, narration: '原始口播文案',
          visualPrompt: '原始画面提示词', cameraHint: '原始运镜', imagePrompt: '原始首帧提示词',
          boundAssetId: 'ast_1', selectedImageUrl: '/api/v1/media/files/users/u1/assets/ref.png',
        },
      ],
    },
  };
}

describe('CreativeAssistService AI seams and relative reference resolution', () => {
  it('resolves relative & private/Docker own-S3 URLs into data URIs while preserving public HTTPS CDN domains', async () => {
    const stub = createStubStorage();
    const lanEnv = { S3_PUBLIC_URL: 'http://127.0.0.1:19000/yusan-media', S3_ENDPOINT: 'http://minio:9000', S3_BUCKET: 'yusan-media' };
    const fromRelative = await resolveExternalReferenceImageUrl(stub.storage, '/api/v1/media/files/users/u1/assets/ref.png', lanEnv);
    expect(fromRelative).toMatch(/^data:image\/png;base64,/);

    const fromLan = await resolveExternalReferenceImageUrl(stub.storage, 'http://127.0.0.1:19000/yusan-media/users/u1/assets/ref.png', lanEnv);
    expect(fromLan).toMatch(/^data:image\/png;base64,/);

    const fromDocker = await resolveExternalReferenceImageUrl(stub.storage, 'http://minio:9000/yusan-media/users/u1/assets/ref.png', lanEnv);
    expect(fromDocker).toMatch(/^data:image\/png;base64,/);

    const cdnEnv = { S3_PUBLIC_URL: 'https://cdn.example.com/yusan-media', S3_ENDPOINT: 'http://minio:9000', S3_BUCKET: 'yusan-media' };
    const fromPublicCdn = await resolveExternalReferenceImageUrl(
      stub.storage,
      'https://cdn.example.com/yusan-media/users/u1/assets/a.jpg',
      cdnEnv,
    );
    expect(fromPublicCdn).toBe('https://cdn.example.com/yusan-media/users/u1/assets/a.jpg');
  });

  it('normalizes 0-indexed & empty optional fields in LLM JSON, detects JPEG magic bytes on octet-stream, and propagates errors', async () => {
    const bundle = createSampleBundle();
    const lenientJson = JSON.stringify({
      summary: '',
      segments: [
        { segmentIndex: 0, title: '沸腾红油爆款开场', narration: '', visualPrompt: '九宫格红油沸腾慢动作特写', cameraHint: '', imagePrompt: '9:16 电影级首帧' },
      ],
    });
    const merged = parseEnhancedVisualPlanResponse(lenientJson, bundle.visualPlan);
    expect(merged.summary).toBe('原始摘要');
    expect(merged.segments[0]!.title).toBe('沸腾红油爆款开场');
    expect(merged.segments[0]!.narration).toBe('原始口播文案');
    expect(merged.segments[0]!.cameraHint).toBe('原始运镜');
    expect(parseEnhancedVisualPlanResponse('not json', bundle.visualPlan)).toEqual(bundle.visualPlan);

    const stub = createStubStorage();
    const mockChannel: ChannelConfig = {
      id: 'ch_1', name: 'Mock', capability: 'IMAGE', driver: 'mock',
      baseUrl: 'https://mock.local', apiKey: 'mock-key', model: 'mock-model',
      enabled: true, weight: 100, featureTags: [],
    };
    const fakeRouter = {
      completeText: async () => ({ data: { content: lenientJson } }),
      generateImage: async () => ({ data: { images: [{ url: 'https://93.184.216.34/temp-photo' }] } }),
      analyzeImage: async () => ({
        data: {
          tags: {
            category: '餐饮火锅', subjects: ['九宫格红油锅底'], colors: ['红金'],
            scene: '暖光实拍', mood: '食欲满满', sellingPoints: ['现炒牛油'], composition: '俯拍特写',
          },
          summary: '红油翻滚', rawContent: '',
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
          new Response(new Uint8Array(MINIMAL_JPEG_BUFFER), {
            status: 200,
            headers: { 'content-type': 'application/octet-stream' },
          }),
      },
    );

    const persistedUrl = await creative.generateKeyframeImage('usr_1', '红油火锅', '9:16');
    expect(persistedUrl).toMatch(/^\/api\/v1\/media\/files\/users\/usr_1\/assets\/.*keyframe\.jpg$/);
    expect(stub.uploadedFiles).toEqual(['keyframe.jpg']);

    const vlm = await creative.analyzeImageAsset({ buffer: createMinimalValidPngBuffer(), mimeType: 'image/png' }, '主菜');
    expect(vlm?.category).toBe('餐饮火锅');

    const failingCreative = new CreativeAssistService(
      { getActiveHubChannels: async () => [mockChannel] },
      stub.storage,
      {
        createRouter: () => fakeRouter,
        fetchImpl: async () => new Response('<html>bad</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
      },
    );
    await expect(failingCreative.generateKeyframeImage('usr_1', '红油火锅', '9:16')).rejects.toMatchObject({
      code: 'UPSTREAM_PROVIDER_ERROR',
    });
  });
});
