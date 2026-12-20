// Unit tests for oral-edit schemas, preset prompts, dual VIDEO/ORAL_EDIT quota pools, and error messages.
import { describe, expect, it } from 'vitest';
import {
  AdminAdjustVideoQuotaInputSchema,
  AdminCreateUserInputSchema,
  CHANNEL_CAPABILITIES,
  CreateOralEditPresetInputSchema,
  DB_SCHEMA_VERSION,
  ERROR_MESSAGES_ZH,
  GenerateOralEditScriptInputSchema,
  ORAL_EDIT_STYLES,
  ORAL_LAYOUT_MODES,
  ORAL_OVERLAY_KINDS,
  ORAL_PRESET_CATEGORIES,
  ORAL_PROJECT_STATUSES,
  ORAL_SILENCE_MODES,
  OralEditProjectSchema,
  OralEditScriptSchema,
  QUOTA_KINDS,
  QuotaLedgerEntrySchema,
  ReanalyzeOralSilenceInputSchema,
  RenderOralEditInputSchema,
  UpdateOralEditPresetInputSchema,
  UpdateOralEditScriptInputSchema,
  UserProfileSchema,
  VideoQuotaSummarySchema,
} from '../src/index.js';

describe('oral-edit enums, DB_SCHEMA_VERSION=3, and dual quota pools', () => {
  it('exposes CODE_VIDEO capability, oral-edit enums, and actionable Chinese error copy', () => {
    expect(DB_SCHEMA_VERSION).toBe(3);
    expect(CHANNEL_CAPABILITIES).toContain('CODE_VIDEO');
    expect(QUOTA_KINDS).toEqual(['VIDEO', 'ORAL_EDIT']);
    expect(ORAL_EDIT_STYLES).toHaveLength(5);
    expect(ORAL_LAYOUT_MODES).toHaveLength(4);
    expect(ORAL_OVERLAY_KINDS).toHaveLength(6);
    expect(ORAL_SILENCE_MODES).toHaveLength(3);
    expect(ORAL_PRESET_CATEGORIES).toHaveLength(8);
    expect(ORAL_PROJECT_STATUSES).toHaveLength(7);

    expect(ERROR_MESSAGES_ZH.ORAL_QUOTA_INSUFFICIENT).toContain('口播剪辑');
    expect(ERROR_MESSAGES_ZH.ORAL_CHANNEL_REQUIRED).toContain('AI 剪辑/代码');
    expect(ERROR_MESSAGES_ZH.VIDEO_ANALYZE_FAILED).toContain('MP4');
  });

  it('supports independent VIDEO and ORAL_EDIT quota pools across user, summary, and ledger schemas', () => {
    const profile = UserProfileSchema.parse({
      id: 'u_1',
      username: 'creator01',
      displayName: '口播达人',
      role: 'USER',
      status: 'ACTIVE',
      videoQuotaRemaining: 20,
      videoQuotaFrozen: 0,
      videoQuotaUsed: 3,
      videoQuotaUnlimited: false,
      oralEditQuotaRemaining: 15,
      oralEditQuotaFrozen: 1,
      oralEditQuotaUsed: 4,
      oralEditQuotaUnlimited: false,
      maxConcurrency: 2,
      expiresAt: null,
      createdAt: '2026-12-20T00:00:00.000Z',
    });
    expect(profile.oralEditQuotaRemaining).toBe(15);

    const createdUser = AdminCreateUserInputSchema.parse({
      username: 'new_creator',
      password: 'Password123',
      displayName: '新创作者',
    });
    expect(createdUser.oralEditQuotaInitial).toBe(10);
    expect(createdUser.oralEditQuotaUnlimited).toBe(false);

    const adjustOral = AdminAdjustVideoQuotaInputSchema.parse({
      quotaKind: 'ORAL_EDIT',
      mode: 'ADD',
      amount: 30,
      reason: '补充口播剪辑次数',
    });
    expect(adjustOral.quotaKind).toBe('ORAL_EDIT');

    const summary = VideoQuotaSummarySchema.parse({
      remaining: 20,
      frozen: 0,
      used: 5,
      unlimited: false,
      oralEditRemaining: 12,
      oralEditFrozen: 0,
      oralEditUsed: 2,
      oralEditUnlimited: false,
      expiresAt: null,
    });
    expect(summary.oralEditRemaining).toBe(12);

    const ledger = QuotaLedgerEntrySchema.parse({
      id: 'ql_1',
      userId: 'u_1',
      quotaKind: 'ORAL_EDIT',
      workflowId: null,
      oralProjectId: 'op_1',
      action: 'RESERVE',
      deltaVideos: -1,
      balanceAfter: 11,
      reason: '口播剪辑预扣',
      createdAt: '2026-12-20T00:00:00.000Z',
    });
    expect(ledger.quotaKind).toBe('ORAL_EDIT');
    expect(ledger.oralProjectId).toBe('op_1');
  });
});

