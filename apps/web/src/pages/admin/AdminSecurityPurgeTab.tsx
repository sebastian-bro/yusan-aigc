// Admin Security & Atomic Data Purge tab displaying live cluster health and dual-verified purge panel.
import { APP_VERSION } from '@yusan/shared';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Server } from 'lucide-react';
import { AtomicPurgePanel } from '../../components/admin/AtomicPurgePanel';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { publicApi } from '../../lib/api-endpoints';
import { useAuthStore } from '../../stores/auth.store';

export function AdminSecurityPurgeTab({ onFactoryReset }: { onFactoryReset: () => void }) {
  const healthQuery = useQuery({ queryKey: ['api-health'], queryFn: publicApi.getHealth, retry: 1 });
  const version = useAuthStore((s) => s.bootstrap?.version ?? APP_VERSION);
  const services = healthQuery.data?.services ?? { api: 'up', database: 'up', redis: 'up', storage: 'up' };

  return (
    <div className="space-y-5">
      <Card
        title="服务运行健康检查"
        subtitle="所有运行时服务与端口均采用独立隔离命名空间，与宿主机其他项目零冲突"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">当前版本 v{version}</Badge>
            {healthQuery.data?.dbSchemaVersion !== undefined && (
              <Badge tone="neutral">Schema v{healthQuery.data.dbSchemaVersion}</Badge>
            )}
            <Button variant="outline" size="sm" loading={healthQuery.isFetching} icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void healthQuery.refetch()}>
              刷新状态
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {Object.entries(services).map(([name, state]) => {
            const healthy = state === 'up' || state === 'ok' || state === 'healthy' || state === 'sandbox';
            return (
              <div key={name} className="p-3 rounded-xl bg-elevated border border-border-subtle flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-primary uppercase">
                  <Server className="h-3.5 w-3.5 text-primary" />
                  <span>{name}</span>
                </span>
                <Badge tone={healthy ? 'success' : 'danger'}>{state}</Badge>
              </div>
            );
          })}
        </div>
      </Card>
      <AtomicPurgePanel onFactoryReset={onFactoryReset} />
    </div>
  );
}
