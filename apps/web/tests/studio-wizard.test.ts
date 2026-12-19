// Unit tests verifying 5-step Studio wizard adjacency helpers and completion inference.
import { describe, expect, it } from 'vitest';
import { getAdjacentStudioSteps, inferCompletedStages } from '../src/components/studio/studio-helpers';

describe('5-step studio wizard navigation and completion inference', () => {
  it('resolves exact prev/next step adjacency across all 5 studio steps', () => {
    const step1 = getAdjacentStudioSteps('template');
    expect(step1.prev).toBeNull();
    expect(step1.next?.id).toBe('materials');
    expect(step1.index).toBe(0);
    expect(step1.total).toBe(5);

    const step2 = getAdjacentStudioSteps('materials');
    expect(step2.prev?.id).toBe('template');
    expect(step2.next?.id).toBe('copy');

    const step3 = getAdjacentStudioSteps('copy');
    expect(step3.prev?.id).toBe('materials');
    expect(step3.next?.id).toBe('visual');

    const step4 = getAdjacentStudioSteps('visual');
    expect(step4.prev?.id).toBe('copy');
    expect(step4.next?.id).toBe('render');

    const step5 = getAdjacentStudioSteps('render');
    expect(step5.prev?.id).toBe('visual');
    expect(step5.next).toBeNull();
    expect(step5.index).toBe(4);
  });

  it('infers completion status cleanly across all 5 StudioStepIds', () => {
    const empty = inferCompletedStages({
      assetsCount: 0,
      businessName: '',
      productHighlights: '',
      copyText: '',
      segments: [],
      workflow: null,
    });
    expect(empty).toEqual({
      template: true,
      materials: false,
      copy: false,
      visual: false,
      render: false,
    });

    const partial = inferCompletedStages({
      assetsCount: 1,
      businessName: '',
      productHighlights: '',
      copyText: '鲜切毛肚限时特惠',
      segments: [
        {
          segmentIndex: 1,
          title: '段1',
          durationSec: 5,
          narration: '鲜切毛肚',
          visualPrompt: 'p',
          cameraHint: 'c',
          imagePrompt: 'i',
        },
      ],
      workflow: null,
    });
    expect(partial).toEqual({
      template: true,
      materials: true,
      copy: true,
      visual: true,
      render: false,
    });
  });
});
