// Fallback template-scoped menu groups, annotation quick-fix chips, and default video model capabilities.
import type {
  MenuDimension,
  MenuGroup,
  MenuItem,
  VideoModelCapabilitiesSummary,
} from '@yusan/shared';
import { DEFAULT_TEMPLATES } from './default-templates';

export { DEFAULT_TEMPLATES };

export const DEFAULT_VIDEO_CAPABILITIES: VideoModelCapabilitiesSummary = {
  aspectRatios: ['9:16', '16:9', '1:1'],
  durations: [5, 8, 10],
  defaultAspectRatio: '9:16',
  defaultDurationSec: 5,
  supportsFirstLastFrame: false,
  activeModels: [],
};

function item(
  id: string,
  groupId: string,
  dimension: MenuDimension,
  code: string,
  label: string,
  promptFragment: string,
  applicableTemplateSlugs: string[],
  sortOrder: number,
  preset?: string,
): MenuItem {
  return {
    id, groupId, dimension, code, label, subtitle: '', icon: 'sparkles', badge: null,
    promptFragment, negativeFragment: '', applicableTemplateSlugs,
    recommendedParams: preset ? { preset } : {},
    sortOrder, enabled: true,
  };
}

const FOOD_SLUGS = ['comedy-reversal-store', 'short-drama-restaurant', 'smoky-food-real', 'signature-dish-film', 'opening-promo-flash'];
const FACTORY_SLUGS = ['factory-strength', 'factory-craft-compare'];
const STORE_IP_SLUGS = ['boss-ip-talk', 'local-store-seeding', 'ecommerce-product-hook'];

