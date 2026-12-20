// Zustand store holding access token, two-role UserProfile, and public bootstrap configuration.
import type { AuthSession, PublicBootstrapConfig, UserProfile } from '@yusan/shared';
import { create } from 'zustand';
import { getStoredToken, setStoredToken } from '../lib/api-client';

interface AuthState {
  token: string | null;
  user: UserProfile | null;
  bootstrap: PublicBootstrapConfig | null;
  setBootstrap: (config: PublicBootstrapConfig) => void;
  setSession: (session: AuthSession) => void;
  setUser: (user: UserProfile) => void;
  patchUser: (patch: Partial<UserProfile>) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: getStoredToken(),
  user: null,
  bootstrap: null,
  setBootstrap: (bootstrap) => set({ bootstrap }),
  setSession: (session) => {
    setStoredToken(session.accessToken);
    set({ token: session.accessToken, user: session.user });
  },
  setUser: (user) => set({ user }),
  patchUser: (patch) =>
    set((state) => ({
      user: state.user ? { ...state.user, ...patch } : null,
    })),
  clearSession: () => {
    setStoredToken(null);
    set({ token: null, user: null });
  },
}));

export function formatVideoQuotaLabel(
  user: Pick<UserProfile, 'videoQuotaRemaining' | 'videoQuotaUnlimited'>,
): string {
  return user.videoQuotaUnlimited ? '不限次数' : `剩余 ${user.videoQuotaRemaining} 次`;
}

export function formatOralEditQuotaLabel(
  user: Pick<UserProfile, 'oralEditQuotaRemaining' | 'oralEditQuotaUnlimited'>,
): string {
  return user.oralEditQuotaUnlimited ? '口播不限' : `口播 ${user.oralEditQuotaRemaining} 次`;
}
