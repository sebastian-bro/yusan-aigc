// Slide-over drawer for global 5-capability channels with dynamic VIDEO ratio/duration capability chips.
import {
  ASPECT_RATIOS,
  type AspectRatio,
  type Channel,
  type ChannelCapability,
  type ChannelDriver,
  type CreateChannelInput,
  type TestChannelConnectivityResult,
  type UpdateChannelInput,
} from '@yusan/shared';
import { Lock, PlugZap, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Drawer } from '../ui/Drawer';
import { Switch } from '../ui/Switch';

const INPUT_CLASS =
  'w-full h-9 px-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

const DURATION_OPTIONS = [4, 5, 6, 8, 10, 12, 15] as const;

export interface ChannelConfigDrawerProps {
  open: boolean;
  channel: Channel | null;
  saving: boolean;
  testing: boolean;
  testResult: TestChannelConnectivityResult | null;
  onClose: () => void;
  onCreate: (input: CreateChannelInput) => Promise<void>;
  onUpdate: (id: string, input: UpdateChannelInput) => Promise<void>;
  onTest: (id: string) => void;
}

interface ChannelFormState {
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
}

function toFormState(channel: Channel | null): ChannelFormState {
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
  };
}

function ChannelTopFields({ form, isEditing, onChange }: { form: ChannelFormState; isEditing: boolean; onChange: (p: Partial<ChannelFormState>) => void }) {
  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">渠道显示名称</span>
        <input value={form.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="例如：可灵视频主池" className={INPUT_CLASS} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">模型能力分类</span>
          <select disabled={isEditing} value={form.capability} onChange={(e) => onChange({ capability: e.target.value as ChannelCapability })} className={INPUT_CLASS}>
            <option value="VLM">AI 识图 (VLM)</option>
            <option value="LLM">AI 文案 (LLM)</option>
            <option value="IMAGE">AI 图片 (IMAGE)</option>
            <option value="VIDEO">AI 视频 (VIDEO)</option>
            <option value="AUDIO">AI 音频 (AUDIO)</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">协议驱动</span>
          <select value={form.driver} onChange={(e) => onChange({ driver: e.target.value as ChannelDriver })} className={INPUT_CLASS}>
            <option value="openai-compat">openai-compat</option>
            <option value="muse2api">muse2api</option>
            <option value="kling-compat">kling-compat</option>
            <option value="jimeng-compat">jimeng-compat</option>
            <option value="tts-compat">tts-compat</option>
            <option value="mock">mock (仿真)</option>
          </select>
        </label>
      </div>
    </div>
  );
}

