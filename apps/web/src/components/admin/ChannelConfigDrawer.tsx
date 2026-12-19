// Slide-over drawer for global 5-capability channels with 2026 presets, advanced paths, and pre-save probe.
import {
  getChannelDriverLabel,
  getDriversForCapability,
  type Channel,
  type ChannelCapability,
  type ChannelDriver,
  type CreateChannelInput,
  type ProbeChannelInput,
  type TestChannelConnectivityResult,
  type UpdateChannelInput,
} from '@yusan/shared';
import { Eye, EyeOff, Lock, PlugZap, Save, Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { notifyToast } from '../../stores/toast.store';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Drawer } from '../ui/Drawer';
import { Switch } from '../ui/Switch';
import { ChannelAdvancedFields } from './ChannelAdvancedFields';
import {
  AudioCapabilityFields,
  CHANNEL_INPUT_CLASS,
  VideoCapabilityChips,
  applyPresetToForm,
  buildCapabilitiesMeta,
  resetFormForCapability,
  toChannelFormState,
  type ChannelFormState,
} from './ChannelCapabilitySections';
import { ChannelPresetPicker } from './ChannelPresetPicker';

export interface ChannelConfigDrawerProps {
  open: boolean;
  channel: Channel | null;
  defaultCapability?: ChannelCapability;
  saving: boolean;
  probing: boolean;
  testResult: TestChannelConnectivityResult | null;
  onClose: () => void;
  onCreate: (input: CreateChannelInput) => Promise<void>;
  onUpdate: (id: string, input: UpdateChannelInput) => Promise<void>;
  onProbeDraft: (input: ProbeChannelInput) => Promise<void>;
  onClearTestResult?: () => void;
}

const CAPABILITY_OPTIONS: readonly { id: ChannelCapability; label: string }[] = [
  { id: 'VLM', label: 'AI 识图' },
  { id: 'LLM', label: 'AI 文案' },
  { id: 'IMAGE', label: 'AI 图片' },
  { id: 'VIDEO', label: 'AI 视频' },
  { id: 'AUDIO', label: 'AI 音频' },
];

