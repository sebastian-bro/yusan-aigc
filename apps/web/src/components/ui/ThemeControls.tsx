// Light/Dark/System mode switcher and 4 brand palette swatches driven by theme.store.
import type { ThemeMode, ThemePalette } from '@yusan/shared';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { BRAND_PALETTE_OPTIONS } from '../../lib/theme-engine';
import { useThemeStore } from '../../stores/theme.store';

const MODE_ITEMS: readonly { id: ThemeMode; label: string }[] = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'system', label: '跟随系统' },
];

export function ThemeModeToggle({ compact = false, className }: { compact?: boolean; className?: string }) {
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);

  if (compact) {
    const nextMode: ThemeMode = mode === 'light' ? 'dark' : mode === 'dark' ? 'system' : 'light';
    const Icon = mode === 'light' ? Sun : mode === 'dark' ? Moon : Monitor;
    const title = mode === 'light' ? '当前浅色（点击切深色）' : mode === 'dark' ? '当前深色（点击跟随系统）' : '跟随系统（点击切浅色）';
    return (
      <button type="button" title={title} aria-label={title} onClick={() => setMode(nextMode)} className={`inline-flex items-center justify-center rounded-xl border border-border-subtle text-text-secondary hover:bg-hover hover:text-text-primary transition-colors cursor-pointer ${className ?? 'h-9 w-9 bg-surface'}`}>
        <Icon className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div className="inline-flex items-center p-1 rounded-xl bg-muted border border-border-subtle">
      {MODE_ITEMS.map((item) => (
        <button key={item.id} type="button" onClick={() => setMode(item.id)} className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${mode === item.id ? 'bg-surface text-text-primary shadow-sm' : 'text-text-muted hover:text-text-primary'}`}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

function CompactSwatches({ palette, onSelect }: { palette: ThemePalette; onSelect: (id: ThemePalette) => void }) {
  return (
    <div className="inline-flex items-center gap-1.5 h-9 px-2 rounded-xl bg-surface border border-border-subtle">
      {BRAND_PALETTE_OPTIONS.map((item) => {
        const active = palette === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={item.labelZh}
            aria-label={`切换主题色：${item.labelZh}`}
            onClick={() => onSelect(item.id)}
            className={`h-6 w-6 rounded-full flex items-center justify-center transition-transform cursor-pointer ${item.swatchClass} ${active ? 'ring-2 ring-offset-2 ring-ring ring-offset-surface scale-105' : 'opacity-85 hover:opacity-100'}`}
          >
            {active && <Check className="h-3 w-3 text-primary-fg" />}
          </button>
        );
      })}
    </div>
  );
}

export function PaletteSwatches({ showLabels = false }: { showLabels?: boolean }) {
  const palette = useThemeStore((s) => s.palette);
  const setPalette = useThemeStore((s) => s.setPalette);
  if (!showLabels) return <CompactSwatches palette={palette} onSelect={setPalette} />;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {BRAND_PALETTE_OPTIONS.map((item) => {
        const active = palette === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setPalette(item.id)}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${active ? 'border-primary bg-primary-soft/60 ring-1 ring-primary' : 'border-border-subtle bg-canvas hover:border-border-strong'}`}
          >
            <div className={`h-8 w-full rounded-lg mb-2 flex items-center justify-end px-2 ${item.swatchClass}`}>
              {active && <Check className="h-4 w-4 text-primary-fg" />}
            </div>
            <div className="text-xs font-semibold text-text-primary">{item.labelZh}</div>
            <div className="text-[11px] text-text-muted mt-0.5 line-clamp-1">{item.taglineZh}</div>
          </button>
        );
      })}
    </div>
  );
}