function VideoCapabilityChips({ form, onChange }: { form: ChannelFormState; onChange: (p: Partial<ChannelFormState>) => void }) {
  const toggleRatio = (r: AspectRatio) => {
    const exists = form.supportedAspectRatios.includes(r);
    if (exists && form.supportedAspectRatios.length <= 1) return;
    const next = exists ? form.supportedAspectRatios.filter((x) => x !== r) : [...form.supportedAspectRatios, r];
    onChange({ supportedAspectRatios: next });
  };
  const toggleDuration = (sec: number) => {
    const exists = form.supportedDurations.includes(sec);
    if (exists && form.supportedDurations.length <= 1) return;
    const next = exists ? form.supportedDurations.filter((x) => x !== sec) : [...form.supportedDurations, sec].sort((a, b) => a - b);
    onChange({ supportedDurations: next });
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

function ChannelEndpointFields({ form, maskedKey, onChange }: { form: ChannelFormState; maskedKey?: string; onChange: (p: Partial<ChannelFormState>) => void }) {
  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">API Base URL</span>
        <input type="url" value={form.baseUrl} onChange={(e) => onChange({ baseUrl: e.target.value })} placeholder="https://api.gateway.example/v1" className={INPUT_CLASS} />
      </label>
      <label className="block space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">API 密钥 (AES-256-GCM)</span>
          <Badge tone="success"><Lock className="h-3 w-3" />已加密存储</Badge>
        </div>
        <input type="password" value={form.apiKey} onChange={(e) => onChange({ apiKey: e.target.value })} placeholder={maskedKey || 'sk-xxxx-placeholder'} className={INPUT_CLASS} />
      </label>
      <div className="grid grid-cols-3 gap-2.5">
        <label className="block space-y-1 col-span-3 sm:col-span-1"><span className="text-xs font-medium text-text-secondary">模型 ID</span><input value={form.modelId} onChange={(e) => onChange({ modelId: e.target.value })} placeholder="model-id" className={INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">路由权重</span><input type="number" min={1} max={1000} value={form.weight} onChange={(e) => onChange({ weight: Number(e.target.value) })} className={INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">并发上限</span><input type="number" min={1} max={200} value={form.maxConcurrency} onChange={(e) => onChange({ maxConcurrency: Number(e.target.value) })} className={INPUT_CLASS} /></label>
      </div>
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-text-secondary">启用该渠道参与全站路由</span>
        <Switch checked={form.enabled} onChange={(enabled) => onChange({ enabled })} />
      </div>
    </div>
  );
}

async function submitChannel(props: ChannelConfigDrawerProps, form: ChannelFormState): Promise<void> {
  if (!form.name.trim() || !form.baseUrl.trim() || !form.modelId.trim()) return;
  const capabilitiesMeta = {
    supportedAspectRatios: form.supportedAspectRatios,
    supportedDurations: form.supportedDurations,
    supportsImageToVideo: form.supportsImageToVideo,
    supportsFirstLastFrame: false,
  };
  if (props.channel) {
    await props.onUpdate(props.channel.id, {
      name: form.name.trim(), driver: form.driver, baseUrl: form.baseUrl.trim(), modelId: form.modelId.trim(),
      weight: form.weight, maxConcurrency: form.maxConcurrency, enabled: form.enabled, capabilitiesMeta,
      ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
    });
  } else if (form.apiKey.trim()) {
    await props.onCreate({
      capability: form.capability, driver: form.driver, name: form.name.trim(),
      baseUrl: form.baseUrl.trim(), apiKey: form.apiKey.trim(), modelId: form.modelId.trim(),
      extraModels: [], capabilitiesMeta, weight: form.weight, maxConcurrency: form.maxConcurrency, enabled: form.enabled,
    });
  }
}

export function ChannelConfigDrawer(props: ChannelConfigDrawerProps) {
  const [form, setForm] = useState<ChannelFormState>(() => toFormState(props.channel));
  useEffect(() => { setForm(toFormState(props.channel)); }, [props.channel, props.open]);
  const patch = (p: Partial<ChannelFormState>) => setForm((prev) => ({ ...prev, ...p }));

  return (
    <Drawer
      open={props.open}
      title={props.channel ? `编辑渠道 · ${props.channel.name}` : '新增全局 AI 模型渠道'}
      subtitle="配置完成后自动同步至创作台可用规格，支持一键测通与熔断降级"
      onClose={props.onClose}
      footer={
        <>
          {props.channel ? (
            <Button variant="outline" size="sm" loading={props.testing} icon={<PlugZap className="h-3.5 w-3.5" />} onClick={() => props.onTest(props.channel!.id)}>一键测通</Button>
          ) : (<span className="text-xs text-text-muted">保存后即可一键测通</span>)}
          <Button size="sm" loading={props.saving} icon={<Save className="h-3.5 w-3.5" />} onClick={() => void submitChannel(props, form)}>保存渠道</Button>
        </>
      }
    >
      <ChannelTopFields form={form} isEditing={Boolean(props.channel)} onChange={patch} />
      {form.capability === 'VIDEO' && <VideoCapabilityChips form={form} onChange={patch} />}
      <ChannelEndpointFields form={form} maskedKey={props.channel?.apiKeyMask} onChange={patch} />
      {props.testResult && (
        <div className={`p-3 rounded-xl text-xs ${props.testResult.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>
          {props.testResult.messageZh}（延迟 {props.testResult.latencyMs}ms）
        </div>
      )}
    </Drawer>
  );
}
