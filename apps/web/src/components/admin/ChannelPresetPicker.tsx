// Capability-scoped one-click Dec 2026 official AI provider and relay preset picker for Admin channel drawer.
import { getPresetsForCapability, type ChannelCapability, type ProviderPreset } from '@yusan/shared';
import { Sparkles } from 'lucide-react';
import type { ChannelFormState } from './ChannelCapabilitySections';

export interface ChannelPresetPickerProps {
  capability: ChannelCapability;
  form: Pick<ChannelFormState, 'driver' | 'baseUrl' | 'modelId'>;
  onSelectPreset: (preset: ProviderPreset) => void;
}

export function ChannelPresetPicker({ capability, form, onSelectPreset }: ChannelPresetPickerProps) {
  const presets = getPresetsForCapability(capability);
  if (presets.length === 0) return null;

  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
          <span>常用厂商 / 中转站一键填充（2026 最新模型）</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((preset) => {
          const active =
            preset.driver === form.driver &&
            preset.baseUrl === form.baseUrl.trim() &&
            preset.modelId === form.modelId.trim();
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset)}
              aria-pressed={active}
              className={`inline-flex items-center min-h-[34px] max-w-full px-3 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                active
                  ? 'bg-primary-soft text-primary border-primary-border shadow-xs'
                  : 'bg-surface text-text-secondary border-border-subtle hover:border-border-strong hover:text-text-primary'
              }`}
            >
              <span className="truncate">{preset.name}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-text-muted">
        点击后自动填充协议、地址、模型 ID 与支持规格，不会覆盖已填写的 API 密钥。
      </p>
    </div>
  );
}
