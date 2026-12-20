// Dual visual-card & raw JSON video-code editor with instant Zod validation and Remotion TSX export.
import {
  ORAL_LAYOUT_MODES,
  ORAL_OVERLAY_KINDS,
  OralEditScriptSchema,
  type OralEditOverlay,
  type OralEditProject,
  type OralEditScript,
  type OralLayoutMode,
  type OralOverlayKind,
} from '@yusan/shared';
import { Code2, Download, Layers, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { notifyToast } from '../../stores/toast.store';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import {
  ORAL_LAYOUT_LABELS,
  ORAL_OVERLAY_KIND_LABELS,
  createDefaultOverlay,
  generateRemotionTsxCode,
  parseOralBulletLines,
} from './oral-helpers';

export interface OralScriptEditorProps {
  project: OralEditProject;
  layoutMode: OralLayoutMode;
  script: OralEditScript;
  disabled?: boolean;
  onChangeScript: (next: OralEditScript) => void;
}

const INPUT_CLASS =
  'w-full h-8 px-2.5 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

function OverlayBodyEditor({ ov, disabled, onPatch }: { ov: OralEditOverlay; disabled: boolean; onPatch: (p: Partial<OralEditOverlay>) => void }) {
  if (ov.kind === 'CODE_BLOCK') {
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <input disabled={disabled} value={ov.language ?? 'typescript'} onChange={(e) => onPatch({ language: e.target.value })} placeholder="语言如 typescript/python" className={`${INPUT_CLASS} font-mono`} />
          <input disabled={disabled} value={(ov.highlightLines ?? []).join(',')} onChange={(e) => onPatch({ highlightLines: e.target.value.split(/[,，\s]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 16) })} placeholder="高亮行号如 1,3" className={`${INPUT_CLASS} font-mono`} />
        </div>
        <textarea disabled={disabled} rows={4} value={(ov.codeLines ?? []).join('\n')} onChange={(e) => onPatch({ codeLines: e.target.value.split('\n').slice(0, 16) })} placeholder="每行一条代码（最多 16 行）" className="w-full p-2.5 rounded-lg bg-surface border border-border-subtle font-mono text-[11px] text-text-primary focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60" />
      </div>
    );
  }
  if (ov.kind === 'QUOTE_CALLOUT') {
    return (
      <div className="space-y-2">
        <textarea disabled={disabled} rows={2} value={ov.quote ?? ''} onChange={(e) => onPatch({ quote: e.target.value })} placeholder="输入要重点弹出的金句文案" className="w-full p-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60" />
        <input disabled={disabled} value={ov.caption ?? ''} onChange={(e) => onPatch({ caption: e.target.value })} placeholder="补充注脚（选填）" className={INPUT_CLASS} />
      </div>
    );
  }
  if (ov.kind === 'FLOW_DIAGRAM') {
    const text = (ov.nodes ?? []).map((n) => (n.sub ? `${n.label}|${n.sub}` : n.label)).join('\n');
    return (
      <textarea disabled={disabled} rows={3} value={text} onChange={(e) => onPatch({ nodes: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 8).map((l) => { const [label, sub] = l.split('|'); return { label: (label ?? '').trim() || '步骤', ...(sub?.trim() ? { sub: sub.trim() } : {}) }; }) })} placeholder="每行一个节点，支持 标题|副说明 格式（最多 8 步）" className="w-full p-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60" />
    );
  }
  if (ov.kind === 'METRIC_CARD') {
    const text = (ov.metrics ?? []).map((m) => [m.label, m.value, m.delta ?? ''].filter(Boolean).join('|')).join('\n');
    return (
      <textarea disabled={disabled} rows={3} value={text} onChange={(e) => onPatch({ metrics: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 6).map((l) => { const [label, value, delta] = l.split('|'); return { label: (label ?? '指标').trim(), value: (value ?? '80%').trim(), ...(delta?.trim() ? { delta: delta.trim() } : {}) }; }) })} placeholder="每行一个指标：指标名|数值|变化幅度（如 效率|3倍|+200%）" className="w-full p-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60" />
    );
  }
  const bulletsText = (ov.bullets ?? []).map((b) => `${b.tone === 'negative' ? '- ' : b.tone === 'positive' ? '+ ' : ''}${b.text}`).join('\n');
  return (
    <textarea disabled={disabled} rows={3} value={bulletsText} onChange={(e) => onPatch({ bullets: parseOralBulletLines(e.target.value) })} placeholder="每行一条要点（前缀 + 为正面 ✓，前缀 - 为反面 ✗）" className="w-full p-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60" />
  );
}

