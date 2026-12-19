// Latest Dec 2026 official IMAGE, VIDEO, and AUDIO AI provider presets shared across API and Admin UI.
import type { ChannelCapability, ChannelDriver } from './enums.js';
import type { ChannelCapabilitiesMeta } from './schemas/channel.js';

export interface ProviderPreset {
  id: string;
  capability: ChannelCapability;
  name: string;
  driver: ChannelDriver;
  baseUrl: string;
  modelId: string;
  capabilitiesMeta?: Partial<ChannelCapabilitiesMeta>;
}

export const IMAGE_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'img-google-nano-banana',
    capability: 'IMAGE',
    name: 'Google Nano Banana 2.1',
    driver: 'gemini-compat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelId: 'gemini-nano-banana-2.1',
  },
  {
    id: 'img-openai-gpt-image',
    capability: 'IMAGE',
    name: 'OpenAI (GPT Image 2.6)',
    driver: 'openai-compat',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-image-2.6-sunburst',
  },
  {
    id: 'img-dashscope-wan',
    capability: 'IMAGE',
    name: '阿里云百炼 (Wan2.6 生图)',
    driver: 'dashscope-compat',
    baseUrl: 'https://dashscope.aliyuncs.com',
    modelId: 'wan2.6-t2i',
  },
  {
    id: 'img-volces-seedream',
    capability: 'IMAGE',
    name: '火山方舟 (即梦 Seedream 5.5)',
    driver: 'openai-compat',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    modelId: 'doubao-seedream-5.5',
  },
  {
    id: 'img-siliconflow-flux',
    capability: 'IMAGE',
    name: '硅基流动 (FLUX)',
    driver: 'openai-compat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    modelId: 'black-forest-labs/FLUX.1-dev',
  },
  {
    id: 'img-newapi-relay',
    capability: 'IMAGE',
    name: 'NewAPI / 通用中转生图',
    driver: 'openai-compat',
    baseUrl: 'https://api.example.com/v1',
    modelId: 'gpt-image-2.6-flare',
  },
];

export const VIDEO_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'vid-jimeng-seedance',
    capability: 'VIDEO',
    name: '字节即梦 (Seedance 2.6)',
    driver: 'jimeng-compat',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    modelId: 'doubao-seedance-2.6',
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16', '16:9', '1:1', '3:4', '4:3'],
      supportedDurations: [5, 8, 10],
      supportsImageToVideo: true,
      supportsFirstLastFrame: true,
    },
  },
  {
    id: 'vid-kling-v3',
    capability: 'VIDEO',
    name: '快手可灵 (Kling v3 Pro)',
    driver: 'kling-compat',
    baseUrl: 'https://api.klingai.com',
    modelId: 'kling-v3-pro',
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16', '16:9', '1:1'],
      supportedDurations: [5, 10],
      supportsImageToVideo: true,
      supportsFirstLastFrame: true,
    },
  },
  {
    id: 'vid-dashscope-wan',
    capability: 'VIDEO',
    name: '阿里云百炼 (Wan2.6 图生视频)',
    driver: 'dashscope-compat',
    baseUrl: 'https://dashscope.aliyuncs.com',
    modelId: 'wan2.6-i2v',
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16', '16:9', '1:1'],
      supportedDurations: [5, 10],
      supportsImageToVideo: true,
      supportsFirstLastFrame: true,
    },
  },
  {
    id: 'vid-google-veo',
    capability: 'VIDEO',
    name: 'Google Veo 3.1',
    driver: 'gemini-compat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelId: 'veo-3.1-generate-preview',
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16', '16:9'],
      supportedDurations: [5, 8],
      supportsImageToVideo: true,
      supportsFirstLastFrame: true,
    },
  },
  {
    id: 'vid-minimax-hailuo',
    capability: 'VIDEO',
    name: 'MiniMax 海螺 2.3',
    driver: 'minimax-compat',
    baseUrl: 'https://api.minimaxi.com',
    modelId: 'MiniMax-Hailuo-2.3',
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16', '16:9', '1:1'],
      supportedDurations: [6, 10],
      supportsImageToVideo: true,
      supportsFirstLastFrame: true,
    },
  },
  {
    id: 'vid-vidu-q3',
    capability: 'VIDEO',
    name: '生数 Vidu Q3 Pro',
    driver: 'vidu-compat',
    baseUrl: 'https://api.vidu.cn',
    modelId: 'viduq3-pro',
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16', '16:9', '1:1'],
      supportedDurations: [4, 5, 8],
      supportsImageToVideo: true,
      supportsFirstLastFrame: true,
    },
  },
  {
    id: 'vid-openai-sora',
    capability: 'VIDEO',
    name: 'OpenAI / NewAPI 通用视频',
    driver: 'openai-compat',
    baseUrl: 'https://api.example.com/v1',
    modelId: 'sora-2',
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16', '16:9', '1:1'],
      supportedDurations: [5, 10, 15],
      supportsImageToVideo: true,
      supportsFirstLastFrame: false,
    },
  },
  {
    id: 'vid-muse2api',
    capability: 'VIDEO',
    name: 'Muse2API 聚合网关',
    driver: 'muse2api',
    baseUrl: 'https://api.example.com/v1',
    modelId: 'video-default',
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16', '16:9', '1:1'],
      supportedDurations: [5, 8, 10],
      supportsImageToVideo: true,
      supportsFirstLastFrame: true,
    },
  },
];

export const AUDIO_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'aud-minimax-speech',
    capability: 'AUDIO',
    name: 'MiniMax (Speech 2.8 HD + 克隆)',
    driver: 'tts-compat',
    baseUrl: 'https://api.minimaxi.com',
    modelId: 'speech-2.8-hd',
    capabilitiesMeta: {
      protocol: 'minimax',
      defaultVoice: 'male-qn-qingse',
    },
  },
  {
    id: 'aud-fish-s3',
    capability: 'AUDIO',
    name: 'Fish Audio (S3 Pro + 克隆)',
    driver: 'tts-compat',
    baseUrl: 'https://api.fish.audio',
    modelId: 's3-pro',
    capabilitiesMeta: {
      protocol: 'fish',
      ttsPath: '/v1/tts',
      clonePath: '/model',
    },
  },
  {
    id: 'aud-openai-tts',
    capability: 'AUDIO',
    name: 'OpenAI (GPT-4o Mini TTS)',
    driver: 'tts-compat',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-4o-mini-tts',
    capabilitiesMeta: {
      protocol: 'openai',
      defaultVoice: 'alloy',
    },
  },
  {
    id: 'aud-siliconflow-cosyvoice',
    capability: 'AUDIO',
    name: '硅基流动 (CosyVoice2)',
    driver: 'tts-compat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    modelId: 'FunAudioLLM/CosyVoice2-0.5B',
    capabilitiesMeta: {
      protocol: 'openai',
      defaultVoice: 'FunAudioLLM/CosyVoice2-0.5B:alex',
    },
  },
];
