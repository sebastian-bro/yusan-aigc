// Unit and real FFmpeg integration tests for talking-head silence cutting and ASS overlay engine.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  ORAL_EDIT_STYLES,
  ORAL_LAYOUT_MODES,
  type OralEditOverlay,
  type OralEditScript,
} from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import {
  computeKeepSegmentsFromSilences,
  detectSilenceKeepSegments,
  extractMonoAudioForAsr,
  extractSampleKeyframes,
  probeVideoMetadata,
} from '../src/ffmpeg/oral-analyze.js';
import {
  buildOralOverlaysAss,
  buildTimedAssSubtitles,
} from '../src/ffmpeg/oral-overlay-ass.js';
import {
  buildOralFilterGraph,
  renderOralEditVideo,
} from '../src/ffmpeg/oral-render.js';
import { ORAL_ASS_THEMES, buildRoundedRectPath, highlightCodeLineAss } from '../src/ffmpeg/oral-syntax.js';
import { detectMediaFormat } from '../src/media-magic.js';

const execFileAsync = promisify(execFile);

function buildAllKindOverlays(): OralEditOverlay[] {
  return [
    {
      id: 'ov-code', startSec: 0.2, endSec: 2.2, kind: 'CODE_BLOCK', placement: 'TOP_CARD',
      title: '异步并发优化', language: 'ts',
      codeLines: ['async function run(n: number) {', '  const msg = "ok"; // fast', '  return n * 2;', '}'],
      highlightLines: [2], caption: '核心第 2 行提速 3 倍',
    },
    {
      id: 'ov-flow', startSec: 2.3, endSec: 4.3, kind: 'FLOW_DIAGRAM', placement: 'BOTTOM_CARD',
      title: '请求链路',
      nodes: [{ label: '上传原片', sub: 'MP4/MOV' }, { label: '去气口', sub: 'FFmpeg' }, { label: 'AI插卡', sub: 'ASS矢量' }],
    },
    {
      id: 'ov-metric', startSec: 4.4, endSec: 6.0, kind: 'METRIC_CARD', placement: 'RIGHT_PANEL',
      title: '性能指标',
      metrics: [{ label: '完播率', value: '82%', delta: '+24%' }, { label: '剪辑耗时', value: '18s', delta: '-70%' }],
    },
    {
      id: 'ov-cmp', startSec: 6.1, endSec: 7.5, kind: 'COMPARISON', placement: 'FULL_CUTAWAY',
      title: '方案对比',
      bullets: [
        { text: '单遍硬编码画质无损', tone: 'positive' },
        { text: '纯矢量零浏览器依赖', tone: 'positive' },
        { text: '人工手剪耗时 2 小时', tone: 'negative' },
      ],
    },
    {
      id: 'ov-list', startSec: 7.6, endSec: 9.0, kind: 'BULLET_LIST', placement: 'BOTTOM_CARD',
      title: '三个避坑点',
      bullets: [{ text: '不要堆砌大段纯文字', tone: 'neutral' }, { text: '保留自然呼吸节奏', tone: 'positive' }],
    },
    {
      id: 'ov-quote', startSec: 9.1, endSec: 10.5, kind: 'QUOTE_CALLOUT', placement: 'TOP_CARD',
      title: '金句提炼', quote: '代码可视化讲解，让技术口播完播率直接翻倍。',
    },
  ];
}

async function synthesizeTalkingHeadSample(filePath: string): Promise<void> {
  await execFileAsync(
    'ffmpeg',
    [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=#1e293b:s=720x1280:r=25:d=4',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=1.2',
      '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1.4',
      '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=44100:duration=1.4',
      '-filter_complex', '[1:a][2:a][3:a]concat=n=3:v=0:a=1[aout]',
      '-map', '0:v', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '96k', '-shortest', filePath,
    ],
    { windowsHide: true, timeout: 30_000 },
  );
}

