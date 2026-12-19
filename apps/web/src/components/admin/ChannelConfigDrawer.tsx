// Slide-over drawer for global 5-capability channels with dynamic VIDEO specs and AUDIO clone protocol fields.
import type {
  Channel,
  ChannelCapability,
  ChannelDriver,
  CreateChannelInput,
  TestChannelConnectivityResult,
  UpdateChannelInput,
} from '@yusan/shared';
import { Lock, PlugZap, Save } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { notifyToast } from '../../stores/toast.store';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Drawer } from '../ui/Drawer';
import { Switch } from '../ui/Switch';
import {
  AudioCapabilityFields,
  CAPABILITY_DRIVERS,
  CHANNEL_INPUT_CLASS,
  VideoCapabilityChips,
  defaultDriverForCapability,
  toChannelFormState,
  type ChannelFormState,
} from './ChannelCapabilitySections';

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

function ChannelTopFields({ form, isEditing, onChange }: { form: ChannelFormState; isEditing: boolean; onChange: (p: Partial<ChannelFormState>) => void }) {
  const drivers = CAPABILITY_DRIVERS[form.capability];
  const hasCurrent = drivers.some((d) => d.value === form.driver);
  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">渠道显示名称</span>
        <input value={form.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="例如：可灵视频主池" className={CHANNEL_INPUT_CLASS} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">模型能力分类</span>
          <select
            disabled={isEditing}
            value={form.capability}
            onChange={(e) => {
              const nextCap = e.target.value as ChannelCapability;
              onChange({ capability: nextCap, driver: defaultDriverForCapability(nextCap) });
            }}
            className={CHANNEL_INPUT_CLASS}
          >
            <option value="VLM">AI 识图 (VLM)</option>
            <option value="LLM">AI 文案 (LLM)</option>
            <option value="IMAGE">AI 图片 (IMAGE)</option>
            <option value="VIDEO">AI 视频 (VIDEO)</option>
            <option value="AUDIO">AI 音频 (AUDIO)</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">协议驱动</span>
          <select value={form.driver} onChange={(e) => onChange({ driver: e.target.value as ChannelDriver })} className={CHANNEL_INPUT_CLASS}>
            {!hasCurrent && <option value={form.driver}>{form.driver}</option>}
            {drivers.map((d) => (<option key={d.value} value={d.value}>{d.label}</option>))}
          </select>
        </label>
      </div>
    </div>
  );
}

function ChannelEndpointFields({ form, maskedKey, onChange }: { form: ChannelFormState; maskedKey?: string; onChange: (p: Partial<ChannelFormState>) => void }) {
  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">API Base URL</span>
        <input type="url" value={form.baseUrl} onChange={(e) => onChange({ baseUrl: e.target.value })} placeholder="https://api.gateway.example/v1" className={CHANNEL_INPUT_CLASS} />
      </label>
      <label className="block space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">API 密钥 (AES-256-GCM)</span>
          <Badge tone="success"><Lock className="h-3 w-3" />已加密存储</Badge>
        </div>
        <input type="password" value={form.apiKey} onChange={(e) => onChange({ apiKey: e.target.value })} placeholder={maskedKey || 'sk-xxxx-placeholder'} className={CHANNEL_INPUT_CLASS} />
      </label>
      <div className="grid grid-cols-3 gap-2.5">
        <label className="block space-y-1 col-span-3 sm:col-span-1"><span className="text-xs font-medium text-text-secondary">模型 ID</span><input value={form.modelId} onChange={(e) => onChange({ modelId: e.target.value })} placeholder="model-id" className={CHANNEL_INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">路由权重</span><input type="number" min={1} max={1000} value={form.weight} onChange={(e) => onChange({ weight: Number(e.target.value) })} className={CHANNEL_INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">并发上限</span><input type="number" min={1} max={200} value={form.maxConcurrency} onChange={(e) => onChange({ maxConcurrency: Number(e.target.value) })} className={CHANNEL_INPUT_CLASS} /></label>
      </div>
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-text-secondary">启用该渠道参与全站路由</span>
        <Switch checked={form.enabled} onChange={(enabled) => onChange({ enabled })} />
      </div>
    </div>
  );
}

