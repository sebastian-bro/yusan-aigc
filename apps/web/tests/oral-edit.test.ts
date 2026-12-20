// Unit tests for Oral-Edit overlay/subtitle time sync, Remotion TSX export, dual quota, and CODE_VIDEO presets.
import { getDriversForCapability, getPresetsForCapability, type OralEditScript } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import {
  ORAL_MAX_VIDEO_BYTES,
  createDefaultOverlay,
  findActiveOverlayAtTime,
  findActiveSubtitleAtTime,
  findNextPlayableTime,
  generateRemotionTsxCode,
  isOralProjectRendering,
  parseOralBulletLines,
  sourceTimeToTrimmedTime,
  trimmedTimeToSourceTime,
} from '../src/components/oral-edit/oral-helpers';
import { buildAppPath, parseAppLocation } from '../src/lib/url-nav';
import { formatOralEditQuotaLabel } from '../src/stores/auth.store';

describe('oral-edit helpers, Remotion TSX export, and dual quota labels', () => {
  it('resolves active overlays, timed subtitles, and silence-skip jump targets accurately', () => {
    const ov1 = createDefaultOverlay('CODE_BLOCK', 2, 20, 'BOTTOM_CARD');
    const ov2 = createDefaultOverlay('FLOW_DIAGRAM', 8, 20, 'TOP_CARD');
    expect(findActiveOverlayAtTime([ov1, ov2], 1.5)).toBeNull();
    expect(findActiveOverlayAtTime([ov1, ov2], 3.2)?.id).toBe(ov1.id);
    expect(findActiveOverlayAtTime([ov1, ov2], 9.0)?.id).toBe(ov2.id);

    const subs = [
      { startSec: 0, endSec: 2.5, text: '第一句口播' },
      { startSec: 2.6, endSec: 5.0, text: '第二句重点' },
    ];
    expect(findActiveSubtitleAtTime(subs, 1.2)?.text).toBe('第一句口播');
    expect(findActiveSubtitleAtTime(subs, 4.1)?.text).toBe('第二句重点');
    expect(findActiveSubtitleAtTime(subs, 6.0)).toBeNull();

    const keeps = [
      { startSec: 0.5, endSec: 3.0, durationSec: 2.5 },
      { startSec: 5.0, endSec: 8.5, durationSec: 3.5 },
    ];
    expect(findNextPlayableTime(keeps, 0.1)).toBe(0.5);
    expect(findNextPlayableTime(keeps, 1.5)).toBeNull();
    expect(findNextPlayableTime(keeps, 3.6)).toBe(5.0);
    expect(findNextPlayableTime(keeps, 9.0)).toBeNull();
  });

  it('generates runnable Remotion TSX code from OralEditScript with dimensions and duration', () => {
    const script: OralEditScript = {
      summaryTitle: '架构拆解演示',
      styleTheme: 'TECH_DARK',
      overlays: [createDefaultOverlay('CODE_BLOCK', 1, 12, 'BOTTOM_CARD')],
      subtitles: [{ startSec: 0, endSec: 3, text: '今天讲一讲程序化剪辑' }],
    };
    const tsx = generateRemotionTsxCode(
      { title: '口播演示', width: 1080, height: 1920, trimmedDurationSec: 12, sourceDurationSec: 15 },
      script,
    );
    expect(tsx).toContain("from 'remotion'");
    expect(tsx).toContain('OralEditComposition');
    expect(tsx).toContain('durationInFrames={360}');
    expect(tsx).toContain('width={1080} height={1920}');
    expect(tsx).toContain('架构拆解演示');
  });

  it('formats dual oral-edit quota labels, /oral-edit routing, and CODE_VIDEO presets/drivers', () => {
    expect(formatOralEditQuotaLabel({ oralEditQuotaRemaining: 12, oralEditQuotaUnlimited: false })).toBe('口播 12 次');
    expect(formatOralEditQuotaLabel({ oralEditQuotaRemaining: 0, oralEditQuotaUnlimited: true })).toBe('口播不限');

    const parsed = parseAppLocation('/oral-edit/');
    expect(parsed.tab).toBe('oral-edit');
    expect(buildAppPath(parsed)).toBe('/oral-edit');

    const codeDrivers = getDriversForCapability('CODE_VIDEO').map((d) => d.driver);
    expect(codeDrivers).toContain('anthropic-compat');
    expect(codeDrivers).toContain('gemini-compat');
    expect(codeDrivers).toContain('openai-compat');
    expect(codeDrivers).not.toContain('mock');

    const codePresets = getPresetsForCapability('CODE_VIDEO');
    expect(codePresets.length).toBeGreaterThanOrEqual(7);
  });

  it('round-trips sourceTimeToTrimmedTime and trimmedTimeToSourceTime across multi-gap keepSegments', () => {
    const keeps = [
      { startSec: 0.5, endSec: 3.0, durationSec: 2.5 },
      { startSec: 5.0, endSec: 8.5, durationSec: 3.5 },
      { startSec: 11.0, endSec: 14.0, durationSec: 3.0 },
    ];
    expect(sourceTimeToTrimmedTime(0.0, keeps)).toBe(0);
    expect(sourceTimeToTrimmedTime(0.5, keeps)).toBe(0);
    expect(sourceTimeToTrimmedTime(1.75, keeps)).toBe(1.25);
    expect(sourceTimeToTrimmedTime(4.2, keeps)).toBe(2.5);
    expect(sourceTimeToTrimmedTime(6.5, keeps)).toBe(4.0);
    expect(sourceTimeToTrimmedTime(9.8, keeps)).toBe(6.0);
    expect(sourceTimeToTrimmedTime(12.5, keeps)).toBe(7.5);
    expect(sourceTimeToTrimmedTime(18.0, keeps)).toBe(9.0);

    expect(trimmedTimeToSourceTime(0, keeps)).toBe(0.5);
    expect(trimmedTimeToSourceTime(1.25, keeps)).toBe(1.75);
    expect(trimmedTimeToSourceTime(2.5, keeps)).toBe(5.0);
    expect(trimmedTimeToSourceTime(4.0, keeps)).toBe(6.5);
    expect(trimmedTimeToSourceTime(6.0, keeps)).toBe(11.0);
    expect(trimmedTimeToSourceTime(7.5, keeps)).toBe(12.5);
    expect(trimmedTimeToSourceTime(9.0, keeps)).toBe(14.0);
    expect(trimmedTimeToSourceTime(15.0, keeps)).toBe(14.0);

    for (const trimmedSample of [0, 0.4, 2.5, 3.8, 6.0, 8.2, 9.0]) {
      const mappedSource = trimmedTimeToSourceTime(trimmedSample, keeps);
      expect(sourceTimeToTrimmedTime(mappedSource, keeps)).toBe(trimmedSample);
    }

    expect(sourceTimeToTrimmedTime(4.2, [])).toBe(4.2);
    expect(trimmedTimeToSourceTime(4.2, [])).toBe(4.2);
  });

  it('sanitizes empty bullet prefixes, enforces 200MB upload cap, and detects active render locks', () => {
    expect(ORAL_MAX_VIDEO_BYTES).toBe(200 * 1024 * 1024);
    expect(isOralProjectRendering({ status: 'QUEUED' })).toBe(true);
    expect(isOralProjectRendering({ status: 'PROCESSING' })).toBe(true);
    expect(isOralProjectRendering({ status: 'SCRIPT_READY' })).toBe(false);
    expect(isOralProjectRendering({ status: 'COMPLETED' })).toBe(false);
    expect(isOralProjectRendering(null)).toBe(false);

    expect(parseOralBulletLines('+ 效率提升\n- \n+   \n- 手动剪辑耗时\n普通要点')).toEqual([
      { text: '效率提升', tone: 'positive' },
      { text: '手动剪辑耗时', tone: 'negative' },
      { text: '普通要点', tone: 'neutral' },
    ]);
  });
});
