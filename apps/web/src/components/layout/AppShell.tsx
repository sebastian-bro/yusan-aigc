// Responsive application shell composing TopNavBar, MobileBottomNav, QuotaDetail, Password, and SelfPurge modals.
import { APP_VERSION, type UserProfile } from '@yusan/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { purgeApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { useAuthStore } from '../../stores/auth.store';
import { useThemeStore } from '../../stores/theme.store';
import { notifyToast } from '../../stores/toast.store';
import { UserSelfPurgeModal } from '../account/UserSelfPurgeModal';
import { clearStudioDraft } from '../studio/studio-draft-storage';
import { ChangePasswordModal } from './ChangePasswordModal';
import { MobileBottomNav } from './MobileBottomNav';
import { QuotaDetailModal } from './QuotaDetailModal';
import { TopNavBar } from './TopNavBar';
import type { NavTab } from './nav-types';

export interface AppShellProps {
  user: UserProfile;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onLogout: () => void;
  children: ReactNode;
}

function useSelfPurgeHandler(userId: string, onClosed: () => void) {
  const queryClient = useQueryClient();
  const [purging, setPurging] = useState(false);

  const runSelfPurge = async (password: string, confirmPhrase: string) => {
    setPurging(true);
    try {
      const res = await purgeApi.selfPurge({ mode: 'USER_SELF', password, confirmPhrase });
      clearStudioDraft(userId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workflows'] }),
        queryClient.invalidateQueries({ queryKey: ['assets'] }),
        queryClient.invalidateQueries({ queryKey: ['voices'] }),
      ]);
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

export function AppShell({ user, activeTab, onSelectTab, onLogout, children }: AppShellProps) {
  const branding = useThemeStore((s) => s.branding);
  const version = useAuthStore((s) => s.bootstrap?.version ?? APP_VERSION);
  const [modal, setModal] = useState<'quota' | 'password' | 'purge' | null>(null);
  const purge = useSelfPurgeHandler(user.id, () => setModal(null));

  return (
    <div className="min-h-screen bg-canvas text-text-primary flex flex-col">
      <TopNavBar
        branding={branding}
        user={user}
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        onOpenQuota={() => setModal('quota')}
        onOpenPassword={() => setModal('password')}
        onOpenPurge={() => setModal('purge')}
        onLogout={onLogout}
      />
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5 pb-24 md:pb-8">
        {children}
      </main>
      <footer className="hidden md:block text-center text-[11px] text-text-muted py-3 border-t border-border-subtle">
        {branding.siteName} · v{version}
      </footer>
      <MobileBottomNav activeTab={activeTab} isAdmin={user.role === 'ADMIN'} onSelectTab={onSelectTab} />
      <QuotaDetailModal open={modal === 'quota'} onClose={() => setModal(null)} />
      <ChangePasswordModal open={modal === 'password'} onClose={() => setModal(null)} />
      <UserSelfPurgeModal open={modal === 'purge'} purging={purge.purging} onClose={() => setModal(null)} onConfirm={purge.runSelfPurge} />
    </div>
  );
}
