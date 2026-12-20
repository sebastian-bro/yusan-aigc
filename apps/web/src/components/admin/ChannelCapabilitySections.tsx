// Capability-specific form state, preset mapping, VIDEO specs with first/last frame, and AUDIO protocol fields.
import {
  ASPECT_RATIOS,
  getDriversForCapability,
  type AspectRatio,
  type AuthHeaderMode,
  type Channel,
  type ChannelCapabilitiesMeta,
  type ChannelCapability,
  type ChannelDriver,
  type ProviderPreset,
} from '@yusan/shared';
import { Chip } from '../ui/Chip';
import { Switch } from '../ui/Switch';

export const CHANNEL_INPUT_CLASS =
  'w-full h-9 px-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

const DURATION_OPTIONS = [4, 5, 6, 8, 10, 12, 15] as const;

export type AudioProtocol = 'openai' | 'minimax' | 'fish';

export function defaultDriverForCapability(capability: ChannelCapability): ChannelDriver {
  return getDriversForCapability(capability)[0]?.driver ?? 'openai-compat';
}

function resolveAudioProtocol(value: unknown): AudioProtocol {
  if (value === 'minimax' || value === 'fish') return value;
  return 'openai';
}

export interface ChannelFormState {
  name: string;
  capability: ChannelCapability;
  driver: ChannelDriver;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  weight: number;
  maxConcurrency: number;
  enabled: boolean;
  supportedAspectRatios: AspectRatio[];
  supportedDurations: number[];
  supportsImageToVideo: boolean;
  supportsFirstLastFrame: boolean;
  audioProtocol: AudioProtocol;
  defaultVoice: string;
  ttsPath: string;
  clonePath: string;
  uploadPath: string;
  authHeaderMode: AuthHeaderMode | '';
  anthropicVersion: string;
  chatPath: string;
  imagePath: string;
  submitPath: string;
  pollPath: string;
  healthPath: string;
}

export function toChannelFormState(channel: Channel | null, defaultCapability: ChannelCapability = 'VIDEO'): ChannelFormState {
  const meta = channel?.capabilitiesMeta;
  const capability: ChannelCapability = channel?.capability ?? defaultCapability;
  return {
    name: channel?.name ?? '',
    capability,
    driver: channel?.driver ?? defaultDriverForCapability(capability),
    baseUrl: channel?.baseUrl ?? '',
    apiKey: '',
    modelId: channel?.modelId ?? '',
    weight: channel?.weight ?? 100,
    maxConcurrency: channel?.maxConcurrency ?? 5,
    enabled: channel?.enabled ?? true,
    supportedAspectRatios: meta?.supportedAspectRatios?.length ? [...meta.supportedAspectRatios] : ['9:16', '16:9', '1:1'],
    supportedDurations: meta?.supportedDurations?.length ? [...meta.supportedDurations] : [5, 8, 10],
    supportsImageToVideo: meta?.supportsImageToVideo ?? true,
    supportsFirstLastFrame: meta?.supportsFirstLastFrame ?? false,
    audioProtocol: resolveAudioProtocol(meta?.protocol),
    defaultVoice: meta?.defaultVoice ?? '',
    ttsPath: meta?.ttsPath ?? '',
    clonePath: meta?.clonePath ?? '',
    uploadPath: meta?.uploadPath ?? '',
    authHeaderMode: meta?.authHeaderMode ?? '',
    anthropicVersion: meta?.anthropicVersion ?? '',
    chatPath: meta?.chatPath ?? '',
    imagePath: meta?.imagePath ?? '',
    submitPath: meta?.submitPath ?? '',
    pollPath: meta?.pollPath ?? '',
    healthPath: meta?.healthPath ?? '',
  };
}

export function resetFormForCapability(prev: ChannelFormState, nextCap: ChannelCapability): ChannelFormState {
  return {
    ...toChannelFormState(null, nextCap),
    apiKey: prev.apiKey,
    weight: prev.weight,
    maxConcurrency: prev.maxConcurrency,
    enabled: prev.enabled,
  };
}

