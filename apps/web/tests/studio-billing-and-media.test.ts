// Unit tests for studio billing, multi-image URL binding, dialog scroll lock, and channel presets/meta.
import { getPresetsForCapability } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import {
  applyPresetToForm,
  buildCapabilitiesMeta,
  defaultDriverForCapability,
  resetFormForCapability,
  toChannelFormState,
} from '../src/components/admin/ChannelCapabilitySections';
import { filterRemoteModels } from '../src/components/admin/ChannelModelPicker';
import { shouldClearRemoteModelsOnPatch } from '../src/components/admin/channel-drawer-actions';
import {
  buildMultiImageSegments,
  computeStudioBilling,
  extractSelectedSegmentImageMap,
  parseImageUrlList,
} from '../src/components/studio/studio-helpers';
import {
  acquireBodyScrollLock,
  getOpenDialogCount,
  releaseBodyScrollLock,
} from '../src/components/ui/dialog-hooks';

describe('studio dynamic billing & multi-image helpers', () => {
  it('computes exact single-clip and multi-segment billing across draft, hint, and batch counts', () => {
    expect(
      computeStudioBilling({
        structureMode: 'SINGLE_CLIP',
        copyText: '',
        segmentCountHint: 4,
        draftSegmentsCount: 0,
        assetsCount: 3,
        templateBaseCost: 1,
        batchCount: 2,
      }),
    ).toEqual({ effectiveSegments: 1, unitCost: 1, totalCost: 2 });

    expect(
      computeStudioBilling({
        structureMode: 'MULTI_SEGMENT',
        copyText: '',
        segmentCountHint: null,
        draftSegmentsCount: 0,
        assetsCount: 3,
        templateBaseCost: 1,
        batchCount: 2,
      }),
    ).toEqual({ effectiveSegments: 3, unitCost: 3, totalCost: 6 });

    expect(
      computeStudioBilling({
        structureMode: 'MULTI_SEGMENT',
        copyText: '短文案',
        segmentCountHint: 2,
        draftSegmentsCount: 5,
        assetsCount: 2,
        templateBaseCost: 2,
        batchCount: 3,
      }),
    ).toEqual({ effectiveSegments: 5, unitCost: 10, totalCost: 30 });
  });

  it('parses deduplicated HTTP(S) image URLs with 8-item cap and flags invalid protocols', () => {
    const raw = [
      'https://cdn.example.com/a.jpg',
      'https://cdn.example.com/a.jpg, http://img.example.com/b.png',
      'ftp://bad.example.com/c.png',
      'not-a-url',
    ].join('\n');
    const parsed = parseImageUrlList(raw);
    expect(parsed.valid).toEqual(['https://cdn.example.com/a.jpg', 'http://img.example.com/b.png']);
    expect(parsed.invalid).toEqual(['ftp://bad.example.com/c.png', 'not-a-url']);

    const ten = Array.from({ length: 10 }, (_, i) => `https://cdn.example.com/${i}.png`).join('\n');
    expect(parseImageUrlList(ten).valid).toHaveLength(8);
  });

  it('builds sequential multi-image segments binding each asset to its own segment', () => {
    const segs = buildMultiImageSegments(
      [
        { id: 'a1', fileName: '1.jpg', publicUrl: '/api/v1/media/files/1.jpg', roleTag: '招牌产品' },
        { id: 'a2', fileName: '2.jpg', publicUrl: '/api/v1/media/files/2.jpg', roleTag: '门店门头' },
      ],
      5,
      '第一句卖点。第二句福利。',
      '火锅引流',
    );
    expect(segs).toHaveLength(2);
    expect(segs[0]!.boundAssetId).toBe('a1');
    expect(segs[0]!.selectedImageUrl).toBe('/api/v1/media/files/1.jpg');
    expect(segs[0]!.endImageUrl).toBeNull();
    expect(segs[0]!.referenceImageUrls).toEqual(['/api/v1/media/files/1.jpg']);
    expect(segs[1]!.boundAssetId).toBe('a2');
    expect(segs[1]!.narration).toBe('第二句福利');
  });

  it('excludes unselected AI keyframes from extractSelectedSegmentImageMap', () => {
    const emptyMap = extractSelectedSegmentImageMap([
      {
        id: 'img-1',
        segmentIndex: 1,
        imageUrl: '/api/v1/media/files/users/u1/outputs/kf1.png',
        prompt: 'p',
        selected: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(emptyMap).toEqual({});

    const pickedMap = extractSelectedSegmentImageMap([
      {
        id: 'img-1',
        segmentIndex: 1,
        imageUrl: '/api/v1/media/files/users/u1/outputs/kf1.png',
        prompt: 'p',
        selected: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'img-2',
        segmentIndex: 1,
        imageUrl: '/api/v1/media/files/users/u1/outputs/kf2.png',
        prompt: 'p',
        selected: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(pickedMap).toEqual({ '1': '/api/v1/media/files/users/u1/outputs/kf2.png' });
  });
});

describe('dialog ref-counted body scroll lock', () => {
  it('locks overflow across nested dialogs and restores original value on final release', () => {
    const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const style = { overflow: 'auto' };
    Object.defineProperty(globalThis, 'document', {
      value: { body: { style } },
      configurable: true,
      writable: true,
    });
    try {
      expect(getOpenDialogCount()).toBe(0);
      acquireBodyScrollLock();
      expect(getOpenDialogCount()).toBe(1);
      expect(style.overflow).toBe('hidden');

      acquireBodyScrollLock();
      expect(getOpenDialogCount()).toBe(2);
      expect(style.overflow).toBe('hidden');

      releaseBodyScrollLock();
      expect(getOpenDialogCount()).toBe(1);
      expect(style.overflow).toBe('hidden');

      releaseBodyScrollLock();
      expect(getOpenDialogCount()).toBe(0);
      expect(style.overflow).toBe('auto');

      releaseBodyScrollLock();
      expect(getOpenDialogCount()).toBe(0);
      expect(style.overflow).toBe('auto');
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, 'document', prevDescriptor);
      } else {
        delete (globalThis as Record<string, unknown>)['document'];
      }
    }
  });
});

describe('admin channel presets, first/last frame, and advanced meta', () => {
  it('applies VIDEO and AUDIO presets while preserving typed apiKey and forwarding capabilitiesMeta', () => {
    const base = { ...toChannelFormState(null, 'VIDEO'), apiKey: 'sk-keep-me' };
    const jimeng = getPresetsForCapability('VIDEO').find((p) => p.driver === 'jimeng-compat')!;
    const mergedVideo = { ...base, ...applyPresetToForm(jimeng), submitPath: ' /v2/submit ', healthPath: ' /models ' };
    expect(mergedVideo.apiKey).toBe('sk-keep-me');
    expect(mergedVideo.supportsFirstLastFrame).toBe(true);
    const videoMeta = buildCapabilitiesMeta(mergedVideo);
    expect(videoMeta.supportsFirstLastFrame).toBe(true);
    expect(videoMeta.submitPath).toBe('/v2/submit');
    expect(videoMeta.healthPath).toBe('/models');

    const fish = getPresetsForCapability('AUDIO').find((p) => p.capabilitiesMeta?.protocol === 'fish')!;
    const mergedAudio = { ...toChannelFormState(null, 'AUDIO'), ...applyPresetToForm(fish), authHeaderMode: 'bearer' as const };
    const audioMeta = buildCapabilitiesMeta(mergedAudio);
    expect(audioMeta.protocol).toBe('fish');
    expect(audioMeta.ttsPath).toBe('/v1/tts');
    expect(audioMeta.clonePath).toBe('/model');
    expect(audioMeta.authHeaderMode).toBe('bearer');
  });

  it('includes anthropicVersion only for anthropic-compat and chatPath for LLM/VLM', () => {
    const claude = getPresetsForCapability('LLM').find((p) => p.driver === 'anthropic-compat')!;
    const form = {
      ...toChannelFormState(null, 'LLM'),
      ...applyPresetToForm(claude),
      authHeaderMode: 'x-api-key' as const,
      anthropicVersion: '2023-06-01',
      chatPath: '/v1/messages',
    };
    const meta = buildCapabilitiesMeta(form);
    expect(meta.authHeaderMode).toBe('x-api-key');
    expect(meta.anthropicVersion).toBe('2023-06-01');
    expect(meta.chatPath).toBe('/v1/messages');

    const nonAnthropic = buildCapabilitiesMeta({ ...form, driver: 'openai-compat' });
    expect(nonAnthropic.anthropicVersion).toBeUndefined();
  });

  it('resets stale preset and custom path fields on capability switch while preserving apiKey', () => {
    const claude = getPresetsForCapability('LLM').find((p) => p.driver === 'anthropic-compat')!;
    const llmDraft = {
      ...toChannelFormState(null, 'LLM'),
      ...applyPresetToForm(claude),
      apiKey: 'sk-preserve-key',
      weight: 200,
      maxConcurrency: 8,
      authHeaderMode: 'x-api-key' as const,
      anthropicVersion: '2023-06-01',
      chatPath: '/v1/messages',
      healthPath: '/v1/models',
    };
    const switchedToVideo = resetFormForCapability(llmDraft, 'VIDEO');
    expect(switchedToVideo.capability).toBe('VIDEO');
    expect(switchedToVideo.driver).toBe(defaultDriverForCapability('VIDEO'));
    expect(switchedToVideo.apiKey).toBe('sk-preserve-key');
    expect(switchedToVideo.weight).toBe(200);
    expect(switchedToVideo.maxConcurrency).toBe(8);
    expect(switchedToVideo.name).toBe('');
    expect(switchedToVideo.baseUrl).toBe('');
    expect(switchedToVideo.modelId).toBe('');
    expect(switchedToVideo.authHeaderMode).toBe('');
    expect(switchedToVideo.anthropicVersion).toBe('');
    expect(switchedToVideo.chatPath).toBe('');
    expect(switchedToVideo.healthPath).toBe('');
    expect(switchedToVideo.audioProtocol).toBe('openai');
  });

  it('filters remote models case-insensitively and preserves list on modelId updates', () => {
    const models = [
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', ownedBy: 'anthropic' },
      { id: 'gpt-6.2-sol', ownedBy: 'openai' },
      { id: 'veo-3.1-generate-preview', label: 'Veo 3.1' },
    ];
    expect(filterRemoteModels(models, '')).toHaveLength(3);
    expect(filterRemoteModels(models, 'CLAUDE').map((m) => m.id)).toEqual(['claude-sonnet-5-5']);
    expect(filterRemoteModels(models, 'openai').map((m) => m.id)).toEqual(['gpt-6.2-sol']);
    expect(filterRemoteModels(models, 'veo 3.1').map((m) => m.id)).toEqual(['veo-3.1-generate-preview']);
    expect(filterRemoteModels(models, 'nonexistent')).toEqual([]);

    expect(shouldClearRemoteModelsOnPatch({ modelId: 'gpt-6.2-sol' })).toBe(false);
    expect(shouldClearRemoteModelsOnPatch({ weight: 50 })).toBe(false);
    expect(shouldClearRemoteModelsOnPatch({ baseUrl: 'https://api.openai.com/v1' })).toBe(true);
    expect(shouldClearRemoteModelsOnPatch({ driver: 'anthropic-compat' })).toBe(true);
    expect(shouldClearRemoteModelsOnPatch({ apiKey: 'sk-new' })).toBe(true);
  });
});
