// Unit tests for multi-segment video quota billing, segment estimation, and multi-image schemas.
import { describe, expect, it } from 'vitest';
import {
  BindSegmentImageInputSchema,
  BuildVisualPlanInputSchema,
  calculateFissionVideoCost,
  calculateWorkflowVideoCost,
  compileVisualPlanFromCopy,
  estimateVisualSegmentCount,
  GenerateCopyInputSchema,
  GenerateImagesInputSchema,
  GenerateVideoInputSchema,
  ImportImageUrlsInputSchema,
  UpdateAssetInputSchema,
  VisualSegmentSchema,
} from '../src/index.js';

describe('multi-segment estimation and exact video quota billing', () => {
  it('estimates segment count deterministically across SINGLE_CLIP, explicit count, assets, and copy length', () => {
    expect(estimateVisualSegmentCount('任意长度文案', 'SINGLE_CLIP', 4, 5)).toBe(1);
    expect(estimateVisualSegmentCount('短文案', 'MULTI_SEGMENT', 5)).toBe(5);
    expect(estimateVisualSegmentCount('短文案', 'MULTI_SEGMENT', 10)).toBe(10);
    expect(estimateVisualSegmentCount('短文案', 'MULTI_SEGMENT', 15)).toBe(12);
    expect(estimateVisualSegmentCount('   ', 'MULTI_SEGMENT', undefined, 3)).toBe(3);
    expect(estimateVisualSegmentCount('', 'MULTI_SEGMENT', undefined, 10)).toBe(8);
    expect(estimateVisualSegmentCount('不到四十五字的精简文案', 'MULTI_SEGMENT')).toBe(2);
    expect(estimateVisualSegmentCount('字'.repeat(80), 'MULTI_SEGMENT')).toBe(3);
    expect(estimateVisualSegmentCount('字'.repeat(130), 'MULTI_SEGMENT')).toBe(4);
  });

  it('calculates exact workflow and fission video costs per segment and batch', () => {
    expect(calculateWorkflowVideoCost({ structureMode: 'SINGLE_CLIP', segmentCount: 3 })).toEqual({
      effectiveSegments: 1,
      unitCost: 1,
      totalCost: 1,
    });
    expect(calculateWorkflowVideoCost({ structureMode: 'MULTI_SEGMENT', segmentCount: 3 })).toEqual({
      effectiveSegments: 3,
      unitCost: 3,
      totalCost: 3,
    });
    expect(
      calculateWorkflowVideoCost({ structureMode: 'MULTI_SEGMENT', segmentCount: 3, batchCount: 2 }),
    ).toEqual({
      effectiveSegments: 3,
      unitCost: 3,
      totalCost: 6,
    });
    expect(
      calculateFissionVideoCost({ structureMode: 'MULTI_SEGMENT', segmentCount: 3, variantCount: 2 }),
    ).toEqual({
      effectiveSegments: 3,
      perVariantCost: 3,
      totalCost: 6,
    });
  });
});

