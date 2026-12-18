// Secondary menu groups (CONVERSION_HOOK, VOICE_PACK) and isolated ANNOTATION_FIX quick-fix chips.
import type { SeedMenuGroupDef } from './menus.js';

const FOOD_SLUGS = [
  'short-drama-restaurant',
  'smoky-food-real',
  'signature-dish-film',
  'opening-promo-flash',
] as const;

const FACTORY_SLUGS = ['factory-strength', 'factory-craft-compare'] as const;

export const EXTRA_MENU_GROUPS: readonly SeedMenuGroupDef[] = [
  {
    code: 'conversion_hook',
    dimension: 'CONVERSION_HOOK',
    usage: 'CREATE_MENU',
    title: '引流钩子',
    description: '精准推动团购核销、询价留资或小黄车下单的行动指令',
    multiSelect: false,
    maxSelections: 1,
    required: false,
    sortOrder: 4,
    items: [
      { code: 'conv_groupon_99', dimension: 'CONVERSION_HOOK', label: '左下角抢低价团购', subtitle: '餐饮/门店核销常用', icon: 'ticket', badge: '热门', promptFragment: '结尾强引导点击左下角锁定限时特惠团购券，并叠加到店报暗号加赠小礼', negativeFragment: '', applicableTemplateSlugs: [...FOOD_SLUGS, 'local-store-seeding'], recommendedParams: {}, sortOrder: 1 },
      { code: 'conv_factory_quote', dimension: 'CONVERSION_HOOK', label: '评论区扣1领厂价表', subtitle: '工厂询盘线索收割', icon: 'message-square', badge: '获客', promptFragment: '结尾号召精准客户在评论区扣数字领取最新源头出厂价目表或申请寄样', negativeFragment: '', applicableTemplateSlugs: FACTORY_SLUGS, recommendedParams: {}, sortOrder: 2 },
      { code: 'conv_ecom_cart', dimension: 'CONVERSION_HOOK', label: '小黄车限时加赠', subtitle: '拍一发二+运费险', icon: 'shopping-bag', badge: '转化', promptFragment: '结尾强调小黄车今日限时优惠加赠与无忧运费险保障，催促立即下单锁库存', negativeFragment: '', applicableTemplateSlugs: ['ecommerce-product-hook'], recommendedParams: {}, sortOrder: 3 },
      { code: 'conv_follow_engage', dimension: 'CONVERSION_HOOK', label: '关注收藏+评论互动', subtitle: '人设IP沉淀私域', icon: 'heart', badge: null, promptFragment: '结尾以真诚提问引导点赞收藏关注，并在评论区开展一对一答疑互动', negativeFragment: '', applicableTemplateSlugs: ['boss-ip-talk', 'free-creation'], recommendedParams: {}, sortOrder: 4 },
    ],
  },
  {
    code: 'voice_pack',
    dimension: 'VOICE_PACK',
    usage: 'CREATE_MENU',
    title: '配音包装',
    description: '决定成片口播人声风格与情绪张力',
    multiSelect: false,
    maxSelections: 1,
    required: false,
    sortOrder: 5,
    items: [
      { code: 'voice_energetic', dimension: 'VOICE_PACK', label: '热情带货快节奏', subtitle: '活力抓耳高完播', icon: 'volume-2', badge: '热门', promptFragment: '语速明快有感染力的热情口播配音，重音落在价格与核心卖点上', negativeFragment: '', applicableTemplateSlugs: [], recommendedParams: { voiceId: 'energetic-host' }, sortOrder: 1 },
      { code: 'voice_warm_boss', dimension: 'VOICE_PACK', label: '真诚老板聊天腔', subtitle: '接地气强信任感', icon: 'user-check', badge: '推荐', promptFragment: '自然亲和的真实老板聊天口吻，不端架子像老朋友推荐好东西', negativeFragment: '', applicableTemplateSlugs: [], recommendedParams: { voiceId: 'warm-boss' }, sortOrder: 2 },
      { code: 'voice_steady_pro', dimension: 'VOICE_PACK', label: '沉稳专业解说声', subtitle: '工厂/大片高级范', icon: 'award', badge: null, promptFragment: '低沉稳重有说服力的商业旁白质感，吐字清晰彰显实力与高端调性', negativeFragment: '', applicableTemplateSlugs: [], recommendedParams: { voiceId: 'steady-narrator' }, sortOrder: 3 },
    ],
  },
  {
    code: 'annotation_fix_chips',
    dimension: 'ANNOTATION_FIX',
    usage: 'ANNOTATION_FIX',
    title: '画框快捷微调',
    description: '仅用于图片/视频框选局部精修，绝不混入主创作菜单',
    multiSelect: true,
    maxSelections: 4,
    required: false,
    sortOrder: 90,
    items: [
      { code: 'fix_extra_hand', dimension: 'ANNOTATION_FIX', label: '去多余手/穿帮', subtitle: '修复畸形手指与穿帮物', icon: 'wand', badge: '常用', promptFragment: '精准消除框选区域内多余的手指、畸形肢体或穿帮异物，自然补全背景纹理', negativeFragment: 'extra fingers, deformed hands, artifacts', applicableTemplateSlugs: [], recommendedParams: { preset: 'REMOVE_EXTRA_HAND' }, sortOrder: 1 },
      { code: 'fix_expression', dimension: 'ANNOTATION_FIX', label: '表情更自然', subtitle: '柔和微笑去除僵硬', icon: 'smile', badge: null, promptFragment: '优化框选人物面部神态使其微笑自然松弛、眼神灵动真实，保持五官身份完全一致', negativeFragment: 'stiff face, uncanny valley, distorted eyes', applicableTemplateSlugs: [], recommendedParams: { preset: 'NATURAL_EXPRESSION' }, sortOrder: 2 },
      { code: 'fix_boost_steam', dimension: 'ANNOTATION_FIX', label: '加强热气沸腾', subtitle: '增强锅气油亮食欲', icon: 'flame', badge: '餐饮必备', promptFragment: '增强框选菜品表面的袅袅热气、沸腾油泡与诱人高光光泽，提升食欲冲击力', negativeFragment: 'cold dull food, flat lighting', applicableTemplateSlugs: [], recommendedParams: { preset: 'BOOST_STEAM' }, sortOrder: 3 },
      { code: 'fix_garbled_text', dimension: 'ANNOTATION_FIX', label: '去乱码字', subtitle: '清除画面错字涂鸦', icon: 'eraser', badge: '高频', promptFragment: '彻底清除框选区域内 AI 生成的乱码文字、扭曲招牌字或杂乱水印并干净修复底图', negativeFragment: 'garbled text, gibberish letters, watermark', applicableTemplateSlugs: [], recommendedParams: { preset: 'REMOVE_GARBLED_TEXT' }, sortOrder: 4 },
      { code: 'fix_real_phone', dimension: 'ANNOTATION_FIX', label: '更像手机实拍', subtitle: '去塑料感增真实纹理', icon: 'smartphone', badge: null, promptFragment: '将框选区域的质感调整为真实手机实拍自然光线与细腻物理纹理，消除塑料 CGI 感', negativeFragment: 'plastic cgi look, over-smoothed', applicableTemplateSlugs: [], recommendedParams: { preset: 'REAL_PHONE_LOOK' }, sortOrder: 5 },
      { code: 'fix_clean_bg', dimension: 'ANNOTATION_FIX', label: '背景更干净', subtitle: '清除杂物突出主体', icon: 'sparkles', badge: null, promptFragment: '智能移除框选背景中的杂物、电线与杂乱路人，使背景柔和整洁更突出主体', negativeFragment: 'cluttered background, messy objects', applicableTemplateSlugs: [], recommendedParams: { preset: 'CLEAN_BACKGROUND' }, sortOrder: 6 },
    ],
  },
];
