// Template-scoped creation menu groups (STORY_HOOK, VISUAL_STYLE, CAMERA_ACTION) with zero cross-industry leakage.
import type { MenuDimension, MenuGroupUsage } from '@yusan/shared';
import { EXTRA_MENU_GROUPS } from './menus-extra.js';

export interface SeedMenuItemDef {
  code: string;
  dimension: MenuDimension;
  label: string;
  subtitle: string;
  icon: string;
  badge: string | null;
  promptFragment: string;
  negativeFragment: string;
  applicableTemplateSlugs: readonly string[];
  recommendedParams: Record<string, string | number | boolean>;
  sortOrder: number;
}

export interface SeedMenuGroupDef {
  code: string;
  dimension: MenuDimension;
  usage: MenuGroupUsage;
  title: string;
  description: string;
  multiSelect: boolean;
  maxSelections: number;
  required: boolean;
  sortOrder: number;
  items: readonly SeedMenuItemDef[];
}

const FOOD_SLUGS = [
  'short-drama-restaurant',
  'smoky-food-real',
  'signature-dish-film',
  'opening-promo-flash',
] as const;

const FACTORY_SLUGS = ['factory-strength', 'factory-craft-compare'] as const;
const STORE_ECOM_SLUGS = ['boss-ip-talk', 'local-store-seeding', 'ecommerce-product-hook'] as const;

