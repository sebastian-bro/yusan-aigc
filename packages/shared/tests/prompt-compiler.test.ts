// Unit tests for Copy-First drafting, SINGLE_CLIP vs MULTI_SEGMENT planning, and multi-box refine.
import { describe, expect, it } from 'vitest';
import {
  compileAnnotationRefinePrompt,
  compileCopyDraft,
  compileVisualPlanFromCopy,
  type CompilableTemplate,
  type MenuItem,
  type VlmImageTags,
} from '../src/index.js';

const SAMPLE_MENU_ITEMS: MenuItem[] = [
  {
    id: 'm_story_1', groupId: 'g_story', dimension: 'STORY_HOOK', code: 'drama_twist',
    label: '反转剧情', subtitle: '', icon: '', badge: null,
    promptFragment: '前3秒强反差短剧反转引入门店美食场景', negativeFragment: 'boring static intro',
    applicableTemplateSlugs: [], recommendedParams: {}, sortOrder: 1, enabled: true,
  },
  {
    id: 'm_factory_leak', groupId: 'g_story', dimension: 'STORY_HOOK', code: 'factory_line',
    label: '源头工厂车间', subtitle: '', icon: '', badge: null,
    promptFragment: '自动化工厂流水线实拍', negativeFragment: '',
    applicableTemplateSlugs: ['factory-strength'], recommendedParams: {}, sortOrder: 2, enabled: true,
  },
  {
    id: 'm_style_1', groupId: 'g_style', dimension: 'VISUAL_STYLE', code: 'warm_cinema',
    label: '暖调电影感', subtitle: '', icon: '', badge: null,
    promptFragment: '电影级暖色调高光打光，焦外柔和虚化', negativeFragment: 'washed out gray tone',
    applicableTemplateSlugs: ['short-drama-restaurant'], recommendedParams: {}, sortOrder: 1, enabled: true,
  },
  {
    id: 'm_cam_1', groupId: 'g_cam', dimension: 'CAMERA_ACTION', code: 'push_in',
    label: '缓慢推进', subtitle: '', icon: '', badge: null,
    promptFragment: '镜头平滑缓慢推进至锅底特写', negativeFragment: '',
    applicableTemplateSlugs: [], recommendedParams: {}, sortOrder: 1, enabled: true,
  },
  {
    id: 'm_cam_2', groupId: 'g_cam', dimension: 'CAMERA_ACTION', code: 'orbit_low',
    label: '低角环绕', subtitle: '', icon: '', badge: null,
    promptFragment: '低机位45度环绕拍摄菜品全貌', negativeFragment: '',
    applicableTemplateSlugs: [], recommendedParams: {}, sortOrder: 2, enabled: true,
  },
  {
    id: 'm_fix_chip', groupId: 'g_fix', dimension: 'ANNOTATION_FIX', code: 'boost_steam',
    label: '加强热气沸腾', subtitle: '', icon: '', badge: null,
    promptFragment: '增强升腾热气与油花沸腾细节', negativeFragment: 'cold food',
    applicableTemplateSlugs: [], recommendedParams: {}, sortOrder: 1, enabled: true,
  },
];

const SAMPLE_TEMPLATE: CompilableTemplate = {
  id: 'tpl_1',
  slug: 'short-drama-restaurant',
  name: '短剧反转餐厅引流',
  category: 'RESTAURANT',
  tagline: '前3秒反差吸引同城吃货',
  styleGuideSummary: '反转留人 + 招牌菜特写与团购收口',
  suggestedStructureMode: 'SINGLE_CLIP',
  shortRule: '前3秒强食欲特写抓停留，自然实拍收口',
  fullSkillMd: '# 餐饮引流创意规范\n保持热气动态与红油反光真实自然。',
};

const SAMPLE_VLM: VlmImageTags = {
  subject: '九宫格红油牛油火锅与鲜切牛肉拼盘',
  category: '餐饮美食',
  colors: ['深红', '金黄'],
  lighting: '暖色吊灯侧逆光',
  composition: '中心俯拍饱满构图',
  textures: ['沸腾油花', '大理石肉纹'],
  mood: '热辣诱人',
  suggestedSellingPoints: ['现炒红油香气扑鼻'],
  qualityScore: 92,
  rawSummary: '色泽鲜亮、蒸汽感强烈的川味火锅实拍图',
};

