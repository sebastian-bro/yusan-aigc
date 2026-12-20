// Responsive PC left-sidebar + mobile header/bottom-nav application shell with account modals.
import { APP_VERSION, type UserProfile } from '@yusan/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { authApi, purgeApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { useAuthStore } from '../../stores/auth.store';
import { useThemeStore } from '../../stores/theme.store';
import { notifyToast } from '../../stores/toast.store';
import { UserSelfPurgeModal } from '../account/UserSelfPurgeModal';
import { clearStudioDraft } from '../studio/studio-draft-storage';
import { ChangePasswordModal } from './ChangePasswordModal';
import { MobileBottomNav } from './MobileBottomNav';
import { MobileHeaderBar } from './MobileHeaderBar';
import { QuotaDetailModal } from './QuotaDetailModal';
import { SidebarNav } from './SidebarNav';
import type { AdminTabId, NavTab, StudioStepId } from './nav-types';

export interface AppShellProps {
  user: UserProfile;
  activeTab: NavTab;
  activeStudioStep: StudioStepId;
  activeAdminTab: AdminTabId;
  onSelectTab: (tab: NavTab) => void;
  onSelectStudioStep: (step: StudioStepId) => void;
  onSelectAdminTab: (tab: AdminTabId) => void;
  onLogout: () => void;
  children: ReactNode;
}

function useSelfPurgeHandler(userId: string, onClosed: () => void) {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((s) => s.setUser);
  const [purging, setPurging] = useState(false);

  const runSelfPurge = async (password: string, confirmPhrase: string) => {
    setPurging(true);
    try {
      const res = await purgeApi.selfPurge({ mode: 'USER_SELF', password, confirmPhrase });
      clearStudioDraft(userId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workflows'] }),
        queryClient.invalidateQueries({ queryKey: ['oral-projects'] }),
        queryClient.invalidateQueries({ queryKey: ['quota'] }),
        queryClient.invalidateQueries({ queryKey: ['assets'] }),
        queryClient.invalidateQueries({ queryKey: ['voices'] }),
      ]);
      void authApi.me().then(setUser).catch(() => undefined);
      onClosed();
      notifyToast('success', res.summaryZh);
    } catch (err) {
      notifyToast('error', resolveFriendlyErrorZh(err));
    } finally {
      setPurging(false);
    }
  };

  return { purging, runSelfPurge };
}

export function AppShell(props: AppShellProps) {
  const branding = useThemeStore((s) => s.branding);
  const version = useAuthStore((s) => s.bootstrap?.version ?? APP_VERSION);
  const [modal, setModal] = useState<'quota' | 'password' | 'purge' | null>(null);
  const purge = useSelfPurgeHandler(props.user.id, () => setModal(null));

  return (
    <div className="min-h-screen bg-canvas text-text-primary flex flex-col md:flex-row">
      <SidebarNav
        branding={branding}
        user={props.user}
        version={version}
        activeTab={props.activeTab}
        activeStudioStep={props.activeStudioStep}
        activeAdminTab={props.activeAdminTab}
        onSelectTab={props.onSelectTab}
        onSelectStudioStep={props.onSelectStudioStep}
        onSelectAdminTab={props.onSelectAdminTab}
        onOpenQuota={() => setModal('quota')}
        onOpenPassword={() => setModal('password')}
        onOpenPurge={() => setModal('purge')}
        onLogout={props.onLogout}
      />
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <MobileHeaderBar
          branding={branding}
          user={props.user}
          onGoStudio={() => props.onSelectTab('studio')}
          onOpenQuota={() => setModal('quota')}
          onOpenPassword={() => setModal('password')}
          onOpenPurge={() => setModal('purge')}
          onLogout={props.onLogout}
        />
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 md:pb-8">
          {props.children}
        </main>
      </div>
      <MobileBottomNav activeTab={props.activeTab} isAdmin={props.user.role === 'ADMIN'} onSelectTab={props.onSelectTab} />
      <QuotaDetailModal open={modal === 'quota'} onClose={() => setModal(null)} />
      <ChangePasswordModal open={modal === 'password'} onClose={() => setModal(null)} />
      <UserSelfPurgeModal open={modal === 'purge'} purging={purge.purging} onClose={() => setModal(null)} onConfirm={purge.runSelfPurge} />
    </div>
  );
}
