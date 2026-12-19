// Admin Security & Atomic Data Purge tab displaying live service health and dual-verified purge panel.
import { APP_VERSION } from '@yusan/shared';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Server } from 'lucide-react';
import { AtomicPurgePanel } from '../../components/admin/AtomicPurgePanel';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { publicApi } from '../../lib/api-endpoints';
import { useAuthStore } from '../../stores/auth.store';

const DEFAULT_SERVICE_NAMES = ['api', 'database', 'redis', 'storage'] as const;

export function resolveHealthEntries(
  isLoading: boolean,
  isError: boolean,
  services?: Record<string, string>,
): Array<[string, string]> {
  if (isLoading) return DEFAULT_SERVICE_NAMES.map((name) => [name, 'checking']);
  if (isError) return DEFAULT_SERVICE_NAMES.map((name) => [name, 'down']);
  if (services && Object.keys(services).length > 0) return Object.entries(services);
  return DEFAULT_SERVICE_NAMES.map((name) => [name, 'unknown']);
}

export function formatHealthBadge(state: string): { tone: BadgeTone; label: string } {
  const normalized = state.toLowerCase();
  if (normalized === 'checking') return { tone: 'neutral', label: '检测中' };
  if (normalized === 'sqlite') return { tone: 'success', label: 'SQLite 内置' };
  if (normalized === 'embedded') return { tone: 'success', label: '内置运行' };
  if (normalized === 'local') return { tone: 'success', label: '本地运行' };
  if (normalized === 'up' || normalized === 'ok' || normalized === 'healthy') {
    return { tone: 'success', label: '正常' };
  }
  if (normalized === 'down' || normalized === 'error' || normalized === 'unhealthy') {
    return { tone: 'danger', label: '异常' };
  }
  return { tone: 'warning', label: '未知' };
}

export function AdminSecurityPurgeTab({ onFactoryReset }: { onFactoryReset: () => void }) {
  const healthQuery = useQuery({ queryKey: ['api-health'], queryFn: publicApi.getHealth, retry: 1 });
  const version = useAuthStore((s) => s.bootstrap?.version ?? APP_VERSION);
  const entries = resolveHealthEntries(healthQuery.isPending, healthQuery.isError, healthQuery.data?.services);

  return (
    <div className="space-y-5">
      <Card
        title="服务运行健康检查"
        subtitle="实时探测 API、数据库、事件总线与存储运行状态（支持内置独立模式与集群模式）"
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {entries.map(([name, state]) => {
            const badge = formatHealthBadge(state);
            return (
              <div key={name} className="p-3 rounded-xl bg-elevated border border-border-subtle flex items-center justify-between gap-2 min-w-0">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-primary uppercase min-w-0">
                  <Server className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="truncate">{name}</span>
                </span>
                <Badge tone={badge.tone}>{badge.label}</Badge>
              </div>
            );
          })}
        </div>
      </Card>
      <AtomicPurgePanel onFactoryReset={onFactoryReset} />
    </div>
  );
}