describe('multi-image URL import, frame binding, and extended workflow schemas', () => {
  it('validates ImportImageUrlsInputSchema strictly for 1..8 http/https URLs', () => {
    const ok = ImportImageUrlsInputSchema.parse({
      urls: ['https://cdn.example.com/a.jpg', 'http://img.example.com/b.png'],
      roleTag: '菜品实拍',
    });
    expect(ok.urls).toHaveLength(2);
    expect(ok.roleTag).toBe('菜品实拍');
    expect(ImportImageUrlsInputSchema.safeParse({ urls: [] }).success).toBe(false);
    expect(ImportImageUrlsInputSchema.safeParse({ urls: ['ftp://cdn.example.com/a.jpg'] }).success).toBe(false);
    expect(ImportImageUrlsInputSchema.safeParse({ urls: ['javascript:alert(1)'] }).success).toBe(false);
    expect(
      ImportImageUrlsInputSchema.safeParse({
        urls: Array.from({ length: 9 }, (_, i) => `https://cdn.example.com/${i}.png`),
      }).success,
    ).toBe(false);
  });

  it('validates asset tags, segment frame bindings, multi-image VisualSegment, and compiler integration', () => {
    expect(UpdateAssetInputSchema.parse({ roleTag: '首帧主角' }).roleTag).toBe('首帧主角');
    expect(
      BindSegmentImageInputSchema.parse({
        segmentIndex: 1,
        imageUrl: '/api/v1/media/files/users/u1/assets/a.png',
      }).role,
    ).toBe('FIRST_FRAME');
    expect(
      BindSegmentImageInputSchema.parse({
        segmentIndex: 2,
        imageUrl: null,
        role: 'LAST_FRAME',
      }).role,
    ).toBe('LAST_FRAME');

    const seg = VisualSegmentSchema.parse({
      segmentIndex: 1,
      title: '开场抓人',
      durationSec: 5,
      narration: '鲜切现煮',
      visualPrompt: '热锅特写',
      imagePrompt: '热锅首帧',
      selectedImageUrl: '/api/v1/media/files/users/u1/assets/start.png',
      endImageUrl: '/api/v1/media/files/users/u1/assets/end.png',
      referenceImageUrls: [
        '/api/v1/media/files/users/u1/assets/ref1.png',
        '/api/v1/media/files/users/u1/assets/ref2.png',
      ],
    });
    expect(seg.endImageUrl).toContain('end.png');
    expect(seg.referenceImageUrls).toHaveLength(2);
    expect(
      BindSegmentImageInputSchema.parse({
        segmentIndex: 2,
        imageUrl: '/api/v1/media/files/users/u1/assets/end.png',
        role: 'LAST_FRAME',
        segments: [seg, { ...seg, segmentIndex: 2 }],
      }).segments,
    ).toHaveLength(2);

    expect(
      GenerateCopyInputSchema.parse({ templateId: 'tpl_1', mode: 'SAVE_DRAFT' }).mode,
    ).toBe('SAVE_DRAFT');
    expect(
      BuildVisualPlanInputSchema.parse({
        copyText: '口播文案',
        aspectRatio: '9:16',
        clipDurationSec: 5,
        sourceAssetIds: ['a1', 'a2'],
      }).sourceAssetIds,
    ).toEqual(['a1', 'a2']);
    expect(
      GenerateImagesInputSchema.parse({
        aspectRatio: '9:16',
        sourceAssetIds: ['a1'],
        segments: [seg],
      }).segments,
    ).toHaveLength(1);

    const videoIn = GenerateVideoInputSchema.parse({
      templateId: 'tpl_1',
      structureMode: 'MULTI_SEGMENT',
      aspectRatio: '9:16',
      clipDurationSec: 5,
      segmentCount: 12,
      generateKeyframes: true,
      idempotencyKey: 'idem_multi_001',
    });
    expect(videoIn.segmentCount).toBe(12);
    expect(videoIn.generateKeyframes).toBe(true);

    const plan = compileVisualPlanFromCopy({
      copyText: '',
      structureMode: 'MULTI_SEGMENT',
      aspectRatio: '9:16',
      clipDurationSec: 5,
      sourceAssetIds: ['a1', 'a2', 'a3'],
      template: {
        id: 'tpl_1',
        slug: 'short-drama-restaurant',
        name: '短剧反转',
        category: 'RESTAURANT',
        styleGuideSummary: '真实烟火气',
        fullSkillMd: '# 规范',
        shortRule: '前3秒吸睛',
      },
      menuItems: [],
    });
    expect(plan.visualPlan.segments).toHaveLength(3);
    expect(plan.visualPlan.segments[0]?.endImageUrl).toBeNull();
    expect(plan.visualPlan.segments[2]?.boundAssetId).toBe('a3');
  });
});
