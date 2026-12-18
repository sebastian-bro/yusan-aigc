// Template-aware sample demo asset metadata and valid PNG/SVG builders for one-click experience mode.
import type { VlmImageTags } from '@yusan/shared';

export interface DemoPackItemSpec {
  key: string;
  fileName: string;
  title: string;
  subtitle: string;
  roleTag: string;
  accentFrom: string;
  accentTo: string;
  vlmTags: VlmImageTags;
}

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export function createMinimalValidPngBuffer(): Buffer {
  return Buffer.from(VALID_PNG_BASE64, 'base64');
}

const PACKS_BY_SLUG: Record<string, DemoPackItemSpec[]> = {
  'factory-strength': [
    {
      key: 'factory-gate',
      fileName: 'demo-factory-gate.png',
      title: '源头工厂厂区门头',
      subtitle: '12000㎡自有生产基地实拍',
      roleTag: '工厂实景',
      accentFrom: '#1E3A8A',
      accentTo: '#0F172A',
      vlmTags: {
        subject: '现代化工业厂区与自动化产线门头',
        category: '源头工厂',
        colors: ['工业蓝', '金属银', '暖白光'],
        lighting: '明亮自然日光',
        composition: '广角仰拍展现规模',
        textures: ['金属拉丝', '洁净地坪'],
        mood: '专业可靠有实力',
        suggestedSellingPoints: ['源头直发无中间商', '现货当天发出'],
        qualityScore: 92,
        rawSummary: '源头工厂门头与大型仓储实景，具备强信任背书。',
      },
    },
    {
      key: 'factory-line',
      fileName: 'demo-factory-line.png',
      title: '全自动质检流水线',
      subtitle: '全流程品控抽检镜头',
      roleTag: '产线细节',
      accentFrom: '#0F766E',
      accentTo: '#1E293B',
      vlmTags: {
        subject: '高速运转的智能装配与质检流水线',
        category: '源头工厂',
        colors: ['青蓝', '冷白', '不锈钢灰'],
        lighting: '车间高显色顶光',
        composition: '斜角纵深构图',
        textures: ['精密金属', '工装织物'],
        mood: '高效严谨专业',
        suggestedSellingPoints: ['每件扫码质检', '支持一件代发与定制'],
        qualityScore: 90,
        rawSummary: '自动化车间流水线作业实拍，强化品质感。',
      },
    },
    {
      key: 'factory-product',
      fileName: 'demo-factory-product.png',
      title: '爆款成品细节特写',
      subtitle: '耐摔耐测源头直供',
      roleTag: '产品特写',
      accentFrom: '#B45309',
      accentTo: '#1C1917',
      vlmTags: {
        subject: '高精度旗舰成品细节微距特写',
        category: '源头工厂',
        colors: ['曜石黑', '琥珀金'],
        lighting: '棚拍轮廓光',
        composition: '中心微距特写',
        textures: ['磨砂质感', '精工倒角'],
        mood: '高端耐用超值',
        suggestedSellingPoints: ['出厂价直供', '破损包赔'],
        qualityScore: 94,
        rawSummary: '核心产品材质与工艺细节特写，突出性价比。',
      },
    },
  ],
};

const DEFAULT_FOOD_PACK: DemoPackItemSpec[] = [
  {
    key: 'food-hero',
    fileName: 'demo-hotpot-hero.png',
    title: '九宫格老灶红油锅底',
    subtitle: '牛油沸腾红亮特写',
    roleTag: '主菜特写',
    accentFrom: '#DC2626',
    accentTo: '#450A0A',
    vlmTags: {
      subject: '热气腾腾的九宫格老灶红油火锅与鲜切毛肚',
      category: '餐饮火锅',
      colors: ['辣椒红', '琥珀油亮', '暖金'],
      lighting: '暖色食欲高光',
      composition: '45度俯拍近景特写',
      textures: ['红油气泡', '鲜嫩纹理', '袅袅热气'],
      mood: '烟火气十足极度诱人',
      suggestedSellingPoints: ['现炒手工老牛油', '9.9元抢双人锅底'],
      qualityScore: 95,
      rawSummary: '红油翻滚与招牌菜特写，具有强烈视觉食欲冲击。',
    },
  },
  {
    key: 'food-store',
    fileName: 'demo-store-queue.png',
    title: '市井烟火排队门头',
    subtitle: '晚市爆满真实到店氛围',
    roleTag: '门店环境',
    accentFrom: '#EA580C',
    accentTo: '#292524',
    vlmTags: {
      subject: '灯火通明、食客满座的市井老火锅店面',
      category: '餐饮火锅',
      colors: ['灯笼暖橙', '夜色深棕'],
      lighting: '夜市暖色霓虹',
      composition: '街景平拍入店视角',
      textures: ['木质桌椅', '霓虹招牌'],
      mood: '热闹真实接地气',
      suggestedSellingPoints: ['本地回头客必吃', '晚市排队也要吃'],
      qualityScore: 91,
      rawSummary: '真实热闹的门店晚市氛围，增强同城到店信任。',
    },
  },
  {
    key: 'food-boss',
    fileName: 'demo-boss-plate.png',
    title: '老板端菜真诚出镜',
    subtitle: '现切鲜牛肉分量实拍',
    roleTag: '老板出镜',
    accentFrom: '#D97706',
    accentTo: '#1C1917',
    vlmTags: {
      subject: '餐饮老板端着满满一盘现切鲜牛肉热情展示',
      category: '餐饮火锅',
      colors: ['暖杏', '鲜肉红', '原木色'],
      lighting: '柔和室内人像光',
      composition: '半身互动近景',
      textures: ['新鲜食材', '亲和表情'],
      mood: '真诚实在有烟火气',
      suggestedSellingPoints: ['老板亲自把关新鲜', '点击左下角团购立减'],
      qualityScore: 93,
      rawSummary: '老板出镜端菜展示分量，极大提升团购核销转化。',
    },
  },
];

export function getDemoPackSpecs(templateSlug?: string): DemoPackItemSpec[] {
  if (templateSlug && PACKS_BY_SLUG[templateSlug]) {
    return PACKS_BY_SLUG[templateSlug];
  }
  if (templateSlug?.startsWith('factory-')) {
    return PACKS_BY_SLUG['factory-strength'] ?? DEFAULT_FOOD_PACK;
  }
  return DEFAULT_FOOD_PACK;
}
