// Mobile card list renderer for Admin AI channels preventing narrow-viewport table squishing.
import { getChannelDriverLabel, type Channel } from '@yusan/shared';
import { PlugZap, Trash2 } from 'lucide-react';
import { CAPABILITY_LABELS_ZH } from '../../pages/admin/admin-fallbacks';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';

export interface AdminChannelMobileListProps {
  channels: readonly Channel[];
  testingId: string | null;
  onEdit: (ch: Channel) => void;
  onToggle: (ch: Channel, enabled: boolean) => void;
  onTest: (id: string) => void;
  onDelete: (ch: Channel) => void;
}

function ChannelMobileCard(props: {
  ch: Channel;
  testing: boolean;
  onEdit: () => void;
  onToggle: (v: boolean) => void;
  onTest: () => void;
  onDelete: () => void;
}) {
  const { ch } = props;
  const driverLabel = getChannelDriverLabel(ch.driver);
  const healthTone = ch.healthStatus === 'HEALTHY' ? 'success' : ch.healthStatus === 'DEGRADED' ? 'warning' : 'danger';
  return (
    <div className="p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <button type="button" onClick={props.onEdit} className="text-xs font-semibold text-text-primary hover:text-primary text-left truncate block max-w-full cursor-pointer">
            {ch.name}
          </button>
          <div className="text-[11px] text-text-muted mt-0.5 truncate">
            {CAPABILITY_LABELS_ZH[ch.capability]} · {ch.modelId} · {ch.apiKeyMask}
          </div>
        </div>
        <Switch checked={ch.enabled} onChange={props.onToggle} ariaLabel={`启用或停用渠道 ${ch.name}`} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-secondary">
        <Badge tone="neutral" className="max-w-full"><span className="truncate" title={driverLabel}>{driverLabel}</span></Badge>
        <Badge tone={healthTone}>{ch.healthStatus}{ch.lastLatencyMs ? ` · ${ch.lastLatencyMs}ms` : ''}</Badge>
        <span className="ml-auto">权重 {ch.weight} · 并发 {ch.maxConcurrency}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Button variant="outline" size="sm" loading={props.testing} icon={<PlugZap className="h-3 w-3" />} onClick={props.onTest}>测通</Button>
        <Button variant="ghost" size="sm" onClick={props.onEdit}>配置</Button>
        <Button variant="ghost" size="sm" aria-label={`删除渠道 ${ch.name}`} icon={<Trash2 className="h-3.5 w-3.5 text-danger" />} onClick={props.onDelete} className="ml-auto" />
      </div>
    </div>
  );
}

export function AdminChannelMobileList(props: AdminChannelMobileListProps) {
  return (
    <div className="divide-y divide-border-subtle">
      {props.channels.map((ch) => (
        <ChannelMobileCard
          key={ch.id}
          ch={ch}
          testing={props.testingId === ch.id}
          onEdit={() => props.onEdit(ch)}
          onToggle={(v) => props.onToggle(ch, v)}
          onTest={() => props.onTest(ch.id)}
          onDelete={() => props.onDelete(ch)}
        />
      ))}
    </div>
  );
}
