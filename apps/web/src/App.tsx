// Root React application coordinating bootstrap branding, URL-synced routing, error recovery, and Shell.
import type { AuthSession, UserProfile } from '@yusan/shared';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import type { NavTab } from './components/layout/nav-types';
import { clearStudioDraft } from './components/studio/studio-draft-storage';
import { Button } from './components/ui/Button';
import { Skeleton } from './components/ui/Skeleton';
import { ToastContainer } from './components/ui/ToastContainer';
import { authApi, publicApi } from './lib/api-endpoints';
import type { StudioPrefillDraft } from './lib/api-types';
import { resolveFriendlyErrorZh } from './lib/error-mapper';
import {
  readAppLocation,
  writeAppLocation,
  type AdminTabId,
  type AppLocationState,
  type StudioStepId,
  type WorkFilter,
} from './lib/url-nav';
import { AuthPage } from './pages/AuthPage';
import { MyWorksPage } from './pages/MyWorksPage';
import { OralEditPage } from './pages/OralEditPage';
import { SetupWizardPage } from './pages/SetupWizardPage';
import { StudioPage } from './pages/StudioPage';
import { AdminConsolePage } from './pages/admin/AdminConsolePage';
import { useAuthStore } from './stores/auth.store';
import { useThemeStore } from './stores/theme.store';

function useSystemThemeListener(): void {
  const syncSystemPreference = useThemeStore((s) => s.syncSystemPreference);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const handler = () => syncSystemPreference();
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [syncSystemPreference]);
}

function useInitialBootstrap() {
  const token = useAuthStore((s) => s.token);
  const setBootstrap = useAuthStore((s) => s.setBootstrap);
  const setUser = useAuthStore((s) => s.setUser);
  const clearSession = useAuthStore((s) => s.clearSession);
  const hydrateBranding = useThemeStore((s) => s.hydrateBranding);
  const [booting, setBooting] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const loadBootstrap = useCallback(async () => {
    setBooting(true);
    setBootstrapError(null);
    try {
      const cfg = await publicApi.getBootstrap();
      setBootstrap(cfg);
      hydrateBranding(cfg.branding);
      if (cfg.initialized && token) {
        try { setUser(await authApi.me()); } catch { clearSession(); }
      }
    } catch (err) {
      setBootstrapError(resolveFriendlyErrorZh(err));
    } finally {
      setBooting(false);
    }
  }, [token, setBootstrap, hydrateBranding, setUser, clearSession]);

  useEffect(() => { void loadBootstrap(); }, []);
  return { booting, bootstrapError, retry: () => void loadBootstrap() };
}

function BootstrapRecoveryScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="min-h-screen bg-canvas text-text-primary flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-surface border border-border-subtle rounded-3xl shadow-card p-7 text-center space-y-4">
        <span className="h-12 w-12 rounded-2xl bg-warning-bg text-warning inline-flex items-center justify-center mx-auto">
          <WifiOff className="h-6 w-6" />
        </span>
        <div className="space-y-1">
          <h1 className="text-base font-bold text-text-primary">暂时无法连接到平台服务</h1>
          <p className="text-xs text-text-muted leading-relaxed">{message}</p>
        </div>
        <Button size="md" icon={<RefreshCw className="h-4 w-4" />} onClick={onRetry} className="w-full">重新连接服务</Button>
      </div>
    </div>
  );
}

