import { create } from 'zustand';
import { GoogleOAuthStatus } from '@shared/types';

interface AuthState {
  googleStatus: GoogleOAuthStatus;
  isAccountModalOpen: boolean;
  isSigningIn: boolean;
  authError: string | null;

  openAccountModal: () => void;
  closeAccountModal: () => void;
  clearAuthError: () => void;
  loadAuth: () => Promise<void>;
  saveGoogleClient: (clientId: string, clientSecret?: string) => Promise<void>;
  signInGoogle: (options?: {
    label?: string;
    includeDriveScope?: boolean;
  }) => Promise<boolean>;
  cancelGoogleSignIn: () => Promise<void>;
  switchGoogleAccount: (accountId: string) => Promise<void>;
  setGoogleAccountLabel: (accountId: string, label: string) => Promise<void>;
  signOutGoogleAccount: (accountId: string) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  googleStatus: {
    clientConfigured: false,
    accounts: [],
    activeAccountId: null,
  },
  isAccountModalOpen: false,
  isSigningIn: false,
  authError: null,

  openAccountModal: () => {
    set({ isAccountModalOpen: true, authError: null });
    get().loadAuth();
  },
  closeAccountModal: () => set({ isAccountModalOpen: false }),
  clearAuthError: () => set({ authError: null }),

  loadAuth: async () => {
    try {
      const gStatus = await window.monoagent.auth?.googleStatus?.();
      if (gStatus) set({ googleStatus: gStatus });
    } catch {}
  },

  saveGoogleClient: async (clientId, clientSecret) => {
    try {
      const status = await window.monoagent.auth?.googleSaveClient?.(clientId, clientSecret);
      if (status) {
        set({ googleStatus: status, authError: null });
      }
    } catch (err: any) {
      set({ authError: err?.message || 'Failed to save OAuth client configuration.' });
    }
  },

  signInGoogle: async (options) => {
    set({ isSigningIn: true, authError: null });
    try {
      const res = await window.monoagent.auth?.googleLogin?.(options);
      if (res?.status) {
        set({ googleStatus: res.status });
      }
      if (res?.success) {
        set({ isSigningIn: false, authError: null });
        return true;
      }
      set({
        isSigningIn: false,
        authError: res?.error || 'Google sign-in did not complete.',
      });
      return false;
    } catch (err: any) {
      set({ isSigningIn: false, authError: err?.message || 'Google sign-in failed.' });
      return false;
    }
  },

  cancelGoogleSignIn: async () => {
    try {
      const status = await window.monoagent.auth?.googleCancelLogin?.();
      set({
        isSigningIn: false,
        ...(status ? { googleStatus: status } : {}),
      });
    } catch {
      set({ isSigningIn: false });
    }
  },

  switchGoogleAccount: async (accountId) => {
    try {
      const status = await window.monoagent.auth?.googleSwitchAccount?.(accountId);
      if (status) set({ googleStatus: status });
    } catch {}
  },

  setGoogleAccountLabel: async (accountId, label) => {
    try {
      const status = await window.monoagent.auth?.googleSetLabel?.(accountId, label);
      if (status) set({ googleStatus: status });
    } catch {}
  },

  signOutGoogleAccount: async (accountId) => {
    try {
      const status = await window.monoagent.auth?.googleLogoutAccount?.(accountId);
      if (status) set({ googleStatus: status });
    } catch {}
  },
}));