function ChannelCapabilityPicker(props: {
  capability: ChannelCapability;
  isEditing: boolean;
  showEditPresets: boolean;
  onToggleEditPresets: () => void;
  onSelectCapability: (nextCap: ChannelCapability) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-text-secondary">模型能力分类</span>
        {props.isEditing && (
          <button
            type="button"
            onClick={props.onToggleEditPresets}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
          >
            <Sparkles className="h-3 w-3" />
            <span>{props.showEditPresets ? '收起 2026 厂商预设' : '套用 2026 厂商预设'}</span>
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {CAPABILITY_OPTIONS.map((opt) => (
          <Chip
            key={opt.id}
            selected={props.capability === opt.id}
            disabled={props.isEditing && props.capability !== opt.id}
            onClick={() => !props.isEditing && props.onSelectCapability(opt.id)}
          >
            {opt.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}

function ChannelIdentityFields({ form, onChange }: { form: ChannelFormState; onChange: (p: Partial<ChannelFormState>) => void }) {
  const drivers = getDriversForCapability(form.capability);
  const hasCurrent = drivers.some((d) => d.driver === form.driver);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">渠道显示名称</span>
        <input value={form.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="例如：可灵视频主池" className={CHANNEL_INPUT_CLASS} />
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">协议驱动</span>
        <select value={form.driver} onChange={(e) => onChange({ driver: e.target.value as ChannelDriver })} className={CHANNEL_INPUT_CLASS}>
          {!hasCurrent && <option value={form.driver}>{getChannelDriverLabel(form.driver)}</option>}
          {drivers.map((d) => (<option key={d.driver} value={d.driver}>{d.label}</option>))}
        </select>
      </label>
    </div>
  );
}

function ChannelEndpointFields({ form, maskedKey, onChange }: { form: ChannelFormState; maskedKey?: string; onChange: (p: Partial<ChannelFormState>) => void }) {
  const [showKey, setShowKey] = useState(false);
  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">API Base URL</span>
        <input type="url" value={form.baseUrl} onChange={(e) => onChange({ baseUrl: e.target.value })} placeholder="https://api.example.com/v1" className={CHANNEL_INPUT_CLASS} />
      </label>
      <label className="block space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-text-secondary">API 密钥 (AES-256-GCM)</span>
          <Badge tone="success"><Lock className="h-3 w-3" />已加密存储</Badge>
        </div>
        <div className="relative">
          <input type={showKey ? 'text' : 'password'} value={form.apiKey} onChange={(e) => onChange({ apiKey: e.target.value })} placeholder={maskedKey || 'sk-xxxx-placeholder'} className={`${CHANNEL_INPUT_CLASS} pr-9`} />
          <button type="button" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? '隐藏密钥' : '显示密钥'} className="absolute right-2 top-1.5 h-6 w-6 rounded-md inline-flex items-center justify-center text-text-muted hover:text-text-primary cursor-pointer">
            {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
      </label>
      <div className="grid grid-cols-3 gap-2.5">
        <label className="block space-y-1 col-span-3 sm:col-span-1"><span className="text-xs font-medium text-text-secondary">模型 ID</span><input value={form.modelId} onChange={(e) => onChange({ modelId: e.target.value })} placeholder="model-id" className={CHANNEL_INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">路由权重</span><input type="number" min={1} max={1000} value={form.weight} onChange={(e) => onChange({ weight: Number(e.target.value) })} className={CHANNEL_INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">并发上限</span><input type="number" min={1} max={200} value={form.maxConcurrency} onChange={(e) => onChange({ maxConcurrency: Number(e.target.value) })} className={CHANNEL_INPUT_CLASS} /></label>
      </div>
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-text-secondary">启用该渠道参与全站路由</span>
        <Switch checked={form.enabled} onChange={(enabled) => onChange({ enabled })} ariaLabel="启用该渠道参与全站路由" />
      </div>
    </div>
  );
}

async function triggerProbe(props: ChannelConfigDrawerProps, form: ChannelFormState): Promise<void> {
  if (!form.baseUrl.trim()) { notifyToast('warning', '请先填写 API Base URL'); return; }
  if (!form.modelId.trim()) { notifyToast('warning', '请先填写模型 ID'); return; }
  if (!props.channel && !form.apiKey.trim()) { notifyToast('warning', '测通前请先填写 API 密钥'); return; }
  await props.onProbeDraft({
    capability: form.capability,
    driver: form.driver,
    baseUrl: form.baseUrl.trim(),
    modelId: form.modelId.trim(),
    capabilitiesMeta: buildCapabilitiesMeta(form),
    ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
    ...(props.channel ? { channelId: props.channel.id } : {}),
  });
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

function ProbeResultBanner({ result }: { result: TestChannelConnectivityResult }) {
  return (
    <div className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${result.ok ? 'bg-success-bg text-success border-success/30' : 'bg-danger-bg text-danger border-danger/30'}`}>
      <span className="min-w-0 break-words">
        {result.messageZh}
        {result.statusCode ? ` · HTTP ${result.statusCode}` : ''}
      </span>
      <Badge tone={result.ok ? 'success' : 'danger'}>{result.latencyMs}ms</Badge>
    </div>
  );
}

export function ChannelConfigDrawer(props: ChannelConfigDrawerProps) {
  const isEditing = Boolean(props.channel);
  const [form, setForm] = useState<ChannelFormState>(() => toChannelFormState(props.channel, props.defaultCapability));
  const [showEditPresets, setShowEditPresets] = useState(false);
  useEffect(() => {
    setForm(toChannelFormState(props.channel, props.defaultCapability));
    setShowEditPresets(false);
  }, [props.channel, props.open, props.defaultCapability]);
  const patch = (p: Partial<ChannelFormState>) => { setForm((prev) => ({ ...prev, ...p })); props.onClearTestResult?.(); };
  const handleCapabilityChange = (nextCap: ChannelCapability) => { setForm((prev) => resetFormForCapability(prev, nextCap)); props.onClearTestResult?.(); };
  const handleFormSubmit = (e: FormEvent) => { e.preventDefault(); void submitChannel(props, form); };

  return (
    <Drawer
      open={props.open}
      title={props.channel ? `编辑渠道 · ${props.channel.name}` : '新增全局 AI 模型渠道'}
      subtitle="支持主流官方与中转协议一键填充、保存前实时测通与熔断降级"
      onClose={props.onClose}
      footer={
        <>
          <Button variant="outline" size="sm" loading={props.probing} icon={<PlugZap className="h-3.5 w-3.5" />} onClick={() => void triggerProbe(props, form)}>立即测通</Button>
          <Button type="submit" form="channel-config-form" size="sm" loading={props.saving} icon={<Save className="h-3.5 w-3.5" />}>保存渠道</Button>
        </>
      }
    >
      <form id="channel-config-form" onSubmit={handleFormSubmit} className="space-y-4">
        <ChannelCapabilityPicker capability={form.capability} isEditing={isEditing} showEditPresets={showEditPresets} onToggleEditPresets={() => setShowEditPresets((v) => !v)} onSelectCapability={handleCapabilityChange} />
        {(!isEditing || showEditPresets) && (
          <ChannelPresetPicker capability={form.capability} form={form} onSelectPreset={(preset) => patch(applyPresetToForm(preset))} />
        )}
        <ChannelIdentityFields form={form} onChange={patch} />
        {form.capability === 'VIDEO' && <VideoCapabilityChips form={form} onChange={patch} />}
        {form.capability === 'AUDIO' && <AudioCapabilityFields form={form} onChange={patch} />}
        <ChannelEndpointFields form={form} maskedKey={props.channel?.apiKeyMask} onChange={patch} />
        <ChannelAdvancedFields form={form} onChange={patch} />
        {props.testResult && <ProbeResultBanner result={props.testResult} />}
      </form>
    </Drawer>
  );
}
