// Unit tests for watermark-free FFmpeg command builders covering cover, concat, audio, and safety.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildAssSubtitles,
  buildConcatArgs,
  buildCoverArgs,
  buildPostProdArgs,
  buildSrtSubtitles,
  defaultMaxCharsForAspectRatio,
  splitSubtitleLines,
} from '../src/ffmpeg/command-builder.js';
import type { FfmpegExecutor } from '../src/ffmpeg/runner.js';
import { FfmpegPostProdProcessor } from '../src/orchestrator/post-prod.js';
import { TEST_S3_ORIGIN, createMemoryHarness } from './harness.js';

describe('FFmpeg command builders', () => {
  it('builds high-res WebP cover extraction args with aspect-ratio scaling', () => {
    const args = buildCoverArgs({
      inputPath: '/tmp/work/final.mp4',
      outputPath: '/tmp/work/cover.webp',
      timestampSec: 1.25,
      aspectRatio: '9:16',
      quality: 90,
    });
    expect(args).toContain('-ss');
    expect(args[args.indexOf('-ss') + 1]).toBe('1.250');
    expect(args).toContain('libwebp');
    expect(args[args.indexOf('-quality') + 1]).toBe('90');
    expect(args[args.indexOf('-vf') + 1]).toContain('scale=1080:1920');
    expect(args[args.length - 1]).toBe('/tmp/work/cover.webp');
  });

  it('builds normalized multi-shot concat filtergraph across 9:16, 16:9, and 1:1 with audio sync', () => {
    const args = buildConcatArgs({
      aspectRatio: '16:9',
      fps: 30,
      outputPath: '/tmp/work/concat.mp4',
      shots: [
        { path: '/tmp/work/s1.mp4', durationSec: 4, hasAudio: false },
        { path: '/tmp/work/s2.mp4', durationSec: 5, hasAudio: true },
        { path: '/tmp/work/s3.mp4', durationSec: 3, hasAudio: false },
      ],
    });
    const filter = args[args.indexOf('-filter_complex') + 1] ?? '';
    expect(filter).toContain('scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080');
    expect(filter).toContain('anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=4.000');
    expect(filter).toContain('[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,aresample=async=1');
    expect(filter).toContain('[v0][a0][v1][a1][v2][a2]concat=n=3:v=1:a=1[vout][aout]');

    const squareArgs = buildConcatArgs({
      aspectRatio: '1:1',
      outputPath: '/tmp/work/sq.mp4',
      shots: [{ path: '/tmp/work/s1.mp4', durationSec: 3 }],
    });
    expect(squareArgs[squareArgs.indexOf('-filter_complex') + 1]).toContain('scale=1080:1080');
  });

  it('produces watermark-free post-prod output with zero watermark drawtext', () => {
    const args = buildPostProdArgs({
      inputVideoPath: '/tmp/work/in.mp4',
      outputPath: '/tmp/work/out.mp4',
      aspectRatio: '9:16',
      totalDurationSec: 12,
    });
    const filter = args[args.indexOf('-filter_complex') + 1] ?? '';
    expect(filter).not.toContain('drawtext=');
    expect(filter).not.toContain('御三万象');
  });

  it('builds full post-prod pipeline with subtitles, ducked BGM + voiceover mix, and promo ending card', () => {
    const args = buildPostProdArgs({
      inputVideoPath: '/tmp/work/concat.mp4',
      outputPath: '/tmp/work/final.mp4',
      aspectRatio: '9:16',
      totalDurationSec: 12,
      subtitlePath: '/tmp/work/subtitles.srt',
      voiceoverAudioPath: '/tmp/work/voice.mp3',
      bgmAudioPath: '/tmp/work/bgm.mp3',
      bgmVolume: 0.2,
      endingCardText: '限时双人餐88元',
      endingCardDurationSec: 2.5,
    });
    const filter = args[args.indexOf('-filter_complex') + 1] ?? '';
    expect(args).toContain('-stream_loop');
    expect(args).toContain('-shortest');
    expect(filter).toContain("subtitles='/tmp/work/subtitles.srt'");
    expect(filter).toContain('sidechaincompress=');
    expect(filter).toContain('amix=inputs=2:duration=first:dropout_transition=2[aout]');
    expect(filter).toContain('between(t,9.50,12.00)');
    expect(filter).toContain("text='限时双人餐88元'");
  });

  it('rejects control characters and safely isolates shell metacharacters in argument arrays', () => {
    expect(() =>
      buildCoverArgs({
        inputPath: '/tmp/work/bad\nrm -rf /',
        outputPath: '/tmp/work/out.webp',
      }),
    ).toThrow(/control characters/i);

    expect(() =>
      buildPostProdArgs({
        inputVideoPath: '/tmp/work/in.mp4',
        outputPath: '/tmp/work/out.mp4',
        aspectRatio: '9:16',
        totalDurationSec: 10,
        endingCardText: 'bad\0null',
      }),
    ).toThrow(/control characters/i);

    const safeArgs = buildPostProdArgs({
      inputVideoPath: '/tmp/work/in;rm -rf.mp4',
      outputPath: '/tmp/work/out.mp4',
      aspectRatio: '9:16',
      totalDurationSec: 10,
      endingCardText: "店名:优惠;100%'特价'",
    });
    expect(safeArgs[safeArgs.indexOf('-i') + 1]).toBe('/tmp/work/in;rm -rf.mp4');
    const filter = safeArgs[safeArgs.indexOf('-filter_complex') + 1] ?? '';
    expect(filter).toContain('\\:');
    expect(filter).toContain('\\;');
    expect(filter).toContain('\\%');
  });

  it('formats sequential SRT subtitle cues cleanly', () => {
    const srt = buildSrtSubtitles([
      { durationSec: 3.5, text: '同城吃货先别划走' },
      { durationSec: 2, text: '   ' },
      { durationSec: 4, text: '左下角领券' },
    ]);
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:03,500\n同城吃货先别划走');
    expect(srt).toContain('2\n00:00:05,500 --> 00:00:09,500\n左下角领券');
  });

  it('splits narration on punctuation and maxCharsPerLine without breaking decimals', () => {
    expect(defaultMaxCharsForAspectRatio('9:16')).toBe(12);
    expect(defaultMaxCharsForAspectRatio('3:4')).toBe(12);
    expect(defaultMaxCharsForAspectRatio('1:1')).toBe(16);
    expect(defaultMaxCharsForAspectRatio('16:9')).toBe(20);
    expect(defaultMaxCharsForAspectRatio('4:3')).toBe(20);

    expect(splitSubtitleLines('88.8元双人餐，现炒牛肉锅底太香了！点击左下角领券。', 12)).toEqual([
      '88.8元双人餐',
      '现炒牛肉锅底太香了',
      '点击左下角领券',
    ]);
    const wrapped = splitSubtitleLines('这是一段完全没有标点符号的超长商业口播文案测试内容', 12);
    expect(wrapped.length).toBeGreaterThanOrEqual(2);
    expect(wrapped.every((line) => Array.from(line).length <= 12)).toBe(true);
  });

  it('builds ASS subtitles with exact MarginV at 22%/35%/74% across 9:16 and 16:9 and 3 styles', () => {
    const segs = [{ durationSec: 6, text: '同城吃货先别划走，现切吊龙太香了！' }];
    const p916Classic = buildAssSubtitles(segs, '9:16', {
      enabled: true,
      positionPreset: 'BOTTOM_SAFE',
      marginBottomPct: 22,
      fontSize: 'MD',
      stylePreset: 'CLASSIC_OUTLINE',
    });
    expect(p916Classic).toContain('PlayResX: 1080');
    expect(p916Classic).toContain('PlayResY: 1920');
    expect(p916Classic).toContain('Style: Default,Noto Sans CJK SC,50,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,-1,0,0,0,100,100,0,0,1,4,1.5,2,65,65,422,1');
    expect(p916Classic).toContain('Dialogue: 0,0:00:00.00,');
    expect(p916Classic).toContain(',0:00:06.00,Default,,0,0,0,,现切吊龙太香了');

    const p916Gold = buildAssSubtitles(segs, '9:16', {
      enabled: true,
      positionPreset: 'LOWER_MID',
      marginBottomPct: 35,
      fontSize: 'LG',
      stylePreset: 'GOLD_HIGHLIGHT',
    });
    expect(p916Gold).toContain('Style: Default,Noto Sans CJK SC,60,&H0038D4FF,&H0038D4FF,&H00120B08,&H80000000,-1,0,0,0,100,100,0,0,1,4.5,2,2,65,65,672,1');

    const p916Pill = buildAssSubtitles(segs, '9:16', {
      enabled: true,
      positionPreset: 'TOP_SAFE',
      marginBottomPct: 74,
      fontSize: 'SM',
      stylePreset: 'DARK_PILL',
    });
    expect(p916Pill).toContain('Style: Default,Noto Sans CJK SC,39,&H00FFFFFF,&H00FFFFFF,&H700A0D14,&H700A0D14,-1,0,0,0,100,100,0,0,3,10,0,2,65,65,1421,1');

    const p169Low = buildAssSubtitles(segs, '16:9', {
      enabled: true, positionPreset: 'BOTTOM_SAFE', marginBottomPct: 22, fontSize: 'MD', stylePreset: 'CLASSIC_OUTLINE',
    });
    const p169Mid = buildAssSubtitles(segs, '16:9', {
      enabled: true, positionPreset: 'LOWER_MID', marginBottomPct: 35, fontSize: 'MD', stylePreset: 'CLASSIC_OUTLINE',
    });
    const p169Top = buildAssSubtitles(segs, '16:9', {
      enabled: true, positionPreset: 'TOP_SAFE', marginBottomPct: 74, fontSize: 'MD', stylePreset: 'CLASSIC_OUTLINE',
    });
    expect(p169Low).toContain('PlayResX: 1920\nPlayResY: 1080');
    expect(p169Low).toContain(',2,115,115,238,1');
    expect(p169Mid).toContain(',2,115,115,378,1');
    expect(p169Top).toContain(',2,115,115,799,1');

    const assArgs = buildPostProdArgs({
      inputVideoPath: '/tmp/work/concat.mp4',
      outputPath: '/tmp/work/final.mp4',
      aspectRatio: '9:16',
      totalDurationSec: 6,
      subtitlePath: '/tmp/work/subtitles.ass',
    });
    expect(assArgs[assArgs.indexOf('-filter_complex') + 1]).toContain("ass='/tmp/work/subtitles.ass'");
  });

  it('skips FFmpeg concatShots for SINGLE_CLIP and runs concatShots for MULTI_SEGMENT', async () => {
    const harness = createMemoryHarness();
    let concatCalls = 0;
    let coverCalls = 0;
    const capturedSubtitlePaths: Array<string | undefined> = [];
    const fakeFfmpeg: FfmpegExecutor = {
      async run() { return { args: [], stderr: '', durationMs: 1 }; },
      async concatShots(opts) {
        concatCalls += 1;
        await writeFile(opts.outputPath, Buffer.from('concat-mp4'));
        return { args: [], stderr: '', durationMs: 1 };
      },
      async postProduce(opts) {
        capturedSubtitlePaths.push(opts.subtitlePath);
        await writeFile(opts.outputPath, Buffer.from('post-mp4'));
        return { args: [], stderr: '', durationMs: 1 };
      },
      async extractCover(opts) {
        coverCalls += 1;
        await writeFile(opts.outputPath, Buffer.from('cover-webp'));
        return { args: [], stderr: '', durationMs: 1 };
      },
      async withTempWorkspace(_prefix, task) {
        const dir = await mkdtemp(join(tmpdir(), 'yusan-test-'));
        try {
          return await task(dir);
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      },
    };
    const fakePersister = {
      ...harness.mediaPersister,
      async downloadToFile(_url: string, targetPath: string) {
        await writeFile(targetPath, Buffer.from('clip-mp4'));
      },
    };
    const postProd = new FfmpegPostProdProcessor(fakeFfmpeg, fakePersister);
    await postProd.compose({
      userId: 'usr_demo',
      workflowId: 'wf_single',
      aspectRatio: '9:16',
      segments: [{ segmentIndex: 1, videoUrl: `${TEST_S3_ORIGIN}/s1.mp4`, durationSec: 8, subtitleText: '' }],
      enableSubtitle: false,
    });
    expect(concatCalls).toBe(0);
    expect(coverCalls).toBe(1);

    await postProd.compose({
      userId: 'usr_demo',
      workflowId: 'wf_multi',
      aspectRatio: '9:16',
      segments: [
        { segmentIndex: 1, videoUrl: `${TEST_S3_ORIGIN}/s1.mp4`, durationSec: 5, subtitleText: '第一段' },
        { segmentIndex: 2, videoUrl: `${TEST_S3_ORIGIN}/s2.mp4`, durationSec: 5, subtitleText: '第二段' },
      ],
      enableSubtitle: true,
    });
    expect(concatCalls).toBe(1);
    expect(coverCalls).toBe(2);
    expect(capturedSubtitlePaths[0]?.endsWith('subtitles.ass')).toBe(true);
  });
});