export const DEFAULT_MENU_GROUPS: readonly MenuGroup[] = [
  {
    id: 'grp-story', dimension: 'STORY_HOOK', usage: 'CREATE_MENU', code: 'story-hook',
    title: '剧情套路 / 开场钩子', description: '按行业模板隔离展示，杜绝跨行业串台',
    multiSelect: false, maxSelections: 1, required: false, sortOrder: 1, enabled: true,
    items: [
      item('mi-st-1', 'grp-story', 'STORY_HOOK', 'customer-reversal', '顾客吐槽反转', '顾客进店先质疑分量，老板端上满满热锅瞬间反转', FOOD_SLUGS, 1),
      item('mi-st-2', 'grp-story', 'STORY_HOOK', 'chef-secret', '后厨现炒直击', '直击后厨猛火爆炒与新鲜食材现切全过程', FOOD_SLUGS, 2),
      item('mi-st-3', 'grp-story', 'STORY_HOOK', 'factory-direct', '老板带你验车间', '厂长第一视角带看产线与现货仓库直供底价', FACTORY_SLUGS, 3),
      item('mi-st-4', 'grp-story', 'STORY_HOOK', 'craft-test', '真材实料破坏测评', '现场对比测试材质厚度与承重细节打消顾虑', FACTORY_SLUGS, 4),
      item('mi-st-5', 'grp-story', 'STORY_HOOK', 'boss-confession', '老板掏心窝实话', '老板面对镜头真诚分享行业干货与避坑提醒', STORE_IP_SLUGS, 5),
      item('mi-st-6', 'grp-story', 'STORY_HOOK', 'pain-point', '痛点实测对比', '开场直击生活痛点，紧接实测演示立竿见影效果', STORE_IP_SLUGS, 6),
    ],
  },
  {
    id: 'grp-style', dimension: 'VISUAL_STYLE', usage: 'CREATE_MENU', code: 'visual-style',
    title: '画面质感', description: '统一成片色调与摄影风格',
    multiSelect: false, maxSelections: 1, required: false, sortOrder: 2, enabled: true,
    items: [
      item('mi-vs-1', 'grp-style', 'VISUAL_STYLE', 'phone-real', '手机实拍真实感', '自然手持实拍光影，真实烟火感不过度磨皮', [], 1),
      item('mi-vs-2', 'grp-style', 'VISUAL_STYLE', 'cinema-warm', '暖色美食大片感', '高质感暖调侧逆光，油润热气与电影景深', FOOD_SLUGS, 2),
      item('mi-vs-3', 'grp-style', 'VISUAL_STYLE', 'industrial-clean', '硬核工业高清质感', '清晰冷白工业照明，金属与机械纹理锐利', FACTORY_SLUGS, 3),
      item('mi-vs-4', 'grp-style', 'VISUAL_STYLE', 'fresh-bright', '通透清新高级感', '明亮柔光质感，色彩干净清爽有高级感', STORE_IP_SLUGS, 4),
    ],
  },
  {
    id: 'grp-camera', dimension: 'CAMERA_ACTION', usage: 'CREATE_MENU', code: 'camera-action',
    title: '镜头动作', description: '控制画面节奏与运镜轨迹',
    multiSelect: true, maxSelections: 2, required: false, sortOrder: 3, enabled: true,
    items: [
      item('mi-cm-1', 'grp-camera', 'CAMERA_ACTION', 'slow-push', '慢推微距特写', '平稳慢速推近主体展示细节纹理', [], 1),
      item('mi-cm-2', 'grp-camera', 'CAMERA_ACTION', 'steam-macro', '热气升腾慢动作', '慢动作捕捉热气翻滚与拉丝瞬间', FOOD_SLUGS, 2),
      item('mi-cm-3', 'grp-camera', 'CAMERA_ACTION', 'line-pan', '产线横移巡检', '稳定器匀速横移展示整排产线与规模', FACTORY_SLUGS, 3),
      item('mi-cm-4', 'grp-camera', 'CAMERA_ACTION', 'beat-cut', '节奏卡点快剪', '紧跟鼓点利落切换多角度画面', [], 4),
    ],
  },
  {
    id: 'grp-hook', dimension: 'CONVERSION_HOOK', usage: 'CREATE_MENU', code: 'conversion-hook',
    title: '引流钩子', description: '决定片尾转化引导方式',
    multiSelect: false, maxSelections: 1, required: false, sortOrder: 4, enabled: true,
    items: [
      item('mi-hk-1', 'grp-hook', 'CONVERSION_HOOK', 'group-buy', '左下角团购秒杀', '片尾突出左下角限时团购券与到店核销提示', [...FOOD_SLUGS, 'local-store-seeding'], 1),
      item('mi-hk-2', 'grp-hook', 'CONVERSION_HOOK', 'quote-lead', '评论扣1领报价表', '引导采购商评论扣1或私信获取源头出厂价单', FACTORY_SLUGS, 2),
      item('mi-hk-3', 'grp-hook', 'CONVERSION_HOOK', 'cart-cta', '点击小黄车直购', '强化限时赠品福利并指引点击下方链接下单', ['ecommerce-product-hook', 'boss-ip-talk'], 3),
      item('mi-hk-4', 'grp-hook', 'CONVERSION_HOOK', 'follow-interact', '关注互动防走丢', '鼓励点赞收藏并引导评论区留言互动', [], 4),
    ],
  },
  {
    id: 'grp-voice', dimension: 'VOICE_PACK', usage: 'CREATE_MENU', code: 'voice-pack',
    title: '配音包装', description: '自动生成拟真口播与节奏 BGM',
    multiSelect: false, maxSelections: 1, required: false, sortOrder: 5, enabled: true,
    items: [
      item('mi-vp-1', 'grp-voice', 'VOICE_PACK', 'energetic', '热情干脆带货声线', '语速明快有感染力的实拍口播配合轻快卡点BGM', [], 1),
      item('mi-vp-2', 'grp-voice', 'VOICE_PACK', 'sincere-boss', '真诚稳重老板原声感', '接地气真诚沉稳的讲述语气配合舒缓氛围音乐', [], 2),
      item('mi-vp-3', 'grp-voice', 'VOICE_PACK', 'bgm-only', '纯音乐花字字幕版', '保留现场环境音效与热门卡点BGM，配大字字幕', [], 3),
    ],
  },
  {
    id: 'grp-fix', dimension: 'ANNOTATION_FIX', usage: 'ANNOTATION_FIX', code: 'annotation-fix',
    title: '拉框局部快捷微调', description: '仅用于图片与视频分镜拉框局部修复',
    multiSelect: true, maxSelections: 4, required: false, sortOrder: 99, enabled: true,
    items: [
      item('mi-fx-1', 'grp-fix', 'ANNOTATION_FIX', 'remove-extra-hand', '去多余手/穿帮', '修复框选区域手部结构，去除多余手指或穿帮物体', [], 1, 'REMOVE_EXTRA_HAND'),
      item('mi-fx-2', 'grp-fix', 'ANNOTATION_FIX', 'natural-expr', '表情更自然', '优化框选人物面部神态与嘴型动作，真实自然不僵硬', [], 2, 'NATURAL_EXPRESSION'),
      item('mi-fx-3', 'grp-fix', 'ANNOTATION_FIX', 'boost-steam', '加强热气沸腾', '增强框选美食区域升腾热气与油润光泽', [], 3, 'BOOST_STEAM'),
      item('mi-fx-4', 'grp-fix', 'ANNOTATION_FIX', 'remove-garbled', '去乱码字', '清除框选区域变形乱码文字并自然填补背景纹理', [], 4, 'REMOVE_GARBLED_TEXT'),
      item('mi-fx-5', 'grp-fix', 'ANNOTATION_FIX', 'real-phone', '更像手机实拍', '减弱塑料CG感，还原手机自然景深与真实光影质感', [], 5, 'REAL_PHONE_LOOK'),
      item('mi-fx-6', 'grp-fix', 'ANNOTATION_FIX', 'clean-bg', '背景更干净', '清理框选区域杂乱杂物与多余路人，主体更突出', [], 6, 'CLEAN_BACKGROUND'),
    ],
  },
];
