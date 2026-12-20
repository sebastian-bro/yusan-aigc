// Admin Create/Edit modal for talking-head smart-edit presets with standalone pricing and systemPrompt.
import {
  ORAL_EDIT_STYLES,
  ORAL_LAYOUT_MODES,
  ORAL_PRESET_CATEGORIES,
  type CreateOralEditPresetInput,
  type OralEditPreset,
  type OralEditStyle,
  type OralLayoutMode,
  type OralPresetCategory,
  type UpdateOralEditPresetInput,
} from '@yusan/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { notifyToast } from '../../stores/toast.store';
import { ORAL_CATEGORY_LABELS, ORAL_LAYOUT_LABELS, ORAL_STYLE_LABELS } from '../oral-edit/oral-helpers';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Switch } from '../ui/Switch';

export interface OralPresetModalProps {
  open: boolean;
  preset: OralEditPreset | null;
  saving: boolean;
  onClose: () => void;
  onCreate: (input: CreateOralEditPresetInput) => Promise<void>;
  onUpdate: (id: string, input: UpdateOralEditPresetInput) => Promise<void>;
}

const INPUT_CLASS =
  'w-full h-9 px-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

interface PresetFormState {
  name: string;
  slug: string;
  category: OralPresetCategory;
  tagline: string;
  visualStyle: OralEditStyle;
  layoutMode: OralLayoutMode;
  costCount: number;
  sortOrder: number;
  defaultCutSilence: boolean;
  defaultEnableSubtitle: boolean;
  enabled: boolean;
  systemPrompt: string;
}

function toPresetForm(preset: OralEditPreset | null): PresetFormState {
  return {
    name: preset?.name ?? '',
    slug: preset?.slug ?? '',
    category: preset?.category ?? 'TECH_CODE',
    tagline: preset?.tagline ?? '',
    visualStyle: preset?.visualStyle ?? 'TECH_DARK',
    layoutMode: preset?.layoutMode ?? 'BOTTOM_CARD',
    costCount: preset?.costCount ?? 1,
    sortOrder: preset?.sortOrder ?? 10,
    defaultCutSilence: preset?.defaultCutSilence ?? true,
    defaultEnableSubtitle: preset?.defaultEnableSubtitle ?? true,
    enabled: preset?.enabled ?? true,
    systemPrompt: preset?.systemPrompt ?? '',
  };
}

function PresetMetaGrid({ form, isEditing, onPatch }: { form: PresetFormState; isEditing: boolean; onPatch: (p: Partial<PresetFormState>) => void }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">预设名称</span>
        <input required maxLength={60} value={form.name} onChange={(e) => onPatch({ name: e.target.value })} placeholder="例如：极客代码拆解" className={INPUT_CLASS} />
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">唯一标识 slug（小写字母/数字/短横线）</span>
        <input required disabled={isEditing} pattern="[a-z0-9-]{2,64}" value={form.slug} onChange={(e) => onPatch({ slug: e.target.value.toLowerCase() })} placeholder="tech-code-explain" className={`${INPUT_CLASS} disabled:opacity-60 font-mono`} />
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">所属分类</span>
        <select value={form.category} onChange={(e) => onPatch({ category: e.target.value as OralPresetCategory })} className={INPUT_CLASS}>
          {ORAL_PRESET_CATEGORIES.map((c) => (<option key={c} value={c}>{ORAL_CATEGORY_LABELS[c]}</option>))}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">默认视觉主题</span>
        <select value={form.visualStyle} onChange={(e) => onPatch({ visualStyle: e.target.value as OralEditStyle })} className={INPUT_CLASS}>
          {ORAL_EDIT_STYLES.map((s) => (<option key={s} value={s}>{ORAL_STYLE_LABELS[s]}</option>))}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">默认卡片排版</span>
        <select value={form.layoutMode} onChange={(e) => onPatch({ layoutMode: e.target.value as OralLayoutMode })} className={INPUT_CLASS}>
          {ORAL_LAYOUT_MODES.map((m) => (<option key={m} value={m}>{ORAL_LAYOUT_LABELS[m]}</option>))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">口播定价（0=免费）</span>
          <input type="number" min={0} max={50} required value={form.costCount} onChange={(e) => onPatch({ costCount: Number(e.target.value) })} className={INPUT_CLASS} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">排序权重</span>
          <input type="number" min={0} max={1000} value={form.sortOrder} onChange={(e) => onPatch({ sortOrder: Number(e.target.value) })} className={INPUT_CLASS} />
        </label>
      </div>
    </div>
  );
}

