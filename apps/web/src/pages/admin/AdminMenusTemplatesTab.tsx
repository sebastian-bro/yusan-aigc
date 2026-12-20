// Admin 3-column visual Menu & Spec-Agnostic Template builder with double-confirmed chip deletion.
import type { MenuGroup, MenuItem, VideoTemplate } from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { PromptCompilerColumn, type TemplatePublishPatch } from '../../components/admin/PromptCompilerColumn';
import { TemplateBlueprintColumn } from '../../components/admin/TemplateBlueprintColumn';
import { TEMPLATE_CATEGORY_ZH } from '../../components/studio/studio-helpers';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { Tabs, type TabOption } from '../../components/ui/Tabs';
import { adminApi } from '../../lib/api-admin';
import { publicApi } from '../../lib/api-endpoints';
import { DEFAULT_MENU_GROUPS, DEFAULT_TEMPLATES } from '../../lib/default-catalog';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { AdminOralPresetsTab } from './AdminOralPresetsTab';

type CatalogSubTab = 'templates' | 'chips' | 'oral-presets';

const CATALOG_SUB_TABS: readonly TabOption<CatalogSubTab>[] = [
  { id: 'templates', label: '视频创作模板' },
  { id: 'chips', label: '菜单芯片分组' },
  { id: 'oral-presets', label: '口播剪辑预设提示词' },
];

function TemplateListColumn(props: {
  templates: readonly VideoTemplate[];
  selectedId: string;
  keyword: string;
  onKeyword: (val: string) => void;
  onSelect: (id: string) => void;
}) {
  const kw = props.keyword.trim();
  const visible = props.templates.filter(
    (t) => !kw || t.name.includes(kw) || TEMPLATE_CATEGORY_ZH[t.category].includes(kw),
  );
  return (
    <Card title={`内置风格模板库（${props.templates.length} 套）`}>
      <div className="space-y-3">
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={props.keyword} onChange={(e) => props.onKeyword(e.target.value)} placeholder="搜索模板或行业分类..." className="w-full h-9 pl-8 pr-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />
        </div>
        <div className="space-y-2 max-h-[540px] overflow-y-auto pr-0.5">
          {visible.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-border-strong bg-elevated text-center space-y-2">
              <p className="text-xs text-text-muted">未找到匹配的风格模板</p>
              <Button variant="outline" size="sm" onClick={() => props.onKeyword('')}>清空筛选条件</Button>
            </div>
          ) : (
            visible.map((tpl) => (
              <button key={tpl.id} type="button" onClick={() => props.onSelect(tpl.id)} className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${tpl.id === props.selectedId ? 'border-primary bg-primary-soft/60' : 'border-border-subtle bg-elevated hover:border-border-strong'}`}>
                <div className="text-xs font-semibold text-text-primary line-clamp-1">{tpl.name}</div>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <Badge tone={tpl.id === props.selectedId ? 'primary' : 'neutral'}>{TEMPLATE_CATEGORY_ZH[tpl.category]}</Badge>
                  <span className="text-[11px] text-text-muted">{tpl.enabled ? '已上架' : '已下架'}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </Card>
  );
}

function useCatalogMutations(activeTemplate: VideoTemplate) {
  const queryClient = useQueryClient();
  const [publishing, setPublishing] = useState(false);
  const [deletingChip, setDeletingChip] = useState(false);

  const addChip = async (group: MenuGroup, label: string, scopeToTemplate: boolean) => {
    try {
      await adminApi.createMenuItem({
        groupId: group.id, dimension: group.dimension, code: `chip-${Date.now()}`, label, subtitle: '',
        icon: 'sparkles', badge: null, promptFragment: label, negativeFragment: '',
        applicableTemplateSlugs: scopeToTemplate ? [activeTemplate.slug] : [],
        recommendedParams: {}, sortOrder: group.items.length + 1, enabled: true,
      });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      notifyToast('success', `菜单芯片「${label}」已热更新`);
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); }
  };

  const deleteChip = async (itemId: string, onDone: () => void) => {
    setDeletingChip(true);
    try {
      await adminApi.deleteMenuItem(itemId);
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      onDone();
      notifyToast('info', '菜单芯片已移除');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setDeletingChip(false); }
  };

  const publishTemplate = async (patch: TemplatePublishPatch) => {
    setPublishing(true);
    try {
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = activeTemplate;
      await adminApi.updateTemplate(activeTemplate.id, { ...rest, ...patch });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      notifyToast('success', `模板「${activeTemplate.name}」已发布并全站热更新`);
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setPublishing(false); }
  };

  return { publishing, deletingChip, addChip, deleteChip, publishTemplate };
}

export function AdminMenusTemplatesTab() {
  const catalogQuery = useQuery({ queryKey: ['catalog'], queryFn: publicApi.getCatalog, retry: 1 });
  const templates = catalogQuery.data?.templates.length ? catalogQuery.data.templates : DEFAULT_TEMPLATES;
  const groups = catalogQuery.data?.groups.length ? catalogQuery.data.groups : DEFAULT_MENU_GROUPS;
  const [subTab, setSubTab] = useState<CatalogSubTab>('templates');
  const [selectedId, setSelectedId] = useState(templates[0]?.id ?? DEFAULT_TEMPLATES[0]!.id);
  const [keyword, setKeyword] = useState('');
  const [deleteChipTarget, setDeleteChipTarget] = useState<MenuItem | null>(null);
  const activeTemplate = templates.find((t) => t.id === selectedId) ?? templates[0] ?? DEFAULT_TEMPLATES[0]!;
  const mut = useCatalogMutations(activeTemplate);

  return (
    <div className="space-y-4">
      <div className="min-w-0 max-w-full">
        <Tabs items={CATALOG_SUB_TABS} activeId={subTab} onChange={setSubTab} />
      </div>
      {subTab === 'oral-presets' ? (
        <AdminOralPresetsTab />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[280px_minmax(0,1fr)] gap-4 items-start min-w-0">
          <div className="min-w-0">
            <TemplateListColumn templates={templates} selectedId={activeTemplate.id} keyword={keyword} onKeyword={setKeyword} onSelect={setSelectedId} />
          </div>
          <div className="min-w-0">
            {subTab === 'templates' ? (
              <PromptCompilerColumn template={activeTemplate} publishing={mut.publishing} onPublish={mut.publishTemplate} />
            ) : (
              <TemplateBlueprintColumn template={activeTemplate} groups={groups} onAddMenuItem={mut.addChip} onRequestDeleteMenuItem={setDeleteChipTarget} />
            )}
          </div>
        </div>
      )}
      <ConfirmModal open={Boolean(deleteChipTarget)} title="确认删除菜单芯片" description="删除后该点单芯片将从对应模板或拉框微调面板中移除，全站立即生效。" highlightLabel={deleteChipTarget?.label} confirmText="确认删除芯片" busy={mut.deletingChip} onCancel={() => setDeleteChipTarget(null)} onConfirm={() => deleteChipTarget ? mut.deleteChip(deleteChipTarget.id, () => setDeleteChipTarget(null)) : undefined} />
    </div>
  );
}