function useUrlSyncedNavigation(isAdmin: boolean) {
  const [loc, setLoc] = useState<AppLocationState>(readAppLocation);

  useEffect(() => {
    const onPop = () => setLoc(readAppLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (loc.tab === 'admin' && !isAdmin) {
      const fallback: AppLocationState = { ...loc, tab: 'studio' };
      setLoc(fallback);
      writeAppLocation(fallback, 'replace');
      return;
    }
    writeAppLocation(loc, 'replace');
  }, [loc, isAdmin]);

  const updateLocation = useCallback(
    (updater: (prev: AppLocationState) => AppLocationState) => {
      setLoc((prev) => {
        const raw = updater(prev);
        const safe: AppLocationState = raw.tab === 'admin' && !isAdmin ? { ...raw, tab: 'studio' } : raw;
        writeAppLocation(safe, 'push');
        return safe;
      });
    },
    [isAdmin],
  );

  const selectTab = useCallback((tab: NavTab) => updateLocation((prev) => ({ ...prev, tab })), [updateLocation]);
  const selectStudioStep = useCallback((studioStep: StudioStepId) => updateLocation((prev) => ({ ...prev, tab: 'studio', studioStep })), [updateLocation]);
  const selectAdminTab = useCallback((adminTab: AdminTabId) => updateLocation((prev) => ({ ...prev, tab: 'admin', adminTab })), [updateLocation]);
  const selectWorksFilter = useCallback((worksFilter: WorkFilter) => updateLocation((prev) => ({ ...prev, tab: 'works', worksFilter })), [updateLocation]);

  return { loc, selectTab, selectStudioStep, selectAdminTab, selectWorksFilter };
}

function AuthenticatedWorkspace(props: {
  user: UserProfile;
  onLogout: () => void;
  onFactoryReset: () => void;
}) {
  const isAdmin = props.user.role === 'ADMIN';
  const nav = useUrlSyncedNavigation(isAdmin);
  const [prefill, setPrefill] = useState<StudioPrefillDraft | null>(null);
  const safeTab: NavTab = nav.loc.tab === 'admin' && !isAdmin ? 'studio' : nav.loc.tab;

  return (
    <AppShell
      user={props.user}
      activeTab={safeTab}
      activeStudioStep={nav.loc.studioStep}
      activeAdminTab={nav.loc.adminTab}
      onSelectTab={nav.selectTab}
      onSelectStudioStep={nav.selectStudioStep}
      onSelectAdminTab={nav.selectAdminTab}
      onLogout={props.onLogout}
    >
      {safeTab === 'studio' && (
        <StudioPage
          activeStep={nav.loc.studioStep}
          onSelectStep={nav.selectStudioStep}
          prefill={prefill}
          onConsumePrefill={() => setPrefill(null)}
          onOpenChannels={isAdmin ? () => nav.selectAdminTab('channels') : undefined}
        />
      )}
      {safeTab === 'oral-edit' && (
        <OralEditPage onOpenChannels={isAdmin ? () => nav.selectAdminTab('channels') : undefined} />
      )}
      {safeTab === 'works' && (
        <MyWorksPage
          filter={nav.loc.worksFilter}
          onChangeFilter={nav.selectWorksFilter}
          onGoCreate={(draft) => { if (draft) setPrefill(draft); nav.selectStudioStep(draft ? 'materials' : 'template'); }}
        />
      )}
      {safeTab === 'admin' && isAdmin && (
        <AdminConsolePage activeTab={nav.loc.adminTab} onSelectTab={nav.selectAdminTab} onFactoryReset={props.onFactoryReset} />
      )}
    </AppShell>
  );
}

export function App() {
  useSystemThemeListener();
  const queryClient = useQueryClient();
  const { booting, bootstrapError, retry } = useInitialBootstrap();
  const { user, bootstrap, setSession, setBootstrap, clearSession } = useAuthStore();

  const handleAuthenticated = (session: AuthSession) => {
    setSession(session);
    if (bootstrap && !bootstrap.initialized) setBootstrap({ ...bootstrap, initialized: true });
  };
  const handleLogout = () => {
    clearStudioDraft(user?.id);
    queryClient.clear();
    void authApi.logout().catch(() => undefined);
    clearSession();
  };
  const handleFactoryReset = () => {
    clearStudioDraft(user?.id);
    queryClient.clear();
    clearSession();
    if (bootstrap) setBootstrap({ ...bootstrap, initialized: false });
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-3"><Skeleton className="h-10 w-40 mx-auto" /><Skeleton className="h-44 w-full" /></div>
      </div>
    );
  }
  if (bootstrapError && !bootstrap) return (<><BootstrapRecoveryScreen message={bootstrapError} onRetry={retry} /><ToastContainer /></>);
  if (bootstrap && !bootstrap.initialized) return (<><SetupWizardPage onInitialized={handleAuthenticated} /><ToastContainer /></>);
  if (!user) return (<><AuthPage onAuthenticated={handleAuthenticated} /><ToastContainer /></>);
  return (<><AuthenticatedWorkspace user={user} onLogout={handleLogout} onFactoryReset={handleFactoryReset} /><ToastContainer /></>);
}