export function applyPresetToForm(preset: ProviderPreset): Partial<ChannelFormState> {
  const meta = preset.capabilitiesMeta;
  return {
    name: preset.name,
    driver: preset.driver,
    baseUrl: preset.baseUrl,
    modelId: preset.modelId,
    supportedAspectRatios: meta?.supportedAspectRatios?.length ? [...meta.supportedAspectRatios] : ['9:16', '16:9', '1:1'],
    supportedDurations: meta?.supportedDurations?.length ? [...meta.supportedDurations] : [5, 8, 10],
    supportsImageToVideo: meta?.supportsImageToVideo ?? true,
    supportsFirstLastFrame: meta?.supportsFirstLastFrame ?? false,
    audioProtocol: resolveAudioProtocol(meta?.protocol),
    defaultVoice: meta?.defaultVoice ?? '',
    ttsPath: meta?.ttsPath ?? '',
    clonePath: meta?.clonePath ?? '',
    uploadPath: meta?.uploadPath ?? '',
    authHeaderMode: meta?.authHeaderMode ?? '',
    anthropicVersion: meta?.anthropicVersion ?? '',
    chatPath: meta?.chatPath ?? '',
    imagePath: meta?.imagePath ?? '',
    submitPath: meta?.submitPath ?? '',
    pollPath: meta?.pollPath ?? '',
    healthPath: meta?.healthPath ?? '',
  };
}

export function buildCapabilitiesMeta(form: ChannelFormState): ChannelCapabilitiesMeta {
  const t = (v: string) => v.trim();
  const isChatCap = form.capability === 'VLM' || form.capability === 'LLM' || form.capability === 'CODE_VIDEO';
  const audioMeta =
    form.capability === 'AUDIO'
      ? {
          protocol: form.audioProtocol,
          ...(t(form.defaultVoice) ? { defaultVoice: t(form.defaultVoice) } : {}),
          ...(t(form.ttsPath) ? { ttsPath: t(form.ttsPath) } : {}),
          ...(t(form.clonePath) ? { clonePath: t(form.clonePath) } : {}),
          ...(form.audioProtocol === 'minimax' && t(form.uploadPath) ? { uploadPath: t(form.uploadPath) } : {}),
        }
      : {};
  return {
    supportedAspectRatios: form.supportedAspectRatios,
    supportedDurations: form.supportedDurations,
    supportsImageToVideo: form.supportsImageToVideo,
    supportsFirstLastFrame: form.supportsFirstLastFrame,
    ...(form.authHeaderMode ? { authHeaderMode: form.authHeaderMode } : {}),
    ...(form.driver === 'anthropic-compat' && t(form.anthropicVersion) ? { anthropicVersion: t(form.anthropicVersion) } : {}),
    ...(isChatCap && t(form.chatPath) ? { chatPath: t(form.chatPath) } : {}),
    ...(form.capability === 'IMAGE' && t(form.imagePath) ? { imagePath: t(form.imagePath) } : {}),
    ...(form.capability === 'VIDEO' && t(form.submitPath) ? { submitPath: t(form.submitPath) } : {}),
    ...(form.capability === 'VIDEO' && t(form.pollPath) ? { pollPath: t(form.pollPath) } : {}),
    ...(t(form.healthPath) ? { healthPath: t(form.healthPath) } : {}),
    ...audioMeta,
  };
}