function buildCapabilitiesMeta(form: ChannelFormState) {
  return {
    supportedAspectRatios: form.supportedAspectRatios,
    supportedDurations: form.supportedDurations,
    supportsImageToVideo: form.supportsImageToVideo,
    supportsFirstLastFrame: false,
    ...(form.capability === 'AUDIO'
      ? {
          protocol: form.audioProtocol,
          ...(form.defaultVoice.trim() ? { defaultVoice: form.defaultVoice.trim() } : {}),
          ...(form.ttsPath.trim() ? { ttsPath: form.ttsPath.trim() } : {}),
          ...(form.clonePath.trim() ? { clonePath: form.clonePath.trim() } : {}),
          ...(form.audioProtocol === 'minimax' && form.uploadPath.trim() ? { uploadPath: form.uploadPath.trim() } : {}),
        }
      : {}),
  };
}

async function submitChannel(props: ChannelConfigDrawerProps, form: ChannelFormState): Promise<void> {
  if (!form.name.trim()) { notifyToast('warning', '请填写渠道显示名称'); return; }
  if (!form.baseUrl.trim()) { notifyToast('warning', '请填写 API Base URL'); return; }
  if (!form.modelId.trim()) { notifyToast('warning', '请填写模型 ID'); return; }
  if (!props.channel && !form.apiKey.trim()) { notifyToast('warning', '新增渠道必须填写 API 密钥'); return; }
  const capabilitiesMeta = buildCapabilitiesMeta(form);
  if (props.channel) {
    await props.onUpdate(props.channel.id, {
      name: form.name.trim(), driver: form.driver, baseUrl: form.baseUrl.trim(), modelId: form.modelId.trim(),
      weight: form.weight, maxConcurrency: form.maxConcurrency, enabled: form.enabled, capabilitiesMeta,
      ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
    });
  } else {
    await props.onCreate({
      capability: form.capability, driver: form.driver, name: form.name.trim(),
      baseUrl: form.baseUrl.trim(), apiKey: form.apiKey.trim(), modelId: form.modelId.trim(),
      extraModels: [], capabilitiesMeta, weight: form.weight, maxConcurrency: form.maxConcurrency, enabled: form.enabled,
    });
  }
}

export function ChannelConfigDrawer(props: ChannelConfigDrawerProps) {
  const [form, setForm] = useState<ChannelFormState>(() => toChannelFormState(props.channel));
  useEffect(() => { setForm(toChannelFormState(props.channel)); }, [props.channel, props.open]);
  const patch = (p: Partial<ChannelFormState>) => setForm((prev) => ({ ...prev, ...p }));
  const handleFormSubmit = (e: FormEvent) => { e.preventDefault(); void submitChannel(props, form); };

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
          <Button type="submit" form="channel-config-form" size="sm" loading={props.saving} icon={<Save className="h-3.5 w-3.5" />}>保存渠道</Button>
        </>
      }
    >
      <form id="channel-config-form" onSubmit={handleFormSubmit} className="space-y-4">
        <ChannelTopFields form={form} isEditing={Boolean(props.channel)} onChange={patch} />
        {form.capability === 'VIDEO' && <VideoCapabilityChips form={form} onChange={patch} />}
        {form.capability === 'AUDIO' && <AudioCapabilityFields form={form} onChange={patch} />}
        <ChannelEndpointFields form={form} maskedKey={props.channel?.apiKeyMask} onChange={patch} />
        {props.testResult && (
          <div className={`p-3 rounded-xl text-xs ${props.testResult.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>
            {props.testResult.messageZh}（延迟 {props.testResult.latencyMs}ms）
          </div>
        )}
      </form>
    </Drawer>
  );
}
