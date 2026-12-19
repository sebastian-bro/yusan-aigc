// Middle column of Admin 3-column builder showing spec-agnostic style guide and template-scoped chips.
import type { MenuGroup, MenuItem, VideoTemplate } from '@yusan/shared';
import { Plus, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

export interface TemplateBlueprintColumnProps {
  template: VideoTemplate;
  groups: readonly MenuGroup[];
  onAddMenuItem: (group: MenuGroup, label: string, scopeToTemplate: boolean) => Promise<void>;
  onRequestDeleteMenuItem: (item: MenuItem) => void;
}

function AddChipInline({ onAdd }: { onAdd: (label: string) => Promise<void> }) {
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);

  const handleAdd = async () => {
    if (!draft.trim() || adding) return;
    setAdding(true);
    try { await onAdd(draft.trim()); setDraft(''); } finally { setAdding(false); }
  };

  return (
    <div className="inline-flex items-center gap-1">
      <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void handleAdd()} placeholder="新增芯片..." className="h-8 w-24 px-2.5 rounded-full bg-surface border border-dashed border-border-strong text-xs text-text-primary focus:outline-none focus:border-primary" />
      <Button variant="ghost" size="sm" loading={adding} icon={<Plus className="h-3 w-3" />} onClick={() => void handleAdd()}>添加</Button>
    </div>
  );
}

function MenuGroupChipRow(props: {
  group: MenuGroup;
  templateSlug: string;
  onAdd: (label: string) => Promise<void>;
  onDelete: (item: MenuItem) => void;
}) {
  const isFix = props.group.usage === 'ANNOTATION_FIX';
  const items = isFix
    ? props.group.items
    : props.group.items.filter((i) => i.applicableTemplateSlugs.length === 0 || i.applicableTemplateSlugs.includes(props.templateSlug));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
        <span>{props.group.title}</span>
        <Badge tone={isFix ? 'warning' : 'neutral'}>{isFix ? '拉框微调专用' : '当前模板联动'}</Badge>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((item) => (
          <span key={item.id} className="inline-flex items-center gap-1 min-h-[32px] pl-3 pr-1 py-1 rounded-full text-xs bg-elevated border border-border-subtle text-text-primary">
            <span>{item.label}</span>
            <button type="button" onClick={() => props.onDelete(item)} aria-label={`删除芯片 ${item.label}`} className="h-6 w-6 rounded-full inline-flex items-center justify-center text-text-muted hover:text-danger hover:bg-danger-bg cursor-pointer"><X className="h-3 w-3" /></button>
          </span>
        ))}
        <AddChipInline onAdd={props.onAdd} />
      </div>
    </div>
  );
}

export function TemplateBlueprintColumn({ template, groups, onAddMenuItem, onRequestDeleteMenuItem }: TemplateBlueprintColumnProps) {
  return (
    <div className="space-y-4">
      <Card title={`创作风格定位（不绑定固定画幅与时长 · 单段基础消耗 ${template.videoCostCount} 次）`}>
        <div className="p-3.5 rounded-xl bg-primary-soft/45 border border-primary-border space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{template.name}</span>
            </span>
            <Badge tone="neutral">
              建议结构：{template.suggestedStructureMode === 'MULTI_SEGMENT' ? '多段拆镜' : '单条一镜直出'}
            </Badge>
          </div>
          <p className="text-xs text-text-primary leading-relaxed">{template.styleGuideSummary}</p>
          <p className="text-[11px] text-text-muted">画幅比例与视频时长由后台已启用的 VIDEO 模型能力实时决定，不在模板中写死。</p>
        </div>
      </Card>
      <Card title="点单菜单芯片 & 拉框微调芯片（按模板隔离，热更新）">
        <div className="space-y-4">
          {groups.map((group) => (
            <MenuGroupChipRow
              key={group.id}
              group={group}
              templateSlug={template.slug}
              onAdd={(label) => onAddMenuItem(group, label, group.usage === 'CREATE_MENU')}
              onDelete={onRequestDeleteMenuItem}
            />
          ))}
        </div>
      </Card>
    </div>
  );
}
