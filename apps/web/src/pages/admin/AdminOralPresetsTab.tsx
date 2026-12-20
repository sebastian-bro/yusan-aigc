// Admin manager for talking-head smart-edit presets, standalone pricing, and system prompts.
import type { CreateOralEditPresetInput, OralEditPreset, UpdateOralEditPresetInput } from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Scissors, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { OralPresetModal } from '../../components/admin/OralPresetModal';
import { ORAL_CATEGORY_LABELS, ORAL_LAYOUT_LABELS, ORAL_STYLE_LABELS } from '../../components/oral-edit/oral-helpers';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { EmptyState } from '../../components/ui/EmptyState';
import { Switch } from '../../components/ui/Switch';
import { oralEditApi } from '../../lib/api-oral-edit';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';

function OralPresetCardRow(props: {
  preset: OralEditPreset;
  onEdit: () => void;
  onToggle: (enabled: boolean) => void;
  onDelete: () => void;
}) {
  const { preset } = props;
  return (
    <div className="p-4 rounded-2xl bg-elevated border border-border-subtle flex flex-col sm:flex-row sm:items-start justify-between gap-3">
      <div className="min-w-0 space-y-1.5 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-bold text-text-primary">{preset.name}</span>
          <Badge tone="neutral">{ORAL_CATEGORY_LABELS[preset.category]}</Badge>
          <Badge tone={preset.costCount === 0 ? 'success' : 'primary'}>
            {preset.costCount === 0 ? '免费' : `消耗 ${preset.costCount} 次口播`}
          </Badge>
          <Badge tone="info">{ORAL_STYLE_LABELS[preset.visualStyle]}</Badge>
          <Badge tone="neutral">{ORAL_LAYOUT_LABELS[preset.layoutMode]}</Badge>
        </div>
        {preset.tagline && <p className="text-xs text-text-secondary leading-relaxed">{preset.tagline}</p>}
        <p className="text-[11px] text-text-muted font-mono line-clamp-2 bg-surface px-2.5 py-1.5 rounded-lg border border-border-subtle">
          {preset.systemPrompt}
        </p>
      </div>
      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
        <Switch checked={preset.enabled} onChange={props.onToggle} ariaLabel={`上架或下架预设 ${preset.name}`} />
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={props.onEdit}>编辑</Button>
          <Button variant="ghost" size="sm" aria-label={`删除口播预设 ${preset.name}`} icon={<Trash2 className="h-3.5 w-3.5 text-danger" />} onClick={props.onDelete} />
        </div>
      </div>
    </div>
  );
}

function useOralPresetMutations(onCloseModal: () => void) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin-oral-presets'] }),
    queryClient.invalidateQueries({ queryKey: ['oral-presets'] }),
  ]);

  const createPreset = async (input: CreateOralEditPresetInput) => {
    setSaving(true);
    try { await oralEditApi.adminCreatePreset(input); await refresh(); onCloseModal(); notifyToast('success', '口播剪辑预设已创建并热更新'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setSaving(false); }
  };

  const updatePreset = async (id: string, input: UpdateOralEditPresetInput) => {
    setSaving(true);
    try { await oralEditApi.adminUpdatePreset(id, input); await refresh(); onCloseModal(); notifyToast('success', '口播剪辑预设已保存生效'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setSaving(false); }
  };

  const toggleEnabled = (preset: OralEditPreset, enabled: boolean) => {
    void oralEditApi.adminUpdatePreset(preset.id, { enabled })
      .then(async () => { await refresh(); notifyToast('info', enabled ? '已上架该口播预设' : '已下架该口播预设'); })
      .catch((e) => notifyToast('error', resolveFriendlyErrorZh(e)));
  };

  const deletePreset = async (id: string, onDone: () => void) => {
    setDeleting(true);
    try { await oralEditApi.adminDeletePreset(id); await refresh(); onDone(); notifyToast('info', '口播剪辑预设已移除'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setDeleting(false); }
  };

  return { saving, deleting, createPreset, updatePreset, toggleEnabled, deletePreset };
}

export function AdminOralPresetsTab() {
  const query = useQuery({ queryKey: ['admin-oral-presets'], queryFn: oralEditApi.adminListPresets, retry: 1 });
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<OralEditPreset | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OralEditPreset | null>(null);
  const mut = useOralPresetMutations(() => setModalOpen(false));
  const presets = query.data ?? [];

  const openCreate = () => { setEditing(null); setModalOpen(true); };
  const openEdit = (preset: OralEditPreset) => { setEditing(preset); setModalOpen(true); };

  return (
    <div className="space-y-4">
      <Card
        title={`口播剪辑专用预设提示词（共 ${presets.length} 套）`}
        subtitle="支持独立设置每套预设的口播计费次数（0 为免费）、默认视觉风格与「AI 剪辑/代码」系统提示词"
        action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>新增口播预设</Button>}
      >
        {presets.length === 0 ? (
          <EmptyState
            icon={<Scissors className="h-6 w-6" />}
            title="暂无口播剪辑预设"
            description="点击上方「新增口播预设」创建代码讲解、商业流程或纯剪气口专用提示词模板。"
            action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>立即创建首个口播预设</Button>}
          />
        ) : (
          <div className="space-y-3">
            {presets.map((preset) => (
              <OralPresetCardRow
                key={preset.id}
                preset={preset}
                onEdit={() => openEdit(preset)}
                onToggle={(enabled) => mut.toggleEnabled(preset, enabled)}
                onDelete={() => setDeleteTarget(preset)}
              />
            ))}
          </div>
        )}
      </Card>
      <OralPresetModal open={modalOpen} preset={editing} saving={mut.saving} onClose={() => setModalOpen(false)} onCreate={mut.createPreset} onUpdate={mut.updatePreset} />
      <ConfirmModal open={Boolean(deleteTarget)} title="确认删除口播剪辑预设" description="删除后用户将无法再选择该口播提示词预设，已有历史成片不受影响。" highlightLabel={deleteTarget?.name} confirmText="确认删除预设" busy={mut.deleting} onCancel={() => setDeleteTarget(null)} onConfirm={() => deleteTarget ? mut.deletePreset(deleteTarget.id, () => setDeleteTarget(null)) : undefined} />
    </div>
  );
}
