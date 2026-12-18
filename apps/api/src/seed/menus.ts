// Template-scoped creation menu groups (STORY_HOOK, VISUAL_STYLE, CAMERA_ACTION) across all 32 templates.
import type { MenuDimension, MenuGroupUsage } from '@yusan/shared';
import {
  BRAND_TVC_SLUGS,
  COMEDY_SLUGS,
  ECOM_SLUGS,
  EDU_SLUGS,
  FACTORY_SLUGS,
  FOOD_SLUGS,
  FREE_SLUGS,
  LOCAL_STORE_SLUGS,
  PERSONAL_IP_SLUGS,
} from './menu-slugs.js';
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
      { code: 'hook_comedy_twist', dimension: 'STORY_HOOK', label: '神反转抖包袱', subtitle: '前3秒误会→结尾神转折', icon: 'sparkles', badge: '爆款', promptFragment: '开场用一本正经的生活误会制造悬念，中后段意料之外情理之中抖包袱反转引出卖点', negativeFragment: '生硬尴尬硬广', applicableTemplateSlugs: COMEDY_SLUGS, recommendedParams: {}, sortOrder: 1 },
      { code: 'hook_comedy_banter', dimension: 'STORY_HOOK', label: '情景互怼软植', subtitle: '生活斗嘴自然带出好物', icon: 'message-square', badge: '热门', promptFragment: '通过老板与员工、同事或情侣间的幽默互怼对话推进节奏，笑声中自然软植入产品或门店', negativeFragment: '尬演僵硬', applicableTemplateSlugs: ['comedy-reversal-store', 'comedy-workplace-skit', 'comedy-couple-daily'], recommendedParams: {}, sortOrder: 2 },
      { code: 'hook_personified_inner', dimension: 'STORY_HOOK', label: '拟人吐槽内心戏', subtitle: '第一人称反差OS高互动', icon: 'smile', badge: '高完播', promptFragment: '加入生动俏皮的拟人化内心独白与表情特写反差，用接地气吐槽拉升评论互动', negativeFragment: '平淡无梗', applicableTemplateSlugs: ['comedy-workplace-skit', 'comedy-couple-daily', 'pet-cute-story'], recommendedParams: {}, sortOrder: 3 },
      { code: 'hook_food_conflict', dimension: 'STORY_HOOK', label: '老板霸气反怼', subtitle: '质疑低价→现切实证', icon: 'flame', badge: '爆款', promptFragment: '前3秒用质疑低价制造冲突反转，老板端出真材实料招牌菜正面回应', negativeFragment: '平铺直叙', applicableTemplateSlugs: ['short-drama-restaurant', 'opening-promo-flash'], recommendedParams: {}, sortOrder: 4 },
      { code: 'hook_food_midnight', dimension: 'STORY_HOOK', label: '深夜放毒暴击', subtitle: '滋啦热油瞬间留人', icon: 'sparkles', badge: '热门', promptFragment: '开场直接切入滚烫沸腾或炭火滋啦近景，以强烈视觉食欲抓停深夜刷屏观众', negativeFragment: '缓慢铺垫', applicableTemplateSlugs: ['smoky-food-real', 'signature-dish-film', 'food-making-asmr'], recommendedParams: {}, sortOrder: 5 },
      { code: 'hook_food_queue', dimension: 'STORY_HOOK', label: '晚市排队实证', subtitle: '人声鼎沸引好奇', icon: 'users', badge: null, promptFragment: '开场展示门前热闹排队与食客满座盛况，自然引出大家都在抢的镇店招牌', negativeFragment: '冷清无人的店面', applicableTemplateSlugs: FOOD_SLUGS, recommendedParams: {}, sortOrder: 6 },
      { code: 'hook_ecom_pain', dimension: 'STORY_HOOK', label: '日常痛点3秒解决', subtitle: '前后反差极度爽感', icon: 'zap', badge: '带货', promptFragment: '首镜直击高频日常痛点，紧接3秒丝滑演示好物解决瞬间，制造强烈种草欲', negativeFragment: '晦涩参数罗列', applicableTemplateSlugs: ['ecommerce-product-hook', 'ecommerce-before-after', 'ecommerce-unboxing-review'], recommendedParams: {}, sortOrder: 7 },
      { code: 'hook_ecom_studio_360', dimension: 'STORY_HOOK', label: '360°影棚质感', subtitle: '高颜值包装材质亮相', icon: 'sparkles', badge: '精拍', promptFragment: '以干净高级的影棚环绕特写开场，第一时间展现商品工艺、色泽与高级包装质感', negativeFragment: '杂乱桌面背景', applicableTemplateSlugs: ['ecommerce-3d-showcase', 'ecommerce-outfit-tryon', 'holiday-campaign-film'], recommendedParams: {}, sortOrder: 8 },
      { code: 'hook_before_after_test', dimension: 'STORY_HOOK', label: '使用前后实测对比', subtitle: '真实变化一眼信服', icon: 'shield', badge: '高转化', promptFragment: '直观呈现使用前的困扰状态与使用后的清爽焕新效果，用真实实测反差完成说服', negativeFragment: '虚假特效夸大', applicableTemplateSlugs: ['ecommerce-before-after', 'ecommerce-product-hook', 'beauty-salon-glow'], recommendedParams: {}, sortOrder: 9 },
      { code: 'hook_factory_direct', dimension: 'STORY_HOOK', label: '踢开中间商', subtitle: '直击源头底价真相', icon: 'factory', badge: '爆款', promptFragment: '开场直击传统加价痛点，带观众推开源头工厂大门直接看车间成本与现货', negativeFragment: '浮夸虚假广告', applicableTemplateSlugs: FACTORY_SLUGS, recommendedParams: {}, sortOrder: 10 },
      { code: 'hook_factory_torture', dimension: 'STORY_HOOK', label: '硬核暴力实测', subtitle: '承重耐摔一眼服气', icon: 'shield', badge: '高转化', promptFragment: '开场直接进行极限承重、防刮或耐测对比，用肉眼可见的质量差距建立强信任', negativeFragment: '空口吹嘘', applicableTemplateSlugs: ['factory-strength', 'factory-craft-compare'], recommendedParams: {}, sortOrder: 11 },
      { code: 'hook_local_immersive', dimension: 'STORY_HOOK', label: '第一视角探店种草', subtitle: '推门沉浸体验氛围', icon: 'video', badge: '同城', promptFragment: '以第一人称推门进店开场，沉浸式呈现高颜值空间、贴心服务与透明福利', negativeFragment: '杂乱无序构图', applicableTemplateSlugs: LOCAL_STORE_SLUGS, recommendedParams: {}, sortOrder: 12 },
      { code: 'hook_ip_truth', dimension: 'STORY_HOOK', label: '老兵说行业实话', subtitle: '反常识避坑干货', icon: 'mic', badge: '涨粉', promptFragment: '前3秒抛出反常识行业内幕与避坑干货，像老朋友聊天一样真诚建立信任', negativeFragment: '生硬背稿', applicableTemplateSlugs: PERSONAL_IP_SLUGS, recommendedParams: {}, sortOrder: 13 },
      { code: 'hook_edu_3points', dimension: 'STORY_HOOK', label: '三点干货清单', subtitle: '1-2-3利落拆解促收藏', icon: 'award', badge: '高收藏', promptFragment: '开场直抛高频难题，按第一、第二、第三清晰拆解可执行步骤与避坑要点', negativeFragment: '冗长说教', applicableTemplateSlugs: [...EDU_SLUGS, 'expert-myth-buster'], recommendedParams: {}, sortOrder: 14 },
      { code: 'hook_brand_cinema_open', dimension: 'STORY_HOOK', label: '电影级品牌开篇', subtitle: '高级光影直击情绪', icon: 'film', badge: '大片', promptFragment: '以富有电影感的光影构图与宏观情绪开篇，层层推进展现核心主体与品牌价值', negativeFragment: '杂乱无重点', applicableTemplateSlugs: [...BRAND_TVC_SLUGS, 'travel-citywalk-vlog', 'creative-ai-visual', ...FREE_SLUGS], recommendedParams: {}, sortOrder: 15 },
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
      { code: 'style_comedy_life', dimension: 'VISUAL_STYLE', label: '轻喜剧生活感', subtitle: '明亮自然表情生动', icon: 'smile', badge: '剧情推荐', promptFragment: '明亮通透的生活化实拍影调，人物面部光线清晰自然，保留鲜活喜剧氛围与真实场景细节', negativeFragment: '阴沉压抑, 僵硬失真', applicableTemplateSlugs: [...COMEDY_SLUGS, 'pet-cute-story'], recommendedParams: {}, sortOrder: 1 },
      { code: 'style_food_warm', dimension: 'VISUAL_STYLE', label: '烟火暖光食欲感', subtitle: '红油透亮热气腾腾', icon: 'sun', badge: '推荐', promptFragment: '浓郁暖色调高显色美食光影，红油琥珀高光通透，热气层次清晰极富食欲', negativeFragment: '发灰发暗, 冷青偏色', applicableTemplateSlugs: FOOD_SLUGS, recommendedParams: {}, sortOrder: 2 },
      { code: 'style_phone_real', dimension: 'VISUAL_STYLE', label: '手机实拍纪实感', subtitle: '自然真实不塑料', icon: 'smartphone', badge: '去AI味', promptFragment: '真实手机原相机自然光拍摄质感，轻微真实景深与环境氛围，杜绝过度磨皮塑料感', negativeFragment: '过度HDR, 塑料光泽, CGI感', applicableTemplateSlugs: [...FOOD_SLUGS, ...PERSONAL_IP_SLUGS, ...EDU_SLUGS, 'ecommerce-product-hook', 'ecommerce-before-after', 'ecommerce-unboxing-review', 'local-store-seeding'], recommendedParams: {}, sortOrder: 3 },
      { code: 'style_studio_pro', dimension: 'VISUAL_STYLE', label: '高级影棚棚拍风', subtitle: '柔光立体显客单质感', icon: 'sparkles', badge: '精拍', promptFragment: '商业摄影棚柔和主光叠加精致轮廓光，主体材质肌理锐利、高光干净高级', negativeFragment: '杂乱反光, 廉价阴影', applicableTemplateSlugs: [...ECOM_SLUGS, ...BRAND_TVC_SLUGS, 'signature-dish-film'], recommendedParams: {}, sortOrder: 4 },
      { code: 'style_factory_sharp', dimension: 'VISUAL_STYLE', label: '硬核工业锐利风', subtitle: '金属质感清晰有力', icon: 'cpu', badge: '工厂常用', promptFragment: '明亮通透的现代工业级摄影质感，金属与材质纹理锐利，画面干净专业可信', negativeFragment: '脏乱模糊, 昏暗噪点', applicableTemplateSlugs: FACTORY_SLUGS, recommendedParams: {}, sortOrder: 5 },
      { code: 'style_clean_bright', dimension: 'VISUAL_STYLE', label: '清透高级ins风', subtitle: '明亮柔光显高级', icon: 'sun', badge: null, promptFragment: '清透明亮柔和自然光，高级低饱和空间质感，人物肤色自然通透', negativeFragment: '杂乱阴影, 过曝失真', applicableTemplateSlugs: [...LOCAL_STORE_SLUGS, 'ecommerce-outfit-tryon', ...FREE_SLUGS], recommendedParams: {}, sortOrder: 6 },
      { code: 'style_healing_vlog', dimension: 'VISUAL_STYLE', label: '治愈清新Vlog风', subtitle: '日落暖风松弛感', icon: 'heart', badge: '氛围', promptFragment: '温柔黄金时刻自然日光，柔和通透胶片微粒与清新空气感，传递松弛治愈情绪', negativeFragment: '高饱和刺眼, 杂乱频闪', applicableTemplateSlugs: ['travel-citywalk-vlog', 'hotel-homestay-escape', 'pet-cute-story', 'founder-story-doc', 'food-making-asmr'], recommendedParams: {}, sortOrder: 7 },
      { code: 'style_cinema_film', dimension: 'VISUAL_STYLE', label: '广告电影胶片风', subtitle: '浅景深层次高级', icon: 'clapperboard', badge: '大片', promptFragment: '商业广告级浅景深电影布光，轮廓光细腻立体，色阶电影感高级克制', negativeFragment: '廉价滤镜, 画面闪烁', applicableTemplateSlugs: [...BRAND_TVC_SLUGS, 'signature-dish-film', 'drama-suspense-twist', 'travel-citywalk-vlog', ...FREE_SLUGS], recommendedParams: {}, sortOrder: 8 },
      { code: 'style_creative_wonder', dimension: 'VISUAL_STYLE', label: '创意视效奇观风', subtitle: '微缩奇幻高视觉冲击', icon: 'zap', badge: '脑洞', promptFragment: '高动态电影级创意视觉美学，微缩光影层次丰富、奇幻空间转换丝滑流畅', negativeFragment: '主体崩坏, 边缘伪影', applicableTemplateSlugs: ['creative-ai-visual', 'brand-tvc-cinema', ...FREE_SLUGS], recommendedParams: {}, sortOrder: 9 },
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
      { code: 'cam_orbit_hero', dimension: 'CAMERA_ACTION', label: '180° 环绕展示', subtitle: '立体呈现颜值轮廓', icon: 'orbit', badge: null, promptFragment: '流畅环绕弧形运镜立体展现产品或菜品饱满造型与光泽轮廓', negativeFragment: '主体变形漂移', applicableTemplateSlugs: [...ECOM_SLUGS, ...BRAND_TVC_SLUGS, 'signature-dish-film', 'factory-craft-compare', 'creative-ai-visual', ...FREE_SLUGS], recommendedParams: {}, sortOrder: 2 },
      { code: 'cam_handheld_follow', dimension: 'CAMERA_ACTION', label: '第一视角手持跟拍', subtitle: '推门探店/进车间临场感', icon: 'video', badge: '沉浸', promptFragment: '自然稳定的第一视角跟拍推进入场，带观众身临其境感受真实门店、生活或车间氛围', negativeFragment: '眩晕晃动', applicableTemplateSlugs: [...COMEDY_SLUGS, ...FOOD_SLUGS, ...FACTORY_SLUGS, ...LOCAL_STORE_SLUGS, ...PERSONAL_IP_SLUGS, 'travel-citywalk-vlog', 'pet-cute-story'], recommendedParams: {}, sortOrder: 3 },
      { code: 'cam_reveal_pullback', dimension: 'CAMERA_ACTION', label: '局部拉远显全景', subtitle: '单品过渡到满桌/大场景', icon: 'maximize', badge: null, promptFragment: '由核心细节特写丝滑拉远展开壮观全景，呈现丰盛菜品、空间氛围或宏大生产规模', negativeFragment: '生硬跳切', applicableTemplateSlugs: [], recommendedParams: {}, sortOrder: 4 },
    ],
  },
];

export const SEED_MENU_GROUPS: readonly SeedMenuGroupDef[] = [
  ...PRIMARY_MENU_GROUPS,
  ...EXTRA_MENU_GROUPS,
];
