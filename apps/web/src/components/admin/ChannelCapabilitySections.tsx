// Capability-specific form sections for VIDEO specs and AUDIO TTS/voice-clone protocol fields.
import {
  ASPECT_RATIOS,
  type AspectRatio,
  type Channel,
  type ChannelCapability,
  type ChannelDriver,
} from '@yusan/shared';
import { Chip } from '../ui/Chip';
import { Switch } from '../ui/Switch';

export const CHANNEL_INPUT_CLASS =
  'w-full h-9 px-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

const DURATION_OPTIONS = [4, 5, 6, 8, 10, 12, 15] as const;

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
  audioProtocol: 'openai' | 'minimax';
  defaultVoice: string;
  ttsPath: string;
  clonePath: string;
}

export function toChannelFormState(channel: Channel | null): ChannelFormState {
  const meta = channel?.capabilitiesMeta;
  return {
    name: channel?.name ?? '',
    capability: channel?.capability ?? 'VIDEO',
    driver: channel?.driver ?? 'muse2api',
    baseUrl: channel?.baseUrl ?? '',
    apiKey: '',
    modelId: channel?.modelId ?? '',
    weight: channel?.weight ?? 100,
    maxConcurrency: channel?.maxConcurrency ?? 5,
    enabled: channel?.enabled ?? true,
    supportedAspectRatios: meta?.supportedAspectRatios?.length ? [...meta.supportedAspectRatios] : ['9:16', '16:9', '1:1'],
    supportedDurations: meta?.supportedDurations?.length ? [...meta.supportedDurations] : [5, 8, 10],
    supportsImageToVideo: meta?.supportsImageToVideo ?? true,
    audioProtocol: meta?.protocol === 'minimax' ? 'minimax' : 'openai',
    defaultVoice: meta?.defaultVoice ?? '',
    ttsPath: meta?.ttsPath ?? '',
    clonePath: meta?.clonePath ?? '',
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
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-text-secondary">支持图生视频 / 首帧参考</span>
        <Switch checked={form.supportsImageToVideo} onChange={(v) => onChange({ supportsImageToVideo: v })} />
      </div>
    </div>
  );
}

export function AudioCapabilityFields({ form, onChange }: { form: ChannelFormState; onChange: (p: Partial<ChannelFormState>) => void }) {
  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-3">
      <div className="text-xs font-semibold text-text-primary">音频合成与 AI 声音复刻协议配置</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-text-secondary">音频协议标准</span>
          <select value={form.audioProtocol} onChange={(e) => onChange({ audioProtocol: e.target.value === 'minimax' ? 'minimax' : 'openai' })} className={CHANNEL_INPUT_CLASS}>
            <option value="openai">OpenAI / CosyVoice / Fish 通用兼容</option>
            <option value="minimax">MiniMax 语音合成与复刻</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-text-secondary">默认音色 ID</span>
          <input value={form.defaultVoice} onChange={(e) => onChange({ defaultVoice: e.target.value })} maxLength={80} placeholder="例：alloy / male-qn-qingse" className={CHANNEL_INPUT_CLASS} />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-text-secondary">语音合成路径（选填）</span>
          <input value={form.ttsPath} onChange={(e) => onChange({ ttsPath: e.target.value })} maxLength={120} placeholder="默认 /audio/speech 或 /v1/t2a_v2" className={CHANNEL_INPUT_CLASS} />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-text-secondary">声音克隆路径（选填）</span>
          <input value={form.clonePath} onChange={(e) => onChange({ clonePath: e.target.value })} maxLength={120} placeholder="默认 /audio/voices/clone" className={CHANNEL_INPUT_CLASS} />
        </label>
      </div>
    </div>
  );
}