describe('oral-edit presets, overlay scripts, and project DTO contracts', () => {
  it('validates CreateOralEditPresetInputSchema, OralEditScriptSchema, and overlay time bounds', () => {
    const preset = CreateOralEditPresetInputSchema.parse({
      slug: 'tech-code-explainer',
      name: '科技代码架构讲解',
      category: 'TECH_CODE',
      tagline: '代码高亮 + 架构流程图同步演示',
      visualStyle: 'TECH_DARK',
      layoutMode: 'BOTTOM_CARD',
      systemPrompt: '你是专业的技术短视频视觉导演，请结合口播台词生成高亮代码块与流程图插卡 JSON。',
      costCount: 2,
    });
    expect(preset.costCount).toBe(2);
    expect(preset.defaultCutSilence).toBe(true);
    expect(UpdateOralEditPresetInputSchema.parse({ costCount: 0 }).costCount).toBe(0);
    expect(
      CreateOralEditPresetInputSchema.safeParse({
        ...preset,
        slug: 'INVALID SLUG',
      }).success,
    ).toBe(false);

    const script = OralEditScriptSchema.parse({
      summaryTitle: '30 秒讲透 SQLite WAL 并发机制',
      styleTheme: 'TECH_DARK',
      overlays: [
        {
          id: 'ov_1',
          startSec: 1.5,
          endSec: 6.0,
          kind: 'CODE_BLOCK',
          placement: 'BOTTOM_CARD',
          title: '开启 WAL 并发模式',
          language: 'sql',
          codeLines: ['PRAGMA journal_mode = WAL;', 'PRAGMA busy_timeout = 5000;'],
          highlightLines: [1],
        },
        {
          id: 'ov_2',
          startSec: 7.0,
          endSec: 12.5,
          kind: 'FLOW_DIAGRAM',
          placement: 'RIGHT_PANEL',
          title: '读写分离链路',
          nodes: [{ label: '写入请求', sub: 'FIFO 串行锁' }, { label: 'WAL 日志' }],
        },
      ],
      subtitles: [{ startSec: 0, endSec: 5.5, text: '开启 WAL 后读写不再互相阻塞' }],
    });
    expect(script.overlays).toHaveLength(2);
    expect(
      OralEditScriptSchema.safeParse({
        summaryTitle: '非法时间',
        overlays: [
          { id: 'bad', startSec: 5, endSec: 5, kind: 'METRIC_CARD', title: '指标' },
        ],
      }).success,
    ).toBe(false);

    const project = OralEditProjectSchema.parse({
      id: 'op_1',
      userId: 'u_1',
      presetId: 'preset_1',
      sourceAssetId: 'a_vid_1',
      sourceVideoUrl: '/api/v1/media/files/users/u_1/assets/talk.mp4',
      title: 'SQLite 实战口播',
      status: 'SCRIPT_READY',
      progress: 40,
      sourceDurationSec: 32.5,
      trimmedDurationSec: 26.2,
      width: 1080,
      height: 1920,
      aspectRatio: '9:16',
      cutSilence: true,
      silenceAggressiveness: 'BALANCED',
      keepSegments: [{ startSec: 0, endSec: 26.2, durationSec: 26.2 }],
      silenceRemovedSec: 6.3,
      silenceCount: 4,
      keyframeUrls: ['/api/v1/media/files/users/u_1/assets/kf1.jpg'],
      transcriptText: '今天讲透 SQLite WAL 模式。',
      transcriptSegments: [{ startSec: 0, endSec: 4, text: '今天讲透 SQLite WAL 模式。' }],
      visualStyle: 'TECH_DARK',
      layoutMode: 'BOTTOM_CARD',
      enableSubtitle: true,
      subtitleConfig: null,
      customNote: null,
      editScript: script,
      finalVideoUrl: null,
      coverUrl: null,
      costCount: 2,
      refundedCount: 0,
      errorCode: null,
      errorMsg: null,
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    });
    expect(project.status).toBe('SCRIPT_READY');
    expect(ReanalyzeOralSilenceInputSchema.parse({}).silenceAggressiveness).toBe('BALANCED');
    expect(GenerateOralEditScriptInputSchema.parse({ presetId: 'preset_1' }).presetId).toBe('preset_1');
    expect(UpdateOralEditScriptInputSchema.parse({ editScript: script }).editScript.overlays).toHaveLength(2);
    expect(RenderOralEditInputSchema.parse({ idempotencyKey: 'idem_oral_001' }).idempotencyKey).toBe('idem_oral_001');
  });
});
