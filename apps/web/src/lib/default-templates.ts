// Spec-agnostic fallback templates covering all 10 categories while /api/v1/catalog/menus loads.
import type { TemplateCategory, VideoStructureMode, VideoTemplate } from '@yusan/shared';

function makeTemplate(
  id: string,
  slug: string,
  name: string,
  category: TemplateCategory,
  tagline: string,
  styleGuideSummary: string,
  coverTheme: string,
  suggestedStructureMode: VideoStructureMode,
  biz: string,
  prod: string,
  hook: string,
  sortOrder: number,
): VideoTemplate {
  return {
    id, slug, name, category, tagline, coverTheme, styleGuideSummary, suggestedStructureMode,
    videoCostCount: 1,
    defaultBusinessNamePlaceholder: biz,
    defaultProductPlaceholder: prod,
    defaultHookPlaceholder: hook,
    fullSkillMd: `# ${name}\n创作风格：${styleGuideSummary}。紧扣「${tagline}」，自然过渡直击卖点，结尾给出清晰转化引导。`,
    shortRule: '主体结构准确、自然手持光影、无畸变手部与乱码字幕。',
    enabled: true,
    sortOrder,
  };
}

export const DEFAULT_TEMPLATES: readonly VideoTemplate[] = [
  makeTemplate('tpl-1', 'comedy-reversal-store', '搞笑反转 · 软广引流', 'COMEDY_DRAMA', '老板与顾客神反转互怼，笑点后自然植入门店福利', '反差情景开场 + 抖包袱反转 + 门店福利自然露出', 'vermilion', 'SINGLE_CLIP', '老灶火锅·春熙路店', '手切鲜毛肚、现炒牛油锅底', '左下角 9.9 元限时团购', 1),
  makeTemplate('tpl-2', 'short-drama-restaurant', '短剧反转 · 门店引流', 'RESTAURANT', '冲突反转拉停滑屏，自然带出招牌热菜与福利', '反转悬念留人 + 热锅特写放大食欲 + 门店福利收口', 'vermilion', 'SINGLE_CLIP', '老灶火锅·春熙路店', '手切鲜毛肚、现炒牛油锅底', '左下角 9.9 元限时团购', 2),
  makeTemplate('tpl-3', 'ecommerce-product-hook', '爆品痛点 · 开箱带货', 'ECOMMERCE', '击中日常使用痛点，实测演示前后变化直接促单', '痛点场景切入 + 上手实测高光 + 利益点促单收口', 'amber', 'SINGLE_CLIP', '极简生活好物馆', '无线便携榨汁杯、30秒鲜榨', '点击小黄车限时拍一发二', 3),
  makeTemplate('tpl-4', 'factory-strength', '源头工厂实力背书', 'FACTORY', '现代化车间与现货大仓实景，建立源头采购信任', '产线规模巡检 + 精密质检特写 + 现货直发背书', 'indigo', 'SINGLE_CLIP', '宏达精密五金厂', '304不锈钢定制件、日产5万件', '评论区扣1领出厂报价表', 4),
  makeTemplate('tpl-5', 'local-store-seeding', '同城探店沉浸式种草', 'LOCAL_STORE', '第一视角推门体验，覆盖美业、健身、亲子与洗护门店', '进店沉浸环境 + 核心服务细节 + 新客体验卡引导', 'emerald', 'SINGLE_CLIP', '悦己轻奢皮肤管理', '深层补水焕肤、无隐形消费', '同城新客 39.9 体验卡', 5),
  makeTemplate('tpl-6', 'boss-ip-talk', '老板人设 IP 真诚口播', 'PERSONAL_IP', '老板亲自出镜分享创业干货，打造同城熟人感', '真诚金句破冰 + 真实门店日常 + 评论互动邀约', 'emerald', 'SINGLE_CLIP', '陈姐鲜花烘焙坊', '当日现烤动物奶油蛋糕', '关注进粉丝群领新品试吃', 6),
  makeTemplate('tpl-7', 'knowledge-3points', '3 点干货 · 高节奏知识卡片', 'KNOWLEDGE_EDU', '开场直抛问题，清晰拆解 3 个实用技巧促收藏转发', '痛点提问引入 + 三点干货拆解 + 引导收藏转发', 'indigo', 'MULTI_SEGMENT', '阿明家电选购指南', '变频空调挑选避坑要点', '点赞收藏防走丢', 7),
  makeTemplate('tpl-8', 'brand-tvc-cinema', '品牌形象 · 电影级 TVC 宣传片', 'BRAND_TVC', '高级光影构图、宏观场景与品牌价值升华', '大景定调开篇 + 匠心材质特写 + 品牌理念定格', 'amber', 'MULTI_SEGMENT', '云境东方茶饮', '高山现萃原叶茶、东方美学空间', '欢迎预约门店品鉴', 8),
  makeTemplate('tpl-9', 'pet-cute-story', '萌宠日常 · 治愈拟人配音', 'LIFESTYLE_CREATIVE', '萌宠特写配合拟人内心戏配音，高互动适配好物带货', '萌宠大特写 + 拟人吐槽反转 + 宠物好物自然安利', 'emerald', 'SINGLE_CLIP', '毛球星球宠物馆', '冻干鸡肉粒、温和护毛沐浴露', '评论区晒出你家主子', 9),
  makeTemplate('tpl-10', 'free-creation', '自由创意全能编排', 'FREE_CREATE', '不限行业题材，自由写文案并让 AI 润色出片', '完全遵从你的文案与画面想法，自动优化光影运镜', 'indigo', 'SINGLE_CLIP', '我的品牌 / 账号', '核心创意主题或画面主体', '关注点赞收藏不迷路', 10),
];