const PRIMARY_MENU_GROUPS: readonly SeedMenuGroupDef[] = [
  {
    code: 'story_hook',
    dimension: 'STORY_HOOK',
    usage: 'CREATE_MENU',
    title: '剧情套路',
    description: '按当前模板自动匹配的黄金前 3 秒叙事结构',
    multiSelect: false,
    maxSelections: 1,
    required: false,
    sortOrder: 1,
    items: [
      { code: 'hook_food_conflict', dimension: 'STORY_HOOK', label: '老板霸气反怼', subtitle: '质疑低价→现切打脸', icon: 'flame', badge: '爆款', promptFragment: '前3秒用质疑低价制造冲突反转，老板端出真材实料招牌菜正面回应', negativeFragment: '平铺直叙', applicableTemplateSlugs: ['short-drama-restaurant', 'opening-promo-flash'], recommendedParams: {}, sortOrder: 1 },
      { code: 'hook_food_midnight', dimension: 'STORY_HOOK', label: '深夜放毒暴击', subtitle: '滋啦热油瞬间留人', icon: 'sparkles', badge: '热门', promptFragment: '开场直接切入滚烫沸腾或炭火滋啦近景，以强烈视觉食欲抓停深夜刷屏观众', negativeFragment: '缓慢铺垫', applicableTemplateSlugs: ['smoky-food-real', 'signature-dish-film'], recommendedParams: {}, sortOrder: 2 },
      { code: 'hook_food_queue', dimension: 'STORY_HOOK', label: '晚市排队实证', subtitle: '人声鼎沸引好奇', icon: 'users', badge: null, promptFragment: '开场展示门前热闹排队与食客满座盛况，自然引出大家都在抢的镇店招牌', negativeFragment: '冷清无人的店面', applicableTemplateSlugs: FOOD_SLUGS, recommendedParams: {}, sortOrder: 3 },
      { code: 'hook_factory_direct', dimension: 'STORY_HOOK', label: '踢开中间商', subtitle: '直击源头底价真相', icon: 'factory', badge: '爆款', promptFragment: '开场直击传统加价痛点，带观众推开源头工厂大门直接看车间成本与现货', negativeFragment: '浮夸虚假广告', applicableTemplateSlugs: FACTORY_SLUGS, recommendedParams: {}, sortOrder: 4 },
      { code: 'hook_factory_torture', dimension: 'STORY_HOOK', label: '硬核暴力实测', subtitle: '承重耐摔一眼服气', icon: 'shield', badge: '高转化', promptFragment: '开场直接进行极限承重、防刮或耐测对比，用肉眼可见的质量差距建立强信任', negativeFragment: '空口吹嘘', applicableTemplateSlugs: FACTORY_SLUGS, recommendedParams: {}, sortOrder: 5 },
      { code: 'hook_ip_truth', dimension: 'STORY_HOOK', label: '老兵说行业实话', subtitle: '反常识避坑干货', icon: 'mic', badge: '涨粉', promptFragment: '前3秒抛出反常识行业内幕与避坑干货，像老朋友聊天一样真诚建立信任', negativeFragment: '生硬背稿', applicableTemplateSlugs: ['boss-ip-talk', 'local-store-seeding'], recommendedParams: {}, sortOrder: 6 },
      { code: 'hook_ecom_pain', dimension: 'STORY_HOOK', label: '日常痛点3秒解决', subtitle: '前后反差极度爽感', icon: 'zap', badge: '带货王', promptFragment: '首镜直击高频日常痛点，紧接3秒丝滑演示神器解决瞬间，制造强烈种草欲', negativeFragment: '晦涩参数罗列', applicableTemplateSlugs: ['ecommerce-product-hook', 'local-store-seeding'], recommendedParams: {}, sortOrder: 7 },
      { code: 'hook_free_cinematic', dimension: 'STORY_HOOK', label: '电影级氛围叙事', subtitle: '高颜值开场直击情绪', icon: 'film', badge: null, promptFragment: '以极富电影感的光影构图与情绪悬念开篇，层层推进展现核心创意主体', negativeFragment: '杂乱无重点', applicableTemplateSlugs: ['free-creation'], recommendedParams: {}, sortOrder: 8 },
    ],
  },
  {
    code: 'visual_style',
    dimension: 'VISUAL_STYLE',
    usage: 'CREATE_MENU',
    title: '画面质感',
    description: '决定成片色调光影与真实度风格',
    multiSelect: false,
    maxSelections: 1,
    required: false,
    sortOrder: 2,
    items: [
      { code: 'style_food_warm', dimension: 'VISUAL_STYLE', label: '烟火暖光食欲感', subtitle: '红油透亮热气腾腾', icon: 'sun', badge: '推荐', promptFragment: '浓郁暖色调高显色美食光影，红油琥珀高光通透，热气层次清晰极富食欲', negativeFragment: '发灰发暗, 冷青偏色', applicableTemplateSlugs: FOOD_SLUGS, recommendedParams: {}, sortOrder: 1 },
      { code: 'style_phone_real', dimension: 'VISUAL_STYLE', label: '手机实拍纪实感', subtitle: '自然真实不塑料', icon: 'smartphone', badge: '去AI味', promptFragment: '真实手机原相机自然光拍摄质感，轻微真实景深与环境氛围，杜绝过度磨皮塑料感', negativeFragment: '过度HDR, 塑料光泽, CGI感', applicableTemplateSlugs: [...FOOD_SLUGS, ...STORE_ECOM_SLUGS], recommendedParams: {}, sortOrder: 2 },
      { code: 'style_factory_sharp', dimension: 'VISUAL_STYLE', label: '硬核工业锐利风', subtitle: '金属质感清晰有力', icon: 'cpu', badge: '工厂常用', promptFragment: '明亮通透的现代工业级摄影质感，金属与材质纹理锐利，画面干净专业可信', negativeFragment: '脏乱模糊, 昏暗噪点', applicableTemplateSlugs: FACTORY_SLUGS, recommendedParams: {}, sortOrder: 3 },
      { code: 'style_clean_bright', dimension: 'VISUAL_STYLE', label: '清透高级ins风', subtitle: '明亮柔光显高级', icon: 'sparkles', badge: null, promptFragment: '清透明亮柔和自然光，高级低饱和空间质感，人物肤色自然通透', negativeFragment: '杂乱阴影, 过曝失真', applicableTemplateSlugs: [...STORE_ECOM_SLUGS, 'signature-dish-film', 'free-creation'], recommendedParams: {}, sortOrder: 4 },
      { code: 'style_cinema_film', dimension: 'VISUAL_STYLE', label: '广告电影胶片风', subtitle: '浅景深层次高级', icon: 'clapperboard', badge: '大片', promptFragment: '商业广告级浅景深电影布光，轮廓光细腻立体，色阶电影感高级克制', negativeFragment: '廉价滤镜, 画面闪烁', applicableTemplateSlugs: ['signature-dish-film', 'ecommerce-product-hook', 'free-creation'], recommendedParams: {}, sortOrder: 5 },
    ],
  },
  {
    code: 'camera_action',
    dimension: 'CAMERA_ACTION',
    usage: 'CREATE_MENU',
    title: '运镜动作',
    description: '可多选 1~2 种经典爆款镜头运动轨迹',
    multiSelect: true,
    maxSelections: 2,
    required: false,
    sortOrder: 3,
    items: [
      { code: 'cam_macro_push', dimension: 'CAMERA_ACTION', label: '微距缓推特写', subtitle: '聚焦细节放大质感', icon: 'zoom-in', badge: '常用', promptFragment: '平稳丝滑微距缓推镜头，将观众视线牢牢锁定在核心主体细节质感上', negativeFragment: '镜头剧烈抖动', applicableTemplateSlugs: [], recommendedParams: {}, sortOrder: 1 },
      { code: 'cam_orbit_hero', dimension: 'CAMERA_ACTION', label: '180° 环绕展示', subtitle: '立体呈现颜值轮廓', icon: 'orbit', badge: null, promptFragment: '流畅环绕弧形运镜立体展现产品或菜品饱满造型与光泽轮廓', negativeFragment: '主体变形漂移', applicableTemplateSlugs: ['signature-dish-film', 'factory-craft-compare', 'ecommerce-product-hook', 'free-creation'], recommendedParams: {}, sortOrder: 2 },
      { code: 'cam_handheld_follow', dimension: 'CAMERA_ACTION', label: '第一视角手持跟拍', subtitle: '推门探店/进车间临场感', icon: 'video', badge: '沉浸', promptFragment: '自然稳定的第一视角跟拍推进入场，带观众身临其境感受真实门店或车间氛围', negativeFragment: '眩晕晃动', applicableTemplateSlugs: ['short-drama-restaurant', 'smoky-food-real', 'factory-strength', 'local-store-seeding', 'boss-ip-talk'], recommendedParams: {}, sortOrder: 3 },
      { code: 'cam_reveal_pullback', dimension: 'CAMERA_ACTION', label: '局部拉远显全景', subtitle: '单品过渡到满桌/大厂', icon: 'maximize', badge: null, promptFragment: '由核心细节特写丝滑拉远展开壮观全景，呈现丰盛菜品或宏大生产规模', negativeFragment: '生硬跳切', applicableTemplateSlugs: [], recommendedParams: {}, sortOrder: 4 },
    ],
  },
];

export const SEED_MENU_GROUPS: readonly SeedMenuGroupDef[] = [
  ...PRIMARY_MENU_GROUPS,
  ...EXTRA_MENU_GROUPS,
];