describe('compileCopyDraft', () => {
  it('generates, polishes, and rewrites Chinese copy and trafficPack deterministically', () => {
    const generated = compileCopyDraft({
      template: SAMPLE_TEMPLATE,
      menuItems: SAMPLE_MENU_ITEMS,
      businessName: '渝香老火锅',
      productHighlights: '现切吊龙、手炒牛油锅底',
      promoHook: '9.9元双人体验锅底限时抢',
      vlmTags: SAMPLE_VLM,
      mode: 'GENERATE',
    });
    expect(generated.copyText).toContain('渝香老火锅');
    expect(generated.copyText).toContain('现切吊龙');
    expect(generated.trafficPack.viralTitles).toHaveLength(3);
    expect(generated.appliedDimensions.STORY_HOOK).toEqual(['反转剧情']);

    const polished = compileCopyDraft({
      template: SAMPLE_TEMPLATE,
      menuItems: SAMPLE_MENU_ITEMS,
      userIdea: '朋友说这顿火锅太贵，结果涮了一口吊龙直接真香',
      promoHook: '左下角9.9抢锅底',
      mode: 'POLISH',
    });
    expect(polished.copyText).toContain('朋友说这顿火锅太贵');
    expect(polished.copyText).toContain('左下角9.9抢锅底');
  });
});

describe('compileVisualPlanFromCopy', () => {
  it('compiles SINGLE_CLIP as exactly 1 unified clip matching model duration without forced splitting', () => {
    const bundle = compileVisualPlanFromCopy({
      copyText: '谁说市中心没有平价鲜切牛肉？今天实拍渝香老火锅，现切吊龙八秒锁鲜，点击左下角9.9元直接安排！',
      structureMode: 'SINGLE_CLIP',
      aspectRatio: '9:16',
      clipDurationSec: 10,
      template: SAMPLE_TEMPLATE,
      menuItems: SAMPLE_MENU_ITEMS,
      businessName: '渝香老火锅',
      vlmTags: SAMPLE_VLM,
      sourceAssetIds: ['asset_1', 'asset_2'],
    });

    expect(bundle.visualPlan.structureMode).toBe('SINGLE_CLIP');
    expect(bundle.visualPlan.segments).toHaveLength(1);
    expect(bundle.visualPlan.segments[0]?.durationSec).toBe(10);
    expect(bundle.visualPlan.totalDurationSec).toBe(10);
    expect(bundle.directorPrompt).not.toContain('自动化工厂流水线');
    expect(bundle.directorPrompt).not.toContain('增强升腾热气');
  });

  it('splits MULTI_SEGMENT dynamically matching active model clipDurationSec and optional segmentCount', () => {
    const copy = '开场先看沸腾红油锅底！接着现切吊龙下锅八秒变色。最后满桌热气举杯欢聚，左下角9.9元限时抢！';
    const bundle = compileVisualPlanFromCopy({
      copyText: copy,
      structureMode: 'MULTI_SEGMENT',
      aspectRatio: '16:9',
      clipDurationSec: 5,
      segmentCount: 3,
      template: SAMPLE_TEMPLATE,
      menuItems: SAMPLE_MENU_ITEMS,
      sourceAssetIds: ['a1', 'a2'],
      variationSeed: 1,
    });

    expect(bundle.visualPlan.structureMode).toBe('MULTI_SEGMENT');
    expect(bundle.visualPlan.segments).toHaveLength(3);
    expect(bundle.visualPlan.totalDurationSec).toBe(15);
    for (const seg of bundle.visualPlan.segments) {
      expect(seg.durationSec).toBe(5);
      expect(seg.imagePrompt).toContain('16:9');
      expect(seg.narration.length).toBeGreaterThan(2);
    }
    expect(bundle.visualPlan.segments[0]?.cameraHint).toBe('低机位45度环绕拍摄菜品全貌');
  });
});

describe('compileAnnotationRefinePrompt', () => {
  it('supports multiple boxes for both IMAGE and VIDEO localized refinement', () => {
    const fixChip = SAMPLE_MENU_ITEMS.find((item) => item.dimension === 'ANNOTATION_FIX');
    const boxes = [
      { x: 0.65, y: 0.08, width: 0.25, height: 0.2, label: '右上角杂物' },
      { x: 0.2, y: 0.45, width: 0.3, height: 0.3, label: '锅底热气' },
    ];
    const originalSegment = {
      segmentIndex: 1,
      title: '完整一镜成片',
      visualPrompt: '特写滚烫红油锅底与升腾蒸汽',
      cameraHint: '镜头平滑缓慢推进',
      imagePrompt: '9:16 高清首帧特写滚烫红油锅底',
    };

    const img = compileAnnotationRefinePrompt({
      boxes,
      targetKind: 'IMAGE',
      actionPreset: 'BOOST_STEAM',
      fixMenuItems: fixChip ? [fixChip] : [],
      originalSegment,
      vlmTags: SAMPLE_VLM,
    });
    expect(img.targetKind).toBe('IMAGE');
    expect(img.regionDescriptions).toHaveLength(2);
    expect(img.refinedVisualPrompt).toContain('首帧定妆图局部精修');
    expect(img.negativePrompt).toContain('cold food');

    const vid = compileAnnotationRefinePrompt({
      boxes,
      targetKind: 'VIDEO',
      actionPreset: 'REMOVE_EXTRA_HAND',
      originalSegment,
    });
    expect(vid.targetKind).toBe('VIDEO');
    expect(vid.refinedVisualPrompt).toContain('时间连贯性');
  });
});