function OverlayCardItem(props: {
  ov: OralEditOverlay;
  disabled: boolean;
  onPatch: (p: Partial<OralEditOverlay>) => void;
  onDelete: () => void;
}) {
  const { ov, disabled } = props;
  const handleStartChange = (raw: string) => {
    const nextStart = Math.max(0, Number(raw) || 0);
    props.onPatch(
      nextStart >= ov.endSec
        ? { startSec: nextStart, endSec: Number((nextStart + 0.5).toFixed(1)) }
        : { startSec: nextStart },
    );
  };
  return (
    <div className="p-3 rounded-xl bg-elevated border border-border-subtle space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          <Badge tone="primary">{ORAL_OVERLAY_KIND_LABELS[ov.kind]}</Badge>
          <input disabled={disabled} value={ov.title} onChange={(e) => props.onPatch({ title: e.target.value })} placeholder="卡片标题" className="h-8 px-2.5 rounded-lg bg-surface border border-border-subtle text-xs font-semibold text-text-primary flex-1 min-w-[120px] disabled:opacity-60" />
        </div>
        <Button variant="ghost" size="sm" disabled={disabled} aria-label={`删除插卡 ${ov.title}`} icon={<Trash2 className="h-3.5 w-3.5 text-danger" />} onClick={props.onDelete} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="block space-y-0.5"><span className="text-[10px] text-text-muted">开始(秒)</span><input disabled={disabled} type="number" step="0.5" min={0} value={ov.startSec} onChange={(e) => handleStartChange(e.target.value)} className={INPUT_CLASS} /></label>
        <label className="block space-y-0.5"><span className="text-[10px] text-text-muted">结束(秒)</span><input disabled={disabled} type="number" step="0.5" min={0.5} value={ov.endSec} onChange={(e) => props.onPatch({ endSec: Math.max(ov.startSec + 0.5, Number(e.target.value) || 0.5) })} className={INPUT_CLASS} /></label>
        <label className="block space-y-0.5">
          <span className="text-[10px] text-text-muted">展示位置</span>
          <select disabled={disabled} value={ov.placement} onChange={(e) => props.onPatch({ placement: e.target.value as OralLayoutMode })} className={INPUT_CLASS}>
            {ORAL_LAYOUT_MODES.map((m) => (<option key={m} value={m}>{ORAL_LAYOUT_LABELS[m]}</option>))}
          </select>
        </label>
      </div>
      <OverlayBodyEditor ov={ov} disabled={disabled} onPatch={props.onPatch} />
    </div>
  );
}

