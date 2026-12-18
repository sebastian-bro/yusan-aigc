// Spec-agnostic fallback 10 built-in viral style templates used while /api/v1/catalog/menus loads.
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
    id,
    slug,
    name,
    category,
    tagline,
    coverTheme,
    styleGuideSummary,
    suggestedStructureMode,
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
  makeTemplate('tpl-1', 'short-drama-restaurant', '短剧反转 · 餐厅引流', 'RESTAURANT', '冲突反转拉停滑屏，自然带出招牌热菜与福利', '反转悬念留人 + 热锅特写放大食欲 + 门店福利收口', 'vermilion', 'SINGLE_CLIP', '老灶火锅·春熙路店', '手切鲜毛肚、现炒牛油锅底', '左下角 9.9 元限时团购', 1),
  makeTemplate('tpl-2', 'smoky-food-real', '烟火气实拍 · 现炒出锅', 'RESTAURANT', '强热气、强声效、强食欲，还原手机近景实拍', '猛火爆炒锅气 + 食材油润近景 + 真实堂食氛围', 'amber', 'SINGLE_CLIP', '阿强炭火烧烤', '现穿羊肉串、秘制麻辣小龙虾', '到店打卡送冰镇酸梅汤', 2),
  makeTemplate('tpl-3', 'signature-dish-film', '招牌菜大片 · 质感精拍', 'RESTAURANT', '微距光影慢动，放大高级食材与手作仪式感', '侧逆光浇汁微距 + 食材肌理特写 + 精致格调收尾', 'vermilion', 'SINGLE_CLIP', '云上私房菜', '黑松露鲍鱼捞饭、现炖花胶鸡', '双人臻享套餐直降 120', 3),
  makeTemplate('tpl-4', 'opening-promo-flash', '开业大促 · 福利快闪', 'RESTAURANT', '紧凑卡点节奏，突出新店排队人气与开业折扣', '新店门头人气 + 招牌菜连切 + 限时福利醒目呈现', 'amber', 'MULTI_SEGMENT', '鲜牛记潮汕牛肉', '吊龙伴、手打牛肉丸', '开业三天全场 6.8 折', 4),
  makeTemplate('tpl-5', 'factory-strength', '源头工厂 · 实力直供', 'FACTORY', '现代化车间与现货大仓实景，建立源头采购信任', '产线规模巡检 + 精密质检特写 + 现货直发背书', 'indigo', 'SINGLE_CLIP', '宏达精密五金厂', '304不锈钢定制件、日产5万件', '评论区扣1领出厂报价表', 5),
  makeTemplate('tpl-6', 'factory-craft-compare', '工艺对比 · 拆解测评', 'FACTORY', '真假材质实测对比，用肉眼差异打消采购疑虑', '避坑痛点切入 + 结构拆解实测 + 源头寄样引导', 'indigo', 'MULTI_SEGMENT', '鑫源家居源头厂', '全实木框架、高回弹海绵', '私信发款式免费寄样', 6),
  makeTemplate('tpl-7', 'boss-ip-talk', '老板人设 IP · 真诚口播', 'PERSONAL_IP', '老板亲自出镜分享创业干货，打造同城熟人感', '真诚金句破冰 + 真实门店日常 + 评论互动邀约', 'emerald', 'SINGLE_CLIP', '陈姐鲜花烘焙坊', '当日现烤动物奶油蛋糕', '关注进粉丝群领新品试吃', 7),
  makeTemplate('tpl-8', 'local-store-seeding', '同城探店 · 沉浸种草', 'LOCAL_STORE', '第一视角推门体验，覆盖美业、健身、亲子与洗护门店', '进店沉浸环境 + 核心服务细节 + 新客体验卡引导', 'emerald', 'SINGLE_CLIP', '悦己轻奢皮肤管理', '深层补水焕肤、无隐形消费', '同城新客 39.9 体验卡', 8),
  makeTemplate('tpl-9', 'ecommerce-product-hook', '电商带货 · 痛点种草', 'ECOMMERCE', '击中日常使用痛点，实测演示前后变化直接促单', '痛点场景切入 + 上手实测高光 + 利益点促单收口', 'vermilion', 'SINGLE_CLIP', '极简生活好物馆', '无线便携榨汁杯、30秒鲜榨', '点击小黄车限时拍一发二', 9),
  makeTemplate('tpl-10', 'free-creation', '自由创作 · 自定义风格', 'FREE_CREATE', '不限行业题材，自由写文案并让 AI 润色出片', '完全遵从你的文案与画面想法，自动优化光影运镜', 'indigo', 'SINGLE_CLIP', '我的品牌 / 账号', '核心创意主题或画面主体', '关注点赞收藏不迷路', 10),
];
