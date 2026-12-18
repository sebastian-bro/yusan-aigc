// First 5 built-in spec-agnostic VideoTemplate seed definitions (restaurant & factory categories).
import type { TemplateCategory, VideoStructureMode } from '@yusan/shared';

export interface SeedTemplateDef {
  slug: string;
  name: string;
  category: TemplateCategory;
  tagline: string;
  coverTheme: string;
  styleGuideSummary: string;
  suggestedStructureMode: VideoStructureMode;
  videoCostCount: number;
  defaultBusinessNamePlaceholder: string;
  defaultProductPlaceholder: string;
  defaultHookPlaceholder: string;
  shortRule: string;
  fullSkillMd: string;
  sortOrder: number;
}

export const SEED_TEMPLATES_PRIMARY: readonly SeedTemplateDef[] = [
  {
    slug: 'short-drama-restaurant',
    name: '短剧反转 · 门店引流',
    category: 'RESTAURANT',
    tagline: '冲突反转开场抓停，招牌现炒热气暴击，自然引流同城团购到店',
    coverTheme: 'vermilion',
    styleGuideSummary: '冲突反转留人 + 沸腾招牌菜实拍 + 门店福利收口',
    suggestedStructureMode: 'SINGLE_CLIP',
    videoCostCount: 1,
    defaultBusinessNamePlaceholder: '例：老灶记忆重庆火锅',
    defaultProductPlaceholder: '例：手工炒制老牛油锅底、屠场鲜毛肚、现切吊龙',
    defaultHookPlaceholder: '例：点击左下角 9.9 元抢双人锅底券，到店报暗号送冰粉',
    shortRule: '开场制造认知反转，紧接实拍菜品沸腾高光与真材实料细节，结尾给出清晰同城团购指引。',
    fullSkillMd: '# 短剧反转·门店引流创作规范\n- 开篇直抛反转金句或反常识门店福利，迅速抓住同城食客注意力。\n- 画面重点呈现热气升腾的招牌主菜、现切食材与满座烟火氛围。\n- 结尾自然承接团购核销或到店暗号福利，避免生硬广告感。',
    sortOrder: 1,
  },
  {
    slug: 'smoky-food-real',
    name: '烟火气反差实拍',
    category: 'RESTAURANT',
    tagline: '拒绝棚拍塑料感，猛火炭烤滋啦冒油，手机纪实质感打动深夜吃货',
    coverTheme: 'amber',
    styleGuideSummary: '手机原相机纪实 + 炭火滋啦撒料 + 夜市烟火氛围',
    suggestedStructureMode: 'SINGLE_CLIP',
    videoCostCount: 1,
    defaultBusinessNamePlaceholder: '例：炭火江湖烧烤大排档',
    defaultProductPlaceholder: '例：现穿炭烤羊肉串、蒜蓉烤生蚝、铁板鱿鱼',
    defaultHookPlaceholder: '例：夜宵双人套餐 68 元起，营业到凌晨 3 点',
    shortRule: '坚持真实自然光线与手机原相机质感，放大炭火星光、滋啦冒油与手工撒料的烟火冲击力。',
    fullSkillMd: '# 烟火气反差实拍创作规范\n- 突出真实市井与后厨烟火气，自然光线和轻微手持质感优于过度精修。\n- 重点刻画炭火炙烤、滋滋冒油、撒料提香的食欲细节。\n- 结合夜市聚餐氛围给出实惠夜宵套餐或到店指引。',
    sortOrder: 2,
  },
  {
    slug: 'signature-dish-film',
    name: '招牌菜/新品大片',
    category: 'RESTAURANT',
    tagline: '美食广告级暖光浅景深，放大浇汁、拉丝与切面质感，一镜封神',
    coverTheme: 'vermilion',
    styleGuideSummary: '浅景深暖光电影感 + 浇汁爆浆慢镜 + 精致上桌呈现',
    suggestedStructureMode: 'SINGLE_CLIP',
    videoCostCount: 1,
    defaultBusinessNamePlaceholder: '例：云栖私房本帮菜',
    defaultProductPlaceholder: '例：黑松露脆皮乳鸽、蟹粉瀑布捞饭',
    defaultHookPlaceholder: '例：春季上新尝鲜价 7.9 折，点击预约留座',
    shortRule: '采用高级美食广告暖光布景与浅景深特写，突出浇汁、爆浆、拉丝等高光食欲瞬间。',
    fullSkillMd: '# 招牌菜/新品大片创作规范\n- 以浅景深暖光和柔和轮廓光烘托菜品色泽与立体层次。\n- 核心动作围绕浇汁、切开、夹起特写展开，放大材质与汁水诱惑。\n- 搭配雅致环境氛围与新品限时尝鲜权益完成品牌收口。',
    sortOrder: 3,
  },
  {
    slug: 'opening-promo-flash',
    name: '开业/团购快闪促单',
    category: 'RESTAURANT',
    tagline: '高能量快节奏吸睛，直给开业诚意福利，提升新店与节假日到店核销',
    coverTheme: 'amber',
    styleGuideSummary: '清晰开业价格亮点 + 高颜值招牌菜连击 + 限时囤券引导',
    suggestedStructureMode: 'SINGLE_CLIP',
    videoCostCount: 1,
    defaultBusinessNamePlaceholder: '例：喜乐茶咖旗舰店',
    defaultProductPlaceholder: '例：鲜果杨枝甘露、现烤厚蛋吐司',
    defaultHookPlaceholder: '例：开业前 3 天买一送一，1 元抢招牌饮品券',
    shortRule: '开场直接抛出劲爆开业福利与明快门头人气，快速展示招牌爆品卖相并强化限时紧迫感。',
    fullSkillMd: '# 开业/团购快闪促单创作规范\n- 画面明亮欢快、节奏紧凑，第一时间亮出门店开业人气与超值价格。\n- 聚焦高颜值热卖单品现做现出，强化物超所值的视觉说服力。\n- 清晰交代活动期限与左下角领券路径，促进即刻囤券。',
    sortOrder: 4,
  },
  {
    slug: 'factory-strength',
    name: '源头工厂实力背书',
    category: 'FACTORY',
    tagline: '现代化车间规模 + 现货大仓实拍 + 出厂直发价，强力建立信任',
    coverTheme: 'indigo',
    styleGuideSummary: '大厂产线体量实拍 + 现货仓储质检 + 出厂直供留资',
    suggestedStructureMode: 'SINGLE_CLIP',
    videoCostCount: 1,
    defaultBusinessNamePlaceholder: '例：宏达精密家居源头厂',
    defaultProductPlaceholder: '例：全实木岩板餐桌、加厚碳钢置物架',
    defaultHookPlaceholder: '例：没有中间商赚差价，评论区扣「报价」发厂价表',
    shortRule: '镜头干净硬朗有工业说服力，真实呈现厂区产线体量、现货仓储与质检出货，结尾直给源头询价口令。',
    fullSkillMd: '# 源头工厂实力背书创作规范\n- 工业摄影风格锐利通透，突出现代化自动化产线与整洁大型厂区规模。\n- 实拍海量现货仓库、逐件质检与打包发车细节，打消采购顾虑。\n- 诚恳直接说明源头出厂价优势，并引导评论区扣词领取报价或寄样。',
    sortOrder: 5,
  },
];