function downloadRemotionFile(project: OralEditProject, script: OralEditScript): void {
  const code = generateRemotionTsxCode(project, script);
  const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `oral-edit-${project.id.slice(0, 8)}.remotion.tsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  notifyToast('success', '已导出可运行 Remotion 视频代码 (.tsx)');
}

function ScriptEditorToolbar({ mode, onMode, onExport }: { mode: 'visual' | 'json'; onMode: (m: 'visual' | 'json') => void; onExport: () => void }) {
  const tabCls = (active: boolean) =>
    `min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${active ? 'bg-surface text-primary shadow-sm' : 'text-text-secondary'}`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="inline-flex items-center p-1 rounded-xl bg-muted border border-border-subtle">
        <button type="button" onClick={() => onMode('visual')} className={tabCls(mode === 'visual')}><Layers className="h-3.5 w-3.5" /><span>可视化卡片编辑</span></button>
        <button type="button" onClick={() => onMode('json')} className={tabCls(mode === 'json')}><Code2 className="h-3.5 w-3.5" /><span>视频代码 (JSON)</span></button>
      </div>
      <Button variant="outline" size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={onExport}>导出 Remotion 代码 (.tsx)</Button>
    </div>
  );
}

function AddOverlayBar({
  newKind,
  disabled,
  onKind,
  onAdd,
}: {
  newKind: OralOverlayKind;
  disabled: boolean;
  onKind: (k: OralOverlayKind) => void;
  onAdd: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <select disabled={disabled} value={newKind} onChange={(e) => onKind(e.target.value as OralOverlayKind)} className="h-8 px-2.5 rounded-lg bg-elevated border border-border-subtle text-xs text-text-primary disabled:opacity-60">
        {ORAL_OVERLAY_KINDS.map((k) => (<option key={k} value={k}>{ORAL_OVERLAY_KIND_LABELS[k]}</option>))}
      </select>
      <Button variant="secondary" size="sm" disabled={disabled} icon={<Plus className="h-3.5 w-3.5" />} onClick={onAdd}>添加代码 / 图解插卡</Button>
    </div>
  );
}

export function OralScriptEditor({ project, layoutMode, script, disabled = false, onChangeScript }: OralScriptEditorProps) {
  const [mode, setMode] = useState<'visual' | 'json'>('visual');
  const [rawJson, setRawJson] = useState(() => JSON.stringify(script, null, 2));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [newKind, setNewKind] = useState<OralOverlayKind>('CODE_BLOCK');

  useEffect(() => { if (mode === 'visual') setRawJson(JSON.stringify(script, null, 2)); }, [script, mode]);

  const handleRawJsonChange = (val: string) => {
    if (disabled) return;
    setRawJson(val);
    try {
      const parsed = OralEditScriptSchema.safeParse(JSON.parse(val));
      if (!parsed.success) { setJsonError(parsed.error.issues[0]?.message ?? '视频代码结构不合法'); return; }
      setJsonError(null); onChangeScript(parsed.data);
    } catch { setJsonError('JSON 语法格式有误，请检查引号或括号配对'); }
  };

  const addOverlay = () => {
    if (disabled) return;
    const lastEnd = script.overlays.reduce((m, o) => Math.max(m, o.endSec), 0);
    const next = createDefaultOverlay(newKind, lastEnd + 0.5, project.trimmedDurationSec || project.sourceDurationSec, layoutMode);
    onChangeScript({ ...script, overlays: [...script.overlays, next] });
  };
  const patchOverlay = (id: string, p: Partial<OralEditOverlay>) =>
    !disabled && onChangeScript({ ...script, overlays: script.overlays.map((o) => (o.id === id ? { ...o, ...p } : o)) });

  return (
    <div className="space-y-3">
      <ScriptEditorToolbar mode={mode} onMode={setMode} onExport={() => downloadRemotionFile(project, script)} />
      {mode === 'json' ? (
        <div className="space-y-2">
          <textarea disabled={disabled} rows={14} value={rawJson} onChange={(e) => handleRawJsonChange(e.target.value)} className="w-full p-3 rounded-xl bg-elevated border border-border-subtle font-mono text-[11px] leading-relaxed text-text-primary focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60" />
          {jsonError && <div className="px-3 py-2 rounded-xl bg-danger-bg text-danger text-xs">{jsonError}</div>}
        </div>
      ) : (
        <div className="space-y-2.5">
          {script.overlays.map((ov) => (
            <OverlayCardItem key={ov.id} ov={ov} disabled={disabled} onPatch={(p) => patchOverlay(ov.id, p)} onDelete={() => !disabled && onChangeScript({ ...script, overlays: script.overlays.filter((x) => x.id !== ov.id) })} />
          ))}
          <AddOverlayBar newKind={newKind} disabled={disabled} onKind={setNewKind} onAdd={addOverlay} />
        </div>
      )}
    </div>
  );
}
