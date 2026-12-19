// Unit tests verifying live multi-segment billing, multi-image URL parsing, binding, and dialog scroll lock.
import { describe, expect, it } from 'vitest';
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
