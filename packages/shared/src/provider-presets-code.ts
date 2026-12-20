// Latest Dec 2026 official CODE_VIDEO presets for talking-head smart edit and code overlays.
import type { ProviderPreset } from './provider-presets-media.js';

export const CODE_VIDEO_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'code-anthropic-claude',
    capability: 'CODE_VIDEO',
    name: 'Anthropic (Claude Sonnet 5.5)',
    driver: 'anthropic-compat',
    baseUrl: 'https://api.anthropic.com/v1',
    modelId: 'claude-sonnet-5-5',
  },
  {
    id: 'code-google-gemini',
    capability: 'CODE_VIDEO',
    name: 'Google (Gemini 3.6 Flash · 音视频直解)',
    driver: 'gemini-compat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelId: 'gemini-3.6-flash',
  },
  {
    id: 'code-openai-gpt',
    capability: 'CODE_VIDEO',
    name: 'OpenAI (GPT-6.2 Sol)',
    driver: 'openai-compat',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-6.2-sol',
  },
  {
    id: 'code-deepseek-v4',
    capability: 'CODE_VIDEO',
    name: 'DeepSeek (V4.1 Flash)',
    driver: 'openai-compat',
    baseUrl: 'https://api.deepseek.com/v1',
    modelId: 'deepseek-flash',
  },
  {
    id: 'code-dashscope-qwen',
    capability: 'CODE_VIDEO',
    name: '阿里云百炼 (Qwen3.8-Max)',
    driver: 'openai-compat',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    modelId: 'qwen3.8-max',
  },
  {
    id: 'code-openrouter',
    capability: 'CODE_VIDEO',
    name: 'OpenRouter 聚合',
    driver: 'openai-compat',
    baseUrl: 'https://openrouter.ai/api/v1',
    modelId: 'anthropic/claude-sonnet-5-5',
  },
  {
    id: 'code-newapi',
    capability: 'CODE_VIDEO',
    name: 'NewAPI / OneAPI 中转站',
    driver: 'openai-compat',
    baseUrl: 'https://api.example.com/v1',
    modelId: 'claude-sonnet-5-5',
  },
];
