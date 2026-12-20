// Official AI protocol driver catalog, Dec 2026 VLM/LLM/media provider presets, and lookup helpers.
import type { ChannelCapability, ChannelDriver } from './enums.js';
import { CODE_VIDEO_PROVIDER_PRESETS } from './provider-presets-code.js';
import {
  AUDIO_PROVIDER_PRESETS,
  IMAGE_PROVIDER_PRESETS,
  VIDEO_PROVIDER_PRESETS,
  type ProviderPreset,
} from './provider-presets-media.js';

export type { ProviderPreset } from './provider-presets-media.js';

export interface ChannelDriverMeta {
  driver: ChannelDriver;
  label: string;
  capabilities: readonly ChannelCapability[];
  hiddenInUi?: boolean;
}

export const CHANNEL_DRIVER_CATALOG: readonly ChannelDriverMeta[] = [
  {
    driver: 'openai-compat',
    label: 'OpenAI 通用兼容（含 DeepSeek / 中转站 / 视频）',
    capabilities: ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'CODE_VIDEO'],
  },
  {
    driver: 'anthropic-compat',
    label: 'Anthropic Claude 原生（/v1/messages）',
    capabilities: ['VLM', 'LLM', 'CODE_VIDEO'],
  },
  {
    driver: 'gemini-compat',
    label: 'Google Gemini 原生（Gemini / Imagen / Veo）',
    capabilities: ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'CODE_VIDEO'],
  },
  {
    driver: 'dashscope-compat',
    label: '阿里云百炼 · 通义万相（DashScope）',
    capabilities: ['IMAGE', 'VIDEO'],
  },
  {
    driver: 'jimeng-compat',
    label: '字节即梦 · 火山方舟（Seedance）',
    capabilities: ['VIDEO'],
  },
  {
    driver: 'kling-compat',
    label: '快手可灵（Kling）',
    capabilities: ['VIDEO'],
  },
  {
    driver: 'minimax-compat',
    label: 'MiniMax 海螺（视频）',
    capabilities: ['VIDEO'],
  },
  {
    driver: 'vidu-compat',
    label: '生数 Vidu（多图/首尾帧）',
    capabilities: ['VIDEO'],
  },
  {
    driver: 'muse2api',
    label: '通用异步聚合网关（Muse2API）',
    capabilities: ['VLM', 'LLM', 'IMAGE', 'VIDEO'],
  },
  {
    driver: 'tts-compat',
    label: '语音合成与声音克隆（OpenAI / MiniMax / Fish）',
    capabilities: ['AUDIO'],
  },
  {
    driver: 'mock',
    label: '本地仿真驱动（仅测试）',
    capabilities: ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'AUDIO', 'CODE_VIDEO'],
    hiddenInUi: true,
  },
];

const VLM_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'vlm-openai-gpt',
    capability: 'VLM',
    name: 'OpenAI (GPT-6.2 Sol)',
    driver: 'openai-compat',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-6.2-sol',
  },
  {
    id: 'vlm-anthropic-claude',
    capability: 'VLM',
    name: 'Anthropic (Claude Sonnet 5.5)',
    driver: 'anthropic-compat',
    baseUrl: 'https://api.anthropic.com/v1',
    modelId: 'claude-sonnet-5-5',
  },
  {
    id: 'vlm-google-gemini',
    capability: 'VLM',
    name: 'Google (Gemini 3.6 Flash)',
    driver: 'gemini-compat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelId: 'gemini-3.6-flash',
  },
  {
    id: 'vlm-dashscope-qwen',
    capability: 'VLM',
    name: '阿里云百炼 (Qwen3-VL-Plus)',
    driver: 'openai-compat',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    modelId: 'qwen3-vl-plus',
  },
  {
    id: 'vlm-volces-doubao',
    capability: 'VLM',
    name: '火山方舟 (Doubao Seed 2.1 Pro)',
    driver: 'openai-compat',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    modelId: 'doubao-seed-2-1-pro-260915',
  },
  {
    id: 'vlm-zhipu-glm',
    capability: 'VLM',
    name: '智谱 AI (GLM-5.4)',
    driver: 'openai-compat',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    modelId: 'glm-5.4',
  },
  {
    id: 'vlm-openrouter',
    capability: 'VLM',
    name: 'OpenRouter 聚合',
    driver: 'openai-compat',
    baseUrl: 'https://openrouter.ai/api/v1',
    modelId: 'anthropic/claude-sonnet-5-5',
  },
  {
    id: 'vlm-newapi',
    capability: 'VLM',
    name: 'NewAPI / OneAPI 中转站',
    driver: 'openai-compat',
    baseUrl: 'https://api.example.com/v1',
    modelId: 'gpt-6.2-sol',
  },
];

