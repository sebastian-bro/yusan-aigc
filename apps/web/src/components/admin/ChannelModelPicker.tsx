// Model ID input with live remote model-list fetch trigger and searchable inline selection picker.
import type { FetchChannelModelsResult, RemoteModelItem } from '@yusan/shared';
import { Check, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '../ui/Badge';
import { CHANNEL_INPUT_CLASS } from './ChannelCapabilitySections';

export interface ChannelModelPickerProps {
  modelId: string;
  fetching: boolean;
  remoteResult: FetchChannelModelsResult | null;
  onModelIdChange: (nextModelId: string) => void;
  onFetchModels: () => void;
  onClearRemoteModels: () => void;
}

export function filterRemoteModels(models: readonly RemoteModelItem[], query: string): RemoteModelItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...models];
  return models.filter(
    (item) =>
      item.id.toLowerCase().includes(q) ||
      (item.label?.toLowerCase().includes(q) ?? false) ||
      (item.ownedBy?.toLowerCase().includes(q) ?? false),
  );
}

function RemoteModelsNotice({ result, onClear }: { result: FetchChannelModelsResult; onClear: () => void }) {
  const toneClass = !result.ok
    ? 'bg-danger-bg text-danger border-danger/30'
    : !result.supported
      ? 'bg-warning-bg text-warning border-warning/30'
      : 'bg-info-bg text-info border-transparent';
  return (
    <div className={`p-2.5 rounded-xl border text-xs flex items-start justify-between gap-2 ${toneClass}`}>
      <span className="min-w-0 break-words leading-relaxed">
        {result.messageZh}
        {result.statusCode ? ` · HTTP ${result.statusCode}` : ''}
      </span>
      <button
        type="button"
        onClick={onClear}
        aria-label="关闭模型拉取提示"
        className="h-6 w-6 rounded-full inline-flex items-center justify-center opacity-75 hover:opacity-100 shrink-0 cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function RemoteModelOptionRow(props: { item: RemoteModelItem; selected: boolean; onSelect: () => void }) {
  const { item, selected } = props;
  const meta = [item.label && item.label !== item.id ? item.label : '', item.ownedBy ?? '']
    .filter(Boolean)
    .join(' · ');
  return (
    <button
      type="button"
      onClick={props.onSelect}
      className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
        selected
          ? 'bg-primary-soft/75 border-primary-border text-primary'
          : 'bg-surface border-border-subtle text-text-primary hover:border-border-strong'
      }`}
    >
      <div className="min-w-0">
        <div className="font-mono text-[11px] font-medium truncate">{item.id}</div>
        {meta && <div className="text-[10px] text-text-muted truncate mt-0.5">{meta}</div>}
      </div>
      {selected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
    </button>
  );
}

function RemoteModelsListCard(props: {
  result: FetchChannelModelsResult;
  modelId: string;
  onSelectModel: (id: string) => void;
  onClear: () => void;
}) {
  const [keyword, setKeyword] = useState('');
  useEffect(() => { setKeyword(''); }, [props.result]);
  const visible = filterRemoteModels(props.result.models, keyword);

  return (
    <div className="bg-elevated border border-border-subtle rounded-xl p-2.5 space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold text-text-primary truncate">已拉取 {props.result.models.length} 个可用模型</span>
          <Badge tone="success">{props.result.latencyMs}ms</Badge>
        </div>
        <button type="button" onClick={props.onClear} aria-label="收起模型列表" className="h-6 w-6 rounded-full inline-flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-muted shrink-0 cursor-pointer">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="relative">
        <Search className="h-3.5 w-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input type="text" value={keyword} onChange={(e) => setKeyword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} placeholder="搜索模型 ID，如 claude / gpt / gemini / veo..." className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />
      </div>
      <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
        {visible.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-text-muted">未找到匹配「{keyword.trim()}」的模型，请调整关键词或直接手动填写。</div>
        ) : (
          visible.map((item) => (
            <RemoteModelOptionRow key={item.id} item={item} selected={item.id === props.modelId.trim()} onSelect={() => props.onSelectModel(item.id)} />
          ))
        )}
      </div>
    </div>
  );
}

export function ChannelModelPicker(props: ChannelModelPickerProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-text-secondary">模型 ID</span>
        <button
          type="button"
          disabled={props.fetching}
          onClick={props.onFetchModels}
          className="inline-flex items-center gap-1 min-h-[28px] px-2.5 py-1 rounded-lg bg-primary-soft text-primary border border-primary-border text-[11px] font-medium hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3 w-3 ${props.fetching ? 'animate-spin' : ''}`} />
          <span>{props.fetching ? '拉取中...' : '拉取模型'}</span>
        </button>
      </div>
      <input
        value={props.modelId}
        onChange={(e) => props.onModelIdChange(e.target.value)}
        placeholder="model-id（可手动输入或点击上方拉取）"
        className={CHANNEL_INPUT_CLASS}
      />
      {props.remoteResult &&
        (props.remoteResult.models.length > 0 ? (
          <RemoteModelsListCard
            result={props.remoteResult}
            modelId={props.modelId}
            onSelectModel={props.onModelIdChange}
            onClear={props.onClearRemoteModels}
          />
        ) : (
          <RemoteModelsNotice result={props.remoteResult} onClear={props.onClearRemoteModels} />
        ))}
    </div>
  );
}
