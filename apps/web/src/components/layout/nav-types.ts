// Navigation tabs, 5-step Studio wizard metadata, and 5-module Admin console descriptors.
export type NavTab = 'studio' | 'oral-edit' | 'works' | 'admin';

export type StudioStepId = 'template' | 'materials' | 'copy' | 'visual' | 'render';

export type AdminTabId = 'channels' | 'users' | 'menus' | 'branding' | 'security';

export interface NavTabMeta {
  id: NavTab;
  label: string;
  adminOnly?: boolean;
}

export interface StudioStepMeta {
  id: StudioStepId;
  order: number;
  shortTitle: string;
  fullTitle: string;
  subtitle: string;
  badge: string;
  badgeTone: 'neutral' | 'success' | 'primary';
}

export interface AdminModuleMeta {
  id: AdminTabId;
  label: string;
  subtitle: string;
}

export const NAV_TABS: readonly NavTabMeta[] = [
  { id: 'studio', label: '创作工作台' },
  { id: 'oral-edit', label: '口播剪辑' },
  { id: 'works', label: '我的作品' },
  { id: 'admin', label: '管理后台', adminOnly: true },
];

export const STUDIO_STEP_META: readonly StudioStepMeta[] = [
  {
    id: 'template',
    order: 1,
    shortTitle: '选风格模板',
    fullTitle: '第一步：选择视频风格模板',
    subtitle: '挑选贴合行业与场景的内置模板，自动匹配节奏与镜头语言',
    badge: '免费',
    badgeTone: 'neutral',
  },
  {
    id: 'materials',
    order: 2,
    shortTitle: '传素材填卖点',
    fullTitle: '第二步：上传图片与填写卖点',
    subtitle: '上传商品/门店照片或导入图片链接，补充店名与优惠信息',
    badge: '不扣次数',
    badgeTone: 'neutral',
  },
  {
    id: 'copy',
    order: 3,
    shortTitle: 'AI 写文案',
    fullTitle: '第三步：点选套路生成文案脚本',
    subtitle: '点选剧情、质感与钩子芯片，AI 一键出稿并支持自由微调',
    badge: '免费',
    badgeTone: 'success',
  },
  {
    id: 'visual',
    order: 4,
    shortTitle: '定规格与首帧',
    fullTitle: '第四步：选画幅时长与首帧画面',
    subtitle: '按模型真实规格选比例与单段/多段结构，生成或绑定首尾帧图',
    badge: '不扣次数',
    badgeTone: 'neutral',
  },
  {
    id: 'render',
    order: 5,
    shortTitle: '配音合成出片',
    fullTitle: '第五步：配音字幕与一键合成成片',
    subtitle: '选配音色、安全区字幕样式与片尾引导卡，确认次数后合成视频',
    badge: '按段计次',
    badgeTone: 'primary',
  },
];

export const ADMIN_MODULE_META: readonly AdminModuleMeta[] = [
  {
    id: 'channels',
    label: 'API 模型配置',
    subtitle: '配置全局 6 类 AI 模型渠道，支持主流官方与中转预设、在线拉取模型、实时测通与熔断降级',
  },
  {
    id: 'users',
    label: '用户与次数管理',
    subtitle: '后台开户与视频生成次数分配，支持不限次、有效期管控与透明账本追踪',
  },
  {
    id: 'menus',
    label: '内置模板与菜单',
    subtitle: '可视化维护行业风格模板、点单芯片与 PromptCompiler 导演规范，修改即时热更新全站',
  },
  {
    id: 'branding',
    label: '网站与品牌配置',
    subtitle: '自定义网站名称、副标题、Logo 图标与全局主题色系，登录页与工作台实时生效',
  },
  {
    id: 'security',
    label: '安全与一键销毁',
    subtitle: '实时查看核心服务健康状态，支持双重口令校验的原子级数据清理与恢复出厂',
  },
];