const LLM_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'llm-openai-gpt',
    capability: 'LLM',
    name: 'OpenAI (GPT-6.2 Sol)',
    driver: 'openai-compat',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-6.2-sol',
  },
  {
    id: 'llm-anthropic-claude',
    capability: 'LLM',
    name: 'Anthropic (Claude Sonnet 5.5)',
    driver: 'anthropic-compat',
    baseUrl: 'https://api.anthropic.com/v1',
    modelId: 'claude-sonnet-5-5',
  },
  {
    id: 'llm-google-gemini',
    capability: 'LLM',
    name: 'Google (Gemini 3.6 Flash)',
    driver: 'gemini-compat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelId: 'gemini-3.6-flash',
  },
  {
    id: 'llm-deepseek-v4',
    capability: 'LLM',
    name: 'DeepSeek (V4.1 Flash)',
    driver: 'openai-compat',
    baseUrl: 'https://api.deepseek.com/v1',
    modelId: 'deepseek-flash',
  },
  {
    id: 'llm-dashscope-qwen',
    capability: 'LLM',
    name: '阿里云百炼 (Qwen3.8-Max)',
    driver: 'openai-compat',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    modelId: 'qwen3.8-max',
  },
  {
    id: 'llm-volces-doubao',
    capability: 'LLM',
    name: '火山方舟 (Doubao Seed 2.1)',
    driver: 'openai-compat',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    modelId: 'doubao-seed-2-1-pro-260915',
  },
  {
    id: 'llm-zhipu-glm',
    capability: 'LLM',
    name: '智谱 AI (GLM-5.4)',
    driver: 'openai-compat',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    modelId: 'glm-5.4',
  },
  {
    id: 'llm-siliconflow',
    capability: 'LLM',
    name: '硅基流动 (SiliconFlow)',
    driver: 'openai-compat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    modelId: 'deepseek-ai/DeepSeek-V4',
  },
  {
    id: 'llm-openrouter',
    capability: 'LLM',
    name: 'OpenRouter 聚合',
    driver: 'openai-compat',
    baseUrl: 'https://openrouter.ai/api/v1',
    modelId: 'anthropic/claude-sonnet-5-5',
  },
  {
    id: 'llm-newapi',
    capability: 'LLM',
    name: 'NewAPI / OneAPI 中转站',
    driver: 'openai-compat',
    baseUrl: 'https://api.example.com/v1',
    modelId: 'claude-sonnet-5-5',
  },
];

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  ...VLM_PROVIDER_PRESETS,
  ...LLM_PROVIDER_PRESETS,
  ...IMAGE_PROVIDER_PRESETS,
  ...VIDEO_PROVIDER_PRESETS,
  ...AUDIO_PROVIDER_PRESETS,
  ...CODE_VIDEO_PROVIDER_PRESETS,
];

const DRIVER_LABEL_MAP = new Map<ChannelDriver, string>(
  CHANNEL_DRIVER_CATALOG.map((item) => [item.driver, item.label]),
);

export function getDriversForCapability(
  capability: ChannelCapability,
  includeHidden = false,
): ChannelDriverMeta[] {
  return CHANNEL_DRIVER_CATALOG.filter(
    (item) => item.capabilities.includes(capability) && (includeHidden || !item.hiddenInUi),
  );
}

export function getPresetsForCapability(capability: ChannelCapability): ProviderPreset[] {
  return PROVIDER_PRESETS.filter((preset) => preset.capability === capability);
}

export function getChannelDriverLabel(driver: ChannelDriver): string {
  return DRIVER_LABEL_MAP.get(driver) ?? driver;
}
