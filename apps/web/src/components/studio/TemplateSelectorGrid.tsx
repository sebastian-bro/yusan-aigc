// Step 1 10-category template browser with inline keyword search and sleek 9-card expand/collapse view.
import type { VideoTemplate } from '@yusan/shared';
import { ChevronDown, ChevronUp, Flame, Search, Sparkles, X } from 'lucide-react';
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

const INITIAL_COLLAPSED_COUNT = 9;

export interface TemplateSelectorGridProps {
  templates: readonly VideoTemplate[];
  selectedId: string;
  onSelect: (template: VideoTemplate) => void;
}

function matchesSearchKeyword(tpl: VideoTemplate, kw: string): boolean {
  if (!kw) return true;
  const hay = `${tpl.name} ${tpl.tagline} ${tpl.styleGuideSummary} ${TEMPLATE_CATEGORY_ZH[tpl.category]}`.toLowerCase();
  return hay.includes(kw);
}

function sliceCollapsedWithActive(visible: readonly VideoTemplate[], selectedId: string): VideoTemplate[] {
  const head = visible.slice(0, INITIAL_COLLAPSED_COUNT);
  if (head.some((t) => t.id === selectedId)) return head;
  const selected = visible.find((t) => t.id === selectedId);
  if (!selected) return head;
  return [...head.slice(0, INITIAL_COLLAPSED_COUNT - 1), selected];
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
          <span className="text-[11px] font-semibold text-primary">
            {tpl.suggestedStructureMode === 'MULTI_SEGMENT' ? '多段 · 按段计次' : `单条 · ${tpl.videoCostCount} 次/段`}
          </span>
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

function TemplateBrowserHeader(props: {
  totalEnabled: number;
  keyword: string;
  filter: TemplateFilterKey;
  onKeyword: (val: string) => void;
  onFilter: (key: TemplateFilterKey) => void;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-primary-soft text-primary text-xs font-bold inline-flex items-center justify-center">1</span>
          <h2 className="text-sm font-semibold text-text-primary">选风格模板 · 上传参考图 · 专属菜单</h2>
          <span className="inline-flex items-center gap-1 text-[11px] text-text-muted whitespace-nowrap shrink-0">
            <Flame className="h-3 w-3 text-primary" />
            <span>共 {props.totalEnabled} 套风格</span>
          </span>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="h-3.5 w-3.5 text-text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={props.keyword}
            onChange={(e) => props.onKeyword(e.target.value)}
            placeholder="搜索模板：搞笑、商品、美食、工厂..."
            className="w-full h-8 pl-8 pr-7 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {props.keyword && (
            <button type="button" aria-label="清空搜索" onClick={() => props.onKeyword('')} className="absolute right-2 top-2 text-text-muted hover:text-text-primary cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {TEMPLATE_CATEGORY_TABS.map((tab) => (
          <Chip key={tab.id} selected={props.filter === tab.id} onClick={() => props.onFilter(tab.id)}>{tab.label}</Chip>
        ))}
      </div>
    </div>
  );
}

export function TemplateSelectorGrid({ templates, selectedId, onSelect }: TemplateSelectorGridProps) {
  const [filter, setFilter] = useState<TemplateFilterKey>('ALL');
  const [keyword, setKeyword] = useState('');
  const [expanded, setExpanded] = useState(false);

  const enabled = templates.filter((t) => t.enabled);
  const kw = keyword.trim().toLowerCase();
  const visible = enabled.filter((t) => matchesTemplateCategory(t, filter) && matchesSearchKeyword(t, kw));
  const collapsible = filter === 'ALL' && !kw && visible.length > INITIAL_COLLAPSED_COUNT;
  const displayed = collapsible && !expanded ? sliceCollapsedWithActive(visible, selectedId) : visible;

  return (
    <section className="space-y-3">
      <TemplateBrowserHeader totalEnabled={enabled.length} keyword={keyword} filter={filter} onKeyword={setKeyword} onFilter={setFilter} />
      {visible.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-5 w-5" />}
          title="未找到匹配的风格模板"
          description="请更换关键词，或切换至全部模板浏览全行业风格。"
          action={<Button variant="outline" size="sm" onClick={() => { setFilter('ALL'); setKeyword(''); }}>查看全部模板</Button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {displayed.map((tpl) => (
              <TemplateCard key={tpl.id} tpl={tpl} active={tpl.id === selectedId} onSelect={() => onSelect(tpl)} />
            ))}
          </div>
          {collapsible && (
            <div className="flex justify-center pt-1">
              <Button variant="outline" size="sm" icon={expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />} onClick={() => setExpanded((v) => !v)}>
                {expanded ? '收起模板列表' : `展开全部 ${visible.length} 套模板`}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
