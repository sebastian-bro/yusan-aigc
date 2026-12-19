// Deterministic offline mock driver for local development and automated unit testing.
import { createHash } from 'node:crypto';
import type {
  AudioFormat,
  AudioSynthesizeRequest,
  AudioSynthesizeResult,
  ChannelConfig,
  DriverConnectivityResult,
  DriverModelListResult,
  ImageGenerateRequest,
  ImageGenerateResult,
  LlmCompleteRequest,
  LlmCompleteResult,
  VideoPollRequest,
  VideoPollResult,
  VideoSubmitRequest,
  VideoSubmitResult,
  VlmAnalyzeRequest,
  VlmAnalyzeResult,
  VoiceCloneRequest,
  VoiceCloneResult,
} from '../types.js';
import { readExtraNumber } from './parsers.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

const MOCK_MEDIA_ORIGIN = 'https://mock.yusan.local/media';
const pollAttemptCounter = new Map<string, number>();

function digestShort(seed: string): string {
  return createHash('sha256').update(seed).digest('hex').slice(0, 12);
}

async function simulateLatency(
  channel: ChannelConfig,
  options?: DriverExecutionOptions,
): Promise<void> {
  const delayMs = readExtraNumber(channel, 'latencyMs') ?? 0;
  if (delayMs <= 0) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, delayMs);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error('Mock request aborted'));
    };
    if (options?.signal !== undefined) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

async function mockAnalyzeImage(
  channel: ChannelConfig,
  request: VlmAnalyzeRequest,
  options?: DriverExecutionOptions,
): Promise<VlmAnalyzeResult> {
  await simulateLatency(channel, options);
  const seed = `${request.prompt}|${request.imageUrl ?? request.imageBase64?.slice(0, 32) ?? ''}`;
  const isFood = /餐|食|奶茶|火锅|咖啡|甜品|烧烤/.test(seed);
  const tags = isFood
    ? {
        category: '本地美食探店',
        subjects: ['热气腾腾招牌菜', '特写夹菜动作', '门店暖光吧台'],
        colors: ['暖琥珀色', '焦糖金', '高级深木色'],
        scene: '精品餐饮门店实拍',
        mood: '烟火气十足且垂涎欲滴',
        sellingPoints: ['现做现卖', '真材实料拉丝感', '同城高复购招牌'],
        composition: '黄金三分特写构图，背景浅景深虚化',
      }
    : {
        category: '实体门店好物',
        subjects: ['核心主推爆品', '细节质感特写', '真实使用场景'],
        colors: ['质感暖白', '朱砂红点缀', '低饱和深灰'],
        scene: '高颜值实体空间实景',
        mood: '清爽高级且具转化张力',
        sellingPoints: ['细节做工扎实', '上手即出片', '限时到店福利'],
        composition: '中心聚焦主体，前景自然纵深引导',
      };
  const summary = `识别为${tags.category}素材，主体突出${tags.subjects[0] ?? '核心卖点'}，适合快节奏转化短视频开场。`;
  return {
    tags,
    summary,
    rawContent: JSON.stringify({ ...tags, summary }),
    usage: { promptTokens: 240, completionTokens: 168, totalTokens: 408 },
  };
}

async function mockCompleteLlm(
  channel: ChannelConfig,
  request: LlmCompleteRequest,
  options?: DriverExecutionOptions,
): Promise<LlmCompleteResult> {
  await simulateLatency(channel, options);
  const userText = request.messages.map((m) => m.content).join('\n');
  const scriptObj: Record<string, unknown> = {
    title: '3秒黄金钩子门店引流爆款分镜',
    hook: '别再刷了，这家宝藏门店的新品质感直接拉满！',
    shots: [
      {
        index: 1,
        durationSeconds: 3,
        camera: '急速推进特写',
        visual: '高清近景展现核心爆品质感与光影层次',
        voiceover: '同城刷到这条先别划走，看看这份真实质感！',
      },
      {
        index: 2,
        durationSeconds: 4,
        camera: '环绕慢镜微距',
        visual: '展示使用细节与核心卖点特写，节奏明快',
        voiceover: '细节经得起放大看，品质和性价比全都在线。',
      },
      {
        index: 3,
        durationSeconds: 3,
        camera: '微拉全景定格',
        visual: '呈现门店氛围与限时福利引导字幕',
        voiceover: '点击左下角预约到店，限时福利先到先得！',
      },
    ],
    inputDigest: digestShort(userText),
  };
  const content =
    request.responseFormat === 'json'
      ? JSON.stringify(scriptObj)
      : `【分镜标题】${String(scriptObj.title)}\n【黄金开场】${String(scriptObj.hook)}\n【镜头1】急速推进特写展示核心产品卖点。\n【镜头2】微距环绕强化质感与真实体验。\n【镜头3】全景定格引导到店核销转化。`;
  return {
    content,
    parsedJson: request.responseFormat === 'json' ? scriptObj : undefined,
    usage: { promptTokens: 310, completionTokens: 220, totalTokens: 530 },
  };
}

async function mockGenerateImage(
  channel: ChannelConfig,
  request: ImageGenerateRequest,
  options?: DriverExecutionOptions,
): Promise<ImageGenerateResult> {
  await simulateLatency(channel, options);
  const count = Math.max(1, Math.min(4, request.count ?? 1));
  const refList = (request.referenceImageUrls ?? []).join(',');
  const isEdit =
    request.referenceImageUrl !== undefined ||
    request.maskImageUrl !== undefined ||
    refList.length > 0;
  const seed = `${channel.model}|${request.prompt}|${request.aspectRatio ?? '9:16'}|${request.referenceImageUrl ?? ''}|${refList}|${request.maskImageUrl ?? ''}`;
  const baseHash = digestShort(seed);
  const prefix = isEdit ? 'edit-' : '';
  const images = Array.from({ length: count }, (_, idx) => ({
    url: `${MOCK_MEDIA_ORIGIN}/images/${prefix}${baseHash}-${idx + 1}.png`,
    mimeType: 'image/png',
    revisedPrompt: request.prompt,
  }));
  return { images, taskId: `mock-img-${prefix}${baseHash}` };
}

