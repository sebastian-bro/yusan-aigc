// Step 1 spec-agnostic viral style template selector showing ONLY category, cost, tagline, and style direction.
import type { VideoTemplate } from '@yusan/shared';
import { Flame, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { EmptyState } from '../ui/EmptyState';
import {
  TEMPLATE_CATEGORY_TABS,
  TEMPLATE_CATEGORY_ZH,
  matchesTemplateCategory,
  type TemplateFilterKey,
} from './studio-helpers';

export interface TemplateSelectorGridProps {
  templates: readonly VideoTemplate[];
  selectedId: string;
  onSelect: (template: VideoTemplate) => void;
}

function TemplateCard({ tpl, active, onSelect }: { tpl: VideoTemplate; active: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
        active
          ? 'border-primary bg-primary-soft/65 ring-1 ring-primary shadow-card'
          : 'border-border-subtle bg-surface hover:border-border-strong hover:bg-elevated'
      }`}
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <Badge tone={active ? 'primary' : 'neutral'}>{TEMPLATE_CATEGORY_ZH[tpl.category]}</Badge>
          <span className="text-[11px] font-semibold text-primary">消耗 {tpl.videoCostCount} 次</span>
        </div>
        <div className="text-xs font-bold text-text-primary line-clamp-1">{tpl.name}</div>
        <p className="text-[11px] text-text-muted leading-snug line-clamp-2">{tpl.tagline}</p>
      </div>
      <div className="flex items-center gap-1.5 text-[11px] text-text-secondary pt-1.5 border-t border-border-subtle">
        <Sparkles className="h-3 w-3 text-primary shrink-0" />
        <span className="line-clamp-1">{tpl.styleGuideSummary}</span>
      </div>
    </button>
  );
}

export function TemplateSelectorGrid({ templates, selectedId, onSelect }: TemplateSelectorGridProps) {
  const [filter, setFilter] = useState<TemplateFilterKey>('ALL');
  const visible = templates.filter((t) => t.enabled && matchesTemplateCategory(t, filter));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-primary-soft text-primary text-xs font-bold inline-flex items-center justify-center">1</span>
          <h2 className="text-sm font-semibold text-text-primary">选风格模板 · 上传参考图 · 专属菜单</h2>
          <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
            <Flame className="h-3 w-3 text-primary" />
            <span>共 {templates.filter((t) => t.enabled).length} 套风格</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {TEMPLATE_CATEGORY_TABS.map((tab) => (
            <Chip key={tab.id} selected={filter === tab.id} onClick={() => setFilter(tab.id)}>{tab.label}</Chip>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-5 w-5" />}
          title="当前分类暂无已上架模板"
          description="请切换至全部模板查看可用行业风格。"
          action={<Button variant="outline" size="sm" onClick={() => setFilter('ALL')}>查看全部模板</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {visible.map((tpl) => (
            <TemplateCard key={tpl.id} tpl={tpl} active={tpl.id === selectedId} onSelect={() => onSelect(tpl)} />
          ))}
        </div>
      )}
    </section>
  );
}
