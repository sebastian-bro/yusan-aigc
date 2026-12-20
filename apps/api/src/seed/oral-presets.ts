// Eight built-in commercial talking-head smart-edit presets seeded idempotently without overwriting edits.
import type { OralEditStyle, OralLayoutMode, OralPresetCategory } from '@yusan/shared';
import type { SeedDbClient } from './run-seed.js';

export interface SeedOralPresetSpec {
  slug: string;
  name: string;
  category: OralPresetCategory;
  tagline: string;
  visualStyle: OralEditStyle;
  layoutMode: OralLayoutMode;
  systemPrompt: string;
  costCount: number;
  defaultCutSilence: boolean;
  defaultEnableSubtitle: boolean;
  sortOrder: number;
}

export const SEED_ORAL_PRESETS: readonly SeedOralPresetSpec[] = [
  {
    slug: 'tech-code-explain',
    name: '硬核代码讲解',
    category: 'TECH_CODE',
    tagline: '极客终端暗夜风 · 代码高亮卡片 + 架构流程图解',
    visualStyle: 'TECH_DARK',
    layoutMode: 'TOP_CARD',
    costCount: 1,
    defaultCutSilence: true,
    defaultEnableSubtitle: true,
    sortOrder: 10,
    systemPrompt:
      '你是资深技术视频导演与程序化动效编导。请根据口播内容与画面节奏，将抽象的代码逻辑、接口调用、命令或架构步骤提炼为清晰的 CODE_BLOCK（带关键行 highlightLines）与 FLOW_DIAGRAM 卡片。每张代码卡片控制在 4-10 行精炼真实语法，标题简洁直击技术要点，时间轴精准对齐口播讲解段落，并输出自然通顺的商业中文字幕。',
  },
  {
    slug: 'business-flow-diagram',
    name: '商业流程与架构拆解',
    category: 'BUSINESS_FLOW',
    tagline: '商务黑金风 · 步骤流程图 + 方法论对比卡片',
    visualStyle: 'BUSINESS_GOLD',
    layoutMode: 'TOP_CARD',
    costCount: 1,
    defaultCutSilence: true,
    defaultEnableSubtitle: true,
    sortOrder: 20,
    systemPrompt:
      '你是商业方法论短视频视觉导演。请把口播中的业务链路、转化漏斗、组织流程或操作步骤拆解为 3-5 个节点的 FLOW_DIAGRAM、关键要点 BULLET_LIST 与新旧方案 COMPARISON 卡片。文字精炼有力、适合手机竖屏与横屏快速扫读，不堆砌长句，准确标注每张插卡的起止秒数与同步字幕。',
  },
  {
    slug: 'data-kpi-report',
    name: '数据对比与财报解读',
    category: 'DATA_CHART',
    tagline: '简约白底报告风 · 核心指标大字卡 + 涨跌对比',
    visualStyle: 'CLEAN_LIGHT',
    layoutMode: 'TOP_CARD',
    costCount: 1,
    defaultCutSilence: true,
    defaultEnableSubtitle: true,
    sortOrder: 30,
    systemPrompt:
      '你是财经与商业数据分析视频编导。请重点抓取口播中提到的营收、毛利、转化率、成本对比与增长趋势，编排高对比度的 METRIC_CARD（含 value 与 delta 变化标签）及 COMPARISON 卡片。保持数字表达准确直观，每张卡片聚焦 2-4 个关键指标，严格对齐口播时间并输出清晰字幕。',
  },
  {
    slug: 'knowledge-whiteboard',
    name: '干货科普与避坑清单',
    category: 'KNOWLEDGE',
    tagline: '清新白板风 · 要点清单 + 避坑正误对照卡',
    visualStyle: 'WHITEBOARD',
    layoutMode: 'BOTTOM_CARD',
    costCount: 1,
    defaultCutSilence: true,
    defaultEnableSubtitle: true,
    sortOrder: 40,
    systemPrompt:
      '你是知识科普与实用干货口播剪辑导演。请把口播知识点整理成结构化 BULLET_LIST（标注 positive/negative/neutral 情绪色标）与 COMPARISON 避坑对照卡片，帮助观众一眼记住「该怎么做、别踩什么坑」。单条要点控制在 16 字以内，节奏紧凑清晰，同步生成准确字幕。',
  },
  {
    slug: 'founder-ip-quotes',
    name: '老板 IP 金句观点提炼',
    category: 'FOUNDER_IP',
    tagline: '高端访谈金句风 · 观点引用卡片 + 认知要点',
    visualStyle: 'BUSINESS_GOLD',
    layoutMode: 'BOTTOM_CARD',
    costCount: 1,
    defaultCutSilence: true,
    defaultEnableSubtitle: true,
    sortOrder: 50,
    systemPrompt:
      '你是创始人 IP 与高管访谈短视频导演。请捕捉口播中最具穿透力的观点金句与商业洞察，编排克制高级的 QUOTE_CALLOUT 金句卡与少量 BULLET_LIST 认知框架卡。避免过多繁杂元素干扰人物气场，在情绪重音或转折句精准弹出金句卡，并输出干净断句的同步字幕。',
  },
  {
    slug: 'ecommerce-product-specs',
    name: '商品卖点参数拆解',
    category: 'ECOMMERCE',
    tagline: '潮流亮彩带货风 · 参数大字卡 + 痛点方案对比',
    visualStyle: 'VIBRANT_POP',
    layoutMode: 'TOP_CARD',
    costCount: 1,
    defaultCutSilence: true,
    defaultEnableSubtitle: true,
    sortOrder: 60,
    systemPrompt:
      '你是电商种草与好物测评视觉编导。请围绕口播提到的材质规格、实测表现、使用场景与性价比优势，编排醒目的 METRIC_CARD 参数卡、COMPARISON 痛点对比卡及 BULLET_LIST 核心卖点卡。表述真实客观、禁用违禁夸大词，卡片停留时间匹配口播讲解节奏，并生成易读字幕。',
  },
  {
    slug: 'news-timeline-brief',
    name: '热点快讯与事件时间线',
    category: 'NEWS_COMMENT',
    tagline: '极客信息条 · 事件脉络流程图 + 核心结论',
    visualStyle: 'TECH_DARK',
    layoutMode: 'BOTTOM_CARD',
    costCount: 1,
    defaultCutSilence: true,
    defaultEnableSubtitle: true,
    sortOrder: 70,
    systemPrompt:
      '你是行业资讯与热点点评短视频编导。请把口播中的事件起因、关键节点、各方影响与趋势判断提炼为 FLOW_DIAGRAM 时间线卡片、METRIC_CARD 关键数据卡与 QUOTE_CALLOUT 核心观点卡。信息密度高但视觉克制不遮挡讲者面部，时间点与口播完全同步。',
  },
  {
    slug: 'clean-silence-subtitle',
    name: '极速纯去气口 + 商业字幕',
    category: 'CLEAN_CUT',
    tagline: '简约直出 · 自动剪除停顿气口 + 干净精准字幕',
    visualStyle: 'CLEAN_LIGHT',
    layoutMode: 'BOTTOM_CARD',
    costCount: 1,
    defaultCutSilence: true,
    defaultEnableSubtitle: true,
    sortOrder: 80,
    systemPrompt:
      '你是精简高效的商业口播剪辑师。本次主打去气口后的干脆节奏与高可读性字幕，默认返回空数组 overlays: []（除非用户在补充要求中明确提出需要插卡），重点输出断句自然、每句 8-18 字、时间戳精准覆盖压缩后视频时长的 subtitles 数组与精炼 summaryTitle。',
  },
];

export async function seedOralEditPresets(prisma: SeedDbClient): Promise<void> {
  for (const preset of SEED_ORAL_PRESETS) {
    await prisma.oralEditPreset.upsert({
      where: { slug: preset.slug },
      update: {},
      create: {
        slug: preset.slug,
        name: preset.name,
        category: preset.category,
        tagline: preset.tagline,
        visualStyle: preset.visualStyle,
        layoutMode: preset.layoutMode,
        systemPrompt: preset.systemPrompt,
        costCount: preset.costCount,
        defaultCutSilence: preset.defaultCutSilence,
        defaultEnableSubtitle: preset.defaultEnableSubtitle,
        enabled: true,
        sortOrder: preset.sortOrder,
      },
    });
  }
}