export function OralPresetModal(props: OralPresetModalProps) {
  const [form, setForm] = useState<PresetFormState>(() => toPresetForm(props.preset));
  useEffect(() => { setForm(toPresetForm(props.preset)); }, [props.preset, props.open]);
  const patch = (p: Partial<PresetFormState>) => setForm((prev) => ({ ...prev, ...p }));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { notifyToast('warning', '请填写预设名称'); return; }
    if (!props.preset && !/^[a-z0-9-]{2,64}$/.test(form.slug.trim())) { notifyToast('warning', 'slug 需为 2~64 位小写字母、数字或短横线'); return; }
    if (form.systemPrompt.trim().length < 10) { notifyToast('warning', '专用系统提示词至少填写 10 个字符'); return; }
    const payload = {
      name: form.name.trim(), category: form.category, tagline: form.tagline.trim(),
      visualStyle: form.visualStyle, layoutMode: form.layoutMode,
      costCount: Math.max(0, Math.min(50, Math.round(form.costCount))),
      sortOrder: Math.max(0, Math.min(1000, Math.round(form.sortOrder))),
      defaultCutSilence: form.defaultCutSilence, defaultEnableSubtitle: form.defaultEnableSubtitle,
      enabled: form.enabled, systemPrompt: form.systemPrompt.trim(),
    };
    if (props.preset) await props.onUpdate(props.preset.id, payload);
    else await props.onCreate({ ...payload, slug: form.slug.trim() });
  };

  return (
    <Modal open={props.open} maxWidthClass="max-w-2xl" title={props.preset ? `编辑口播预设 · ${props.preset.name}` : '新增口播剪辑预设提示词'} subtitle="配置口播剪辑独立计费次数、默认风格与「AI 剪辑/代码」专用系统提示词" onClose={props.onClose}>
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <PresetMetaGrid form={form} isEditing={Boolean(props.preset)} onPatch={patch} />
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">一句话卖点简介（展示在用户选择卡）</span>
          <input maxLength={160} value={form.tagline} onChange={(e) => patch({ tagline: e.target.value })} placeholder="自动提炼技术代码逻辑，弹出高亮代码卡与架构流程图" className={INPUT_CLASS} />
        </label>
        <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-elevated border border-border-subtle">
          <Switch checked={form.defaultCutSilence} onChange={(v) => patch({ defaultCutSilence: v })} label="默认开启去气口" />
          <Switch checked={form.defaultEnableSubtitle} onChange={(v) => patch({ defaultEnableSubtitle: v })} label="默认开启字幕" />
          <Switch checked={form.enabled} onChange={(v) => patch({ enabled: v })} label="上架全站可见" />
        </div>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">专用系统提示词 systemPrompt（控制 AI 如何拆解口播并生成代码/图解卡片）</span>
          <textarea required minLength={10} maxLength={8000} rows={7} value={form.systemPrompt} onChange={(e) => patch({ systemPrompt: e.target.value })} placeholder="你是专业科技口播视频导演，请根据说话人的口播内容与时间轴，输出结构化代码高亮卡与流程图解..." className="w-full p-3 rounded-xl bg-elevated border border-border-subtle text-xs leading-relaxed text-text-primary font-mono focus:outline-none focus:ring-2 focus:ring-ring" />
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={props.onClose}>取消</Button>
          <Button type="submit" loading={props.saving}>保存口播预设</Button>
        </div>
      </form>
    </Modal>
  );
}
