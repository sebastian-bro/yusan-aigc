// Collapsible advanced auth header and custom endpoint path overrides for relay/proxy channels.
import type { AuthHeaderMode } from '@yusan/shared';
import { ChevronDown, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '../ui/Badge';
import { CHANNEL_INPUT_CLASS, type ChannelFormState } from './ChannelCapabilitySections';

export interface ChannelAdvancedFieldsProps {
  form: ChannelFormState;
  onChange: (patch: Partial<ChannelFormState>) => void;
}

function hasCustomAdvanced(form: ChannelFormState): boolean {
  return Boolean(
    form.authHeaderMode ||
      form.anthropicVersion.trim() ||
      form.chatPath.trim() ||
      form.imagePath.trim() ||
      form.submitPath.trim() ||
      form.pollPath.trim() ||
      form.healthPath.trim(),
  );
}

function PathInput(props: { label: string; value: string; placeholder: string; maxLength?: number; fullWidth?: boolean; onChange: (val: string) => void }) {
  return (
    <label className={`block space-y-1 ${props.fullWidth ? 'sm:col-span-2' : ''}`}>
      <span className="text-[11px] font-medium text-text-secondary">{props.label}</span>
      <input value={props.value} onChange={(e) => props.onChange(e.target.value)} maxLength={props.maxLength ?? 120} placeholder={props.placeholder} className={CHANNEL_INPUT_CLASS} />
    </label>
  );
}

function AdvancedPathGrid({ form, onChange }: ChannelAdvancedFieldsProps) {
  const isChatCap = form.capability === 'VLM' || form.capability === 'LLM' || form.capability === 'CODE_VIDEO';
  const healthFull = form.capability === 'VIDEO' || form.capability === 'AUDIO';
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border-subtle">
      <label className="block space-y-1 sm:col-span-2">
        <span className="text-[11px] font-medium text-text-secondary">鉴权请求头模式</span>
        <select value={form.authHeaderMode} onChange={(e) => onChange({ authHeaderMode: e.target.value as AuthHeaderMode | '' })} className={CHANNEL_INPUT_CLASS}>
          <option value="">按协议默认鉴权</option>
          <option value="bearer">Authorization: Bearer</option>
          <option value="x-api-key">x-api-key (Anthropic)</option>
          <option value="x-goog-api-key">x-goog-api-key (Gemini)</option>
          <option value="token">Authorization: Token (Vidu)</option>
        </select>
      </label>
      {form.driver === 'anthropic-compat' && (
        <PathInput label="Anthropic API 版本号（选填）" value={form.anthropicVersion} placeholder="2023-06-01" maxLength={40} fullWidth onChange={(v) => onChange({ anthropicVersion: v })} />
      )}
      {isChatCap && (
        <PathInput label="对话 / 识图路径（选填）" value={form.chatPath} placeholder="默认按协议自动匹配" onChange={(v) => onChange({ chatPath: v })} />
      )}
      {form.capability === 'IMAGE' && (
        <PathInput label="生图接口路径（选填）" value={form.imagePath} placeholder="默认 /images/generations" onChange={(v) => onChange({ imagePath: v })} />
      )}
      {form.capability === 'VIDEO' && (
        <>
          <PathInput label="视频提交路径（选填）" value={form.submitPath} placeholder="默认按协议自动匹配" onChange={(v) => onChange({ submitPath: v })} />
          <PathInput label="视频轮询路径（选填）" value={form.pollPath} placeholder="默认按提交路径拼接" onChange={(v) => onChange({ pollPath: v })} />
        </>
      )}
      <PathInput label="连通探测路径（选填）" value={form.healthPath} placeholder="默认 /models" fullWidth={healthFull} onChange={(v) => onChange({ healthPath: v })} />
    </div>
  );
}

export function ChannelAdvancedFields({ form, onChange }: ChannelAdvancedFieldsProps) {
  const custom = hasCustomAdvanced(form);
  const [expanded, setExpanded] = useState(custom);
  useEffect(() => {
    if (custom) setExpanded(true);
  }, [custom]);

  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-3">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded((prev) => !prev)} className="w-full flex items-center justify-between gap-2 text-left cursor-pointer">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary min-w-0">
          <SlidersHorizontal className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="truncate">高级接口路径与鉴权（中转站自定义选填）</span>
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0 text-text-muted">
          {custom && <Badge tone="primary">已自定义</Badge>}
          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </span>
      </button>
      {expanded && <AdvancedPathGrid form={form} onChange={onChange} />}
    </div>
  );
}