async function mockSubmitVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  await simulateLatency(channel, options);
  const refList = (request.referenceImageUrls ?? []).join(',');
  const hash = digestShort(
    `${channel.model}|${request.prompt}|${request.imageUrl ?? ''}|${request.endImageUrl ?? ''}|${refList}|${request.aspectRatio ?? '9:16'}`,
  );
  const taskId = `mock-vid-${hash}`;
  pollAttemptCounter.set(taskId, 0);
  return {
    taskId,
    status: 'QUEUED',
    rawStatus: 'queued',
  };
}

async function mockPollVideo(
  channel: ChannelConfig,
  request: VideoPollRequest,
  options?: DriverExecutionOptions,
): Promise<VideoPollResult> {
  await simulateLatency(channel, options);
  const requiredPolls = Math.max(1, readExtraNumber(channel, 'pollSteps') ?? 1);
  const current = (pollAttemptCounter.get(request.taskId) ?? 0) + 1;
  pollAttemptCounter.set(request.taskId, current);
  if (current < requiredPolls) {
    return {
      taskId: request.taskId,
      status: 'PROCESSING',
      progress: Math.min(90, Math.round((current / requiredPolls) * 100)),
      rawStatus: 'processing',
    };
  }
  const slug = digestShort(request.taskId);
  return {
    taskId: request.taskId,
    status: 'SUCCEEDED',
    progress: 100,
    videoUrl: `${MOCK_MEDIA_ORIGIN}/videos/${slug}.mp4`,
    coverUrl: `${MOCK_MEDIA_ORIGIN}/covers/${slug}.jpg`,
    durationSeconds: 5,
    rawStatus: 'succeeded',
  };
}

async function mockSynthesizeAudio(
  channel: ChannelConfig,
  request: AudioSynthesizeRequest,
  options?: DriverExecutionOptions,
): Promise<AudioSynthesizeResult> {
  await simulateLatency(channel, options);
  const format: AudioFormat = request.format ?? 'mp3';
  const slug = digestShort(`${request.text}|${request.voice ?? 'default'}|${format}`);
  const payload = Buffer.from(`MOCK_AUDIO_${slug}`, 'utf8').toString('base64');
  return {
    audioUrl: `${MOCK_MEDIA_ORIGIN}/audio/${slug}.${format}`,
    audioBase64: payload,
    format,
    durationMs: Math.max(1200, request.text.length * 180),
    mimeType: format === 'wav' ? 'audio/wav' : 'audio/mpeg',
  };
}

function buildMockPreviewWav(hashHex: string): Buffer {
  const sampleRate = 16_000;
  const numSamples = 8_000;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  const baseFreq = 320 + (Number.parseInt(hashHex.slice(0, 2), 16) % 160);
  for (let i = 0; i < numSamples; i += 1) {
    const fade = Math.min(1, i / 400, (numSamples - 1 - i) / 400);
    const sample = Math.round(Math.sin((2 * Math.PI * baseFreq * i) / sampleRate) * 6000 * fade);
    buffer.writeInt16LE(sample, 44 + i * 2);
  }
  return buffer;
}

async function mockCloneVoice(
  channel: ChannelConfig,
  request: VoiceCloneRequest,
  options?: DriverExecutionOptions,
): Promise<VoiceCloneResult> {
  await simulateLatency(channel, options);
  const hash8 = createHash('sha256').update(request.voiceName).update('|').update(request.fileName).update(request.audioBuffer).digest('hex').slice(0, 8);
  const wavBuffer = buildMockPreviewWav(hash8);
  return { providerVoiceId: `mock_voice_${hash8}`, previewAudioBase64: wavBuffer.toString('base64'), previewMimeType: 'audio/wav' };
}

export const mockDriver: ChannelDriverAdapter = {
  id: 'mock',
  supportedCapabilities: ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'AUDIO'],
  vlm: { analyzeImage: mockAnalyzeImage },
  llm: { complete: mockCompleteLlm },
  image: { generateImage: mockGenerateImage },
  video: { submitVideo: mockSubmitVideo, pollVideo: mockPollVideo },
  audio: { synthesizeAudio: mockSynthesizeAudio, cloneVoice: mockCloneVoice },
  async checkConnectivity(channel, options): Promise<DriverConnectivityResult> {
    const startedAt = Date.now();
    await simulateLatency(channel, options);
    return { ok: true, latencyMs: Date.now() - startedAt, statusCode: 200, model: channel.model, message: '模拟渠道连接正常' };
  },
  async listModels(channel, options): Promise<DriverModelListResult> {
    const startedAt = Date.now();
    await simulateLatency(channel, options);
    const cap = channel.capability.toLowerCase();
    const id = channel.model || `mock-${cap}-v1`;
    const alt = `mock-${cap}-pro`;
    const models = id === alt ? [{ id, label: `${id} (仿真)` }] : [{ id, label: `${id} (仿真)` }, { id: alt, label: '仿真 Pro' }];
    return { ok: true, supported: true, models, latencyMs: Date.now() - startedAt, statusCode: 200, message: `已拉取 ${models.length} 个可用模型` };
  },
};