export function VideoCapabilityChips({ form, onChange }: { form: ChannelFormState; onChange: (p: Partial<ChannelFormState>) => void }) {
  const toggleRatio = (r: AspectRatio) => {
    const exists = form.supportedAspectRatios.includes(r);
    if (exists && form.supportedAspectRatios.length <= 1) return;
    onChange({ supportedAspectRatios: exists ? form.supportedAspectRatios.filter((x) => x !== r) : [...form.supportedAspectRatios, r] });
  };
  const toggleDuration = (sec: number) => {
    const exists = form.supportedDurations.includes(sec);
    if (exists && form.supportedDurations.length <= 1) return;
    onChange({ supportedDurations: exists ? form.supportedDurations.filter((x) => x !== sec) : [...form.supportedDurations, sec].sort((a, b) => a - b) });
  };

  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-3">
      <div className="text-xs font-semibold text-text-primary">视频模型真实支持规格（直接驱动创作台可选芯片）</div>
      <div className="space-y-1.5">
        <span className="text-[11px] text-text-secondary">支持画幅比例（至少选 1 项）</span>
        <div className="flex flex-wrap gap-1.5">
          {ASPECT_RATIOS.map((ratio) => (
            <Chip key={ratio} selected={form.supportedAspectRatios.includes(ratio)} onClick={() => toggleRatio(ratio)}>{ratio}</Chip>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <span className="text-[11px] text-text-secondary">支持单段时长（至少选 1 项）</span>
        <div className="flex flex-wrap gap-1.5">
          {DURATION_OPTIONS.map((sec) => (
            <Chip key={sec} selected={form.supportedDurations.includes(sec)} onClick={() => toggleDuration(sec)}>{sec}s</Chip>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between pt-1 gap-2">
        <span className="text-xs text-text-secondary">支持图生视频 / 首帧参考</span>
        <Switch checked={form.supportsImageToVideo} onChange={(v) => onChange({ supportsImageToVideo: v })} ariaLabel="支持图生视频或首帧参考" />
      </div>
      <div className="flex items-center justify-between pt-1 gap-2 border-t border-border-subtle">
        <span className="text-xs text-text-secondary">支持首尾帧衔接（First + Last Frame）</span>
        <Switch checked={form.supportsFirstLastFrame} onChange={(v) => onChange({ supportsFirstLastFrame: v })} ariaLabel="支持首尾帧衔接" />
      </div>
    </div>
  );
}

const AUDIO_PLACEHOLDERS: Readonly<Record<AudioProtocol, { voice: string; tts: string; clone: string }>> = {
  openai: { voice: '例：alloy', tts: '默认 /audio/speech', clone: '默认 /audio/voices/clone' },
  minimax: { voice: '例：male-qn-qingse', tts: '默认 /v1/t2a_v2', clone: '默认 /v1/voice_clone' },
  fish: { voice: '例：reference_id（可选）', tts: '默认 /v1/tts', clone: '默认 /model' },
};

export function AudioCapabilityFields({ form, onChange }: { form: ChannelFormState; onChange: (p: Partial<ChannelFormState>) => void }) {
  const isMiniMax = form.audioProtocol === 'minimax';
  const ph = AUDIO_PLACEHOLDERS[form.audioProtocol];
  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-3">
      <div className="text-xs font-semibold text-text-primary">音频合成与 AI 声音复刻协议配置</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-text-secondary">音频协议标准</span>
          <select value={form.audioProtocol} onChange={(e) => onChange({ audioProtocol: resolveAudioProtocol(e.target.value) })} className={CHANNEL_INPUT_CLASS}>
            <option value="openai">OpenAI / CosyVoice 通用兼容</option>
            <option value="minimax">MiniMax 语音合成与复刻</option>
            <option value="fish">Fish Audio 语音合成与声音克隆</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-text-secondary">默认音色 ID</span>
          <input value={form.defaultVoice} onChange={(e) => onChange({ defaultVoice: e.target.value })} maxLength={80} placeholder={ph.voice} className={CHANNEL_INPUT_CLASS} />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-text-secondary">语音合成路径（选填）</span>
          <input value={form.ttsPath} onChange={(e) => onChange({ ttsPath: e.target.value })} maxLength={120} placeholder={ph.tts} className={CHANNEL_INPUT_CLASS} />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-text-secondary">声音克隆路径（选填）</span>
          <input value={form.clonePath} onChange={(e) => onChange({ clonePath: e.target.value })} maxLength={120} placeholder={ph.clone} className={CHANNEL_INPUT_CLASS} />
        </label>
        {isMiniMax && (
          <label className="block space-y-1 sm:col-span-2">
            <span className="text-[11px] font-medium text-text-secondary">样本上传路径（选填）</span>
            <input value={form.uploadPath} onChange={(e) => onChange({ uploadPath: e.target.value })} maxLength={120} placeholder="默认 /v1/files/upload" className={CHANNEL_INPUT_CLASS} />
          </label>
        )}
      </div>
    </div>
  );
}
