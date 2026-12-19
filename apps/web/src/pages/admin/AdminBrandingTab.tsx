// Admin Site & Branding tab: live site name/logo upload, global theme palettes, and compact KPI overview.
import {
  DEFAULT_SITE_NAME,
  DEFAULT_SITE_SUBTITLE,
  type AdminOverviewStats,
  type SiteBranding,
} from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Film, Save, Trash2, Upload, Users, Wallet } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { SiteBrandLogo } from '../../components/ui/BrandEmblem';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PaletteSwatches, ThemeModeToggle } from '../../components/ui/ThemeControls';
import { adminApi } from '../../lib/api-admin';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { useThemeStore } from '../../stores/theme.store';
import { notifyToast } from '../../stores/toast.store';
import { EMPTY_ADMIN_OVERVIEW } from './admin-fallbacks';

const INPUT_CLASS =
  'w-full h-10 px-3.5 rounded-xl bg-elevated border border-border-subtle text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

function OverviewKpiStrip({ stats }: { stats: AdminOverviewStats }) {
  const cards = [
    { icon: Users, label: '平台用户（总计 / 活跃）', val: `${stats.totalUsers} / ${stats.activeUsers}` },
    { icon: Film, label: '今日 / 累计成片', val: `${stats.todayVideos} / ${stats.totalVideos}` },
    { icon: Activity, label: 'AI 渠道在线率', val: `${stats.channelAvailabilityPct.toFixed(0)}%` },
    { icon: Wallet, label: '全站已用 / 剩余次数', val: `${stats.totalQuotaUsed} / ${stats.totalQuotaRemaining}` },
  ] as const;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {cards.map((c) => {
        const Icon = c.icon;
        return (
          <div key={c.label} className="p-4 rounded-2xl bg-surface border border-border-subtle shadow-card flex items-center gap-3">
            <span className="h-10 w-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] text-text-muted truncate">{c.label}</div>
              <div className="text-lg font-bold text-text-primary font-mono">{c.val}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function LogoUploadRow(props: {
  siteName: string;
  logoUrl: string;
  uploading: boolean;
  onChangeUrl: (val: string) => void;
  onUploadFile: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) props.onUploadFile(file);
    e.target.value = '';
  };

  return (
    <div className="p-4 rounded-2xl bg-elevated border border-border-subtle flex flex-col sm:flex-row sm:items-center gap-4">
      <SiteBrandLogo logoUrl={props.logoUrl.trim() || null} siteName={props.siteName || DEFAULT_SITE_NAME} size={56} />
      <div className="flex-1 space-y-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" loading={props.uploading} icon={<Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
            本地上传 Logo 图片
          </Button>
          {props.logoUrl && (
            <Button variant="ghost" size="sm" icon={<Trash2 className="h-3.5 w-3.5 text-danger" />} onClick={() => props.onChangeUrl('')}>
              恢复默认图标
            </Button>
          )}
          <span className="text-[11px] text-text-muted">支持 PNG / JPG / WebP（魔数校验，禁止 SVG/HTML），上传后侧边栏与登录页实时生效</span>
        </div>
        <input
          type="text"
          value={props.logoUrl}
          onChange={(e) => props.onChangeUrl(e.target.value)}
          placeholder="或直接填写网站 Logo 图片链接（留空则使用默认几何图标）"
          className="w-full h-9 px-3 rounded-xl bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFile} className="hidden" />
      </div>
    </div>
  );
}

function useBrandingActions(onSynced: (b: SiteBranding) => void) {
  const queryClient = useQueryClient();
  const setBranding = useThemeStore((s) => s.setBranding);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const syncStore = async (updated: SiteBranding) => {
    setBranding(updated);
    onSynced(updated);
    await queryClient.invalidateQueries({ queryKey: ['admin-branding'] });
  };

  const uploadLogo = async (file: File) => {
    setUploadingLogo(true);
    try {
      const res = await adminApi.uploadLogo(file);
      await syncStore(res.branding);
      notifyToast('success', '网站 Logo 已上传并实时生效');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setUploadingLogo(false); }
  };

  const saveBranding = async (input: { siteName: string; siteSubtitle: string; logoUrl: string; footerText: string }) => {
    setSaving(true);
    try {
      const { mode, palette } = useThemeStore.getState();
      const updated = await adminApi.updateBranding({
        siteName: input.siteName.trim() || DEFAULT_SITE_NAME,
        siteSubtitle: input.siteSubtitle.trim(),
        logoUrl: input.logoUrl.trim() || null,
        footerText: input.footerText.trim(),
        defaultThemeMode: mode,
        defaultThemePalette: palette,
      });
      await syncStore(updated);
      notifyToast('success', '网站品牌与全局主题配置已保存生效');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setSaving(false); }
  };

  return { saving, uploadingLogo, uploadLogo, saveBranding };
}

export function AdminBrandingTab() {
  const overviewQuery = useQuery({ queryKey: ['admin-overview'], queryFn: adminApi.getOverview });
  const brandingQuery = useQuery({ queryKey: ['admin-branding'], queryFn: adminApi.getBranding });
  const current = useThemeStore((s) => s.branding);
  const [siteName, setSiteName] = useState(current.siteName);
  const [siteSubtitle, setSiteSubtitle] = useState(current.siteSubtitle);
  const [logoUrl, setLogoUrl] = useState(current.logoUrl ?? '');
  const [footerText, setFooterText] = useState(current.footerText);

  const hydrateFields = (b: SiteBranding) => {
    setSiteName(b.siteName); setSiteSubtitle(b.siteSubtitle);
    setLogoUrl(b.logoUrl ?? ''); setFooterText(b.footerText);
  };

  useEffect(() => {
    if (brandingQuery.data) hydrateFields(brandingQuery.data);
  }, [brandingQuery.data]);

  const act = useBrandingActions(hydrateFields);

  return (
    <div className="space-y-5">
      <OverviewKpiStrip stats={overviewQuery.data ?? EMPTY_ADMIN_OVERVIEW} />
      <Card title="网站名称与 Logo 配置" subtitle="登录页、侧边栏品牌区与浏览器标题同步生效">
        <div className="space-y-4">
          <LogoUploadRow siteName={siteName} logoUrl={logoUrl} uploading={act.uploadingLogo} onChangeUrl={setLogoUrl} onUploadFile={(f) => void act.uploadLogo(f)} />
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">网站名称</span><input value={siteName} onChange={(e) => setSiteName(e.target.value)} placeholder={DEFAULT_SITE_NAME} className={INPUT_CLASS} /></label>
            <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">网站副标题</span><input value={siteSubtitle} onChange={(e) => setSiteSubtitle(e.target.value)} placeholder={DEFAULT_SITE_SUBTITLE} className={INPUT_CLASS} /></label>
            <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">登录页底部版权文案</span><input value={footerText} onChange={(e) => setFooterText(e.target.value)} placeholder={`选填，例如：© 2026 ${DEFAULT_SITE_NAME}`} className={INPUT_CLASS} /></label>
          </div>
        </div>
      </Card>
      <Card title="全局默认浅/深外观与品牌主题色系" subtitle="点击下方色块可实时预览，点击「保存品牌与主题配置」下发全站">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-medium text-text-secondary">默认外观模式</span>
            <ThemeModeToggle />
          </div>
          <PaletteSwatches showLabels />
          <div className="flex justify-end pt-2 border-t border-border-subtle">
            <Button size="md" loading={act.saving} icon={<Save className="h-4 w-4" />} onClick={() => void act.saveBranding({ siteName, siteSubtitle, logoUrl, footerText })}>
              保存品牌与主题配置
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