describe('Oral-edit silence analyzer, procedural ASS overlays, and FFmpeg renderer', () => {
  it('computes padded keep segments, merges micro-gaps, and falls back on full silence', () => {
    const res = computeKeepSegmentsFromSilences(
      10,
      [{ start: 2.0, end: 3.5 }, { start: 5.0, end: 5.2 }],
      0.08,
    );
    expect(res.silenceCount).toBe(2);
    expect(res.keepSegments).toHaveLength(2);
    expect(res.keepSegments[0]).toEqual({ startSec: 0, endSec: 2.08, durationSec: 2.08 });
    expect(res.keepSegments[1]).toEqual({ startSec: 3.42, endSec: 10, durationSec: 6.58 });
    expect(res.trimmedDurationSec).toBe(8.66);
    expect(res.silenceRemovedSec).toBe(1.34);

    const allSilent = computeKeepSegmentsFromSilences(6, [{ start: 0, end: 6 }], 0.05);
    expect(allSilent.keepSegments).toEqual([{ startSec: 0, endSec: 6, durationSec: 6 }]);
    expect(allSilent.trimmedDurationSec).toBe(6);
    expect(allSilent.silenceRemovedSec).toBe(0);
  });

  it('generates vector ASS overlays for all 6 kinds, 5 themes, 4 placements, and neutralizes injection', () => {
    const overlays = buildAllKindOverlays();
    for (const styleTheme of ORAL_EDIT_STYLES) {
      const script: OralEditScript = { summaryTitle: '测试脚本', styleTheme, overlays, subtitles: [] };
      const ass = buildOralOverlaysAss(script, { width: 1080, height: 1920 });
      expect(ass).toContain('PlayResX: 1080');
      expect(ass).toContain('PlayResY: 1920');
      expect(ass).toContain('\\p1}');
      expect(ass).toContain('\\fad(220,220)');
      expect(ass).toContain(ORAL_ASS_THEMES[styleTheme].cardBg);
    }
    for (const placement of ORAL_LAYOUT_MODES) {
      const script: OralEditScript = {
        summaryTitle: '布局校验',
        styleTheme: 'TECH_DARK',
        overlays: [{ ...overlays[0]!, placement }],
        subtitles: [],
      };
      const landscapeAss = buildOralOverlaysAss(script, { width: 1920, height: 1080 });
      expect(landscapeAss).toContain('PlayResX: 1920');
      expect(landscapeAss).toContain('Dialogue:');
    }

    expect(buildRoundedRectPath(200, 100, 16)).toContain(' b ');
    const highlighted = highlightCodeLineAss('  const x = "{\\b1}\\N"; // note', ORAL_ASS_THEMES.TECH_DARK);
    expect(highlighted.startsWith('\\h\\h')).toBe(true);
    expect(highlighted).toContain('\\{\\\u2060b1\\}\\\u2060N');

    const maliciousScript: OralEditScript = {
      summaryTitle: '安全测试',
      styleTheme: 'CLEAN_LIGHT',
      overlays: [{
        id: 'inj', startSec: 0, endSec: 2, kind: 'QUOTE_CALLOUT', placement: 'TOP_CARD',
        title: '{\\fs999}Title\\NInject', quote: 'Line {\\c&H0000FF&}bad\\Nbreak',
      }],
      subtitles: [{ startSec: 0, endSec: 1.8, text: '字幕{\\r}测试\\N换行' }],
    };
    const safeOverlayAss = buildOralOverlaysAss(maliciousScript, { width: 1080, height: 1920 });
    expect(safeOverlayAss).not.toContain('{\\fs999}');
    expect(safeOverlayAss).not.toContain('{\\c&H0000FF&}');
    const timedSubAss = buildTimedAssSubtitles(maliciousScript.subtitles, { width: 1080, height: 1920 });
    expect(timedSubAss).toContain('Dialogue: 0,0:00:00.00,0:00:01.80,Default');
    expect(timedSubAss).not.toContain('{\\r}');
    expect(buildTimedAssSubtitles(maliciousScript.subtitles, { width: 1080, height: 1920 }, {
      enabled: false, stylePreset: 'CLASSIC_OUTLINE', positionPreset: 'BOTTOM_SAFE', fontSize: 'MD', marginBottomPct: 16,
    })).toBe('');
  });

  it('builds safe no-audio filter graphs cleanly without audio concat pads', () => {
    const graph = buildOralFilterGraph({
      width: 721,
      height: 1281,
      hasAudio: false,
      cutSegments: [
        { startSec: 0, endSec: 1.2, durationSec: 1.2 },
        { startSec: 2.6, endSec: 4.0, durationSec: 1.4 },
      ],
    });
    expect(graph.audioMap).toBeNull();
    expect(graph.filterGraph).toContain('concat=n=2:v=1:a=0[vcut]');
    expect(graph.filterGraph).toContain('scale=720:1280');
    expect(graph.filterGraph).not.toContain('atrim');
  });

  it('probes, removes silence, extracts keyframes/ASR audio, and renders MP4 + cover via real FFmpeg', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'yusan-oral-test-'));
    try {
      const sourcePath = join(dir, 'source.mp4');
      const outputPath = join(dir, 'rendered.mp4');
      const coverPath = join(dir, 'cover.jpg');
      const asrAudioPath = join(dir, 'asr.mp3');
      const framesDir = join(dir, 'frames');
      await synthesizeTalkingHeadSample(sourcePath);

      const meta = await probeVideoMetadata(sourcePath);
      expect(meta.width).toBe(720);
      expect(meta.height).toBe(1280);
      expect(meta.hasAudio).toBe(true);
      expect(meta.aspectRatio).toBe('9:16');
      expect(meta.durationSec).toBeGreaterThan(3.7);

      const silence = await detectSilenceKeepSegments(sourcePath, 'BALANCED', meta.durationSec);
      expect(silence.silenceRemovedSec).toBeGreaterThan(0.8);
      expect(silence.keepSegments.length).toBeGreaterThanOrEqual(2);

      const frames = await extractSampleKeyframes(sourcePath, meta.durationSec, framesDir, 2);
      expect(frames).toHaveLength(2);
      expect(detectMediaFormat(readFileSync(frames[0]!))?.extension).toBe('jpg');
      expect(await extractMonoAudioForAsr(sourcePath, asrAudioPath)).toBe(true);

      const script: OralEditScript = {
        summaryTitle: '口播代码实测',
        styleTheme: 'TECH_DARK',
        overlays: [
          {
            id: 'c1', startSec: 0.1, endSec: 1.3, kind: 'CODE_BLOCK', placement: 'TOP_CARD',
            title: '并发批处理', language: 'ts',
            codeLines: ['const res = await Promise.all(tasks);', 'return res.filter(Boolean);'],
            highlightLines: [1],
          },
          {
            id: 'f1', startSec: 1.4, endSec: 2.5, kind: 'FLOW_DIAGRAM', placement: 'BOTTOM_CARD',
            title: '剪辑管线',
            nodes: [{ label: '去静音' }, { label: '矢量插卡' }, { label: '单遍导出' }],
          },
        ],
        subtitles: [
          { startSec: 0, endSec: 1.2, text: '先自动切除口播里的气口停顿' },
          { startSec: 1.3, endSec: 2.5, text: '再同步叠加代码卡片和流程架构图' },
        ],
      };

      const progressMarks: number[] = [];
      const rendered = await renderOralEditVideo({
        sourcePath, outputPath, coverPath, tempDir: join(dir, 'work'),
        width: meta.width, height: meta.height, hasAudio: meta.hasAudio,
        cutSilence: true, keepSegments: silence.keepSegments, sourceDurationSec: meta.durationSec,
        editScript: script, enableSubtitle: true,
        onProgress: (pct) => { progressMarks.push(pct); },
      });

      expect(rendered.usedSilenceCut).toBe(true);
      expect(progressMarks.at(-1)).toBe(100);
      expect(detectMediaFormat(readFileSync(outputPath))?.extension).toBe('mp4');
      expect(detectMediaFormat(readFileSync(coverPath))?.extension).toBe('jpg');
      const outMeta = await probeVideoMetadata(outputPath);
      expect(outMeta.durationSec).toBeLessThan(meta.durationSec - 0.6);
      expect(outMeta.hasAudio).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
