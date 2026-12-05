import { create } from 'zustand';
import { UserAccount, DriveStorageQuota, CloudProject, CloudSyncEvent } from '@shared/types';
import { useWorkspaceStore } from './workspaceStore';

interface CloudDriveState {
  currentUser: UserAccount | null;
  usersList: UserAccount[];
  quota: DriveStorageQuota | null;
  cloudProjects: CloudProject[];
  isSyncing: boolean;
  syncProgress: CloudSyncEvent | null;
  autoSyncEnabled: boolean;
  activeTenantFilter: string;
  isAuthModalOpen: boolean;

  fetchStatus: () => Promise<void>;
  switchUser: (userId: string) => Promise<void>;
  createUser: (data: { username: string; displayName: string; email: string; role?: 'owner' | 'user' }) => Promise<boolean>;
  syncCurrentProject: () => Promise<{ success: boolean; syncedCount: number; error?: string }>;
  downloadProject: (tenantId: string, projectName: string) => Promise<boolean>;
  setAutoSyncEnabled: (enabled: boolean) => void;
  setActiveTenantFilter: (filter: string) => void;
  setAuthModalOpen: (open: boolean) => void;
}

export const useCloudDriveStore = create<CloudDriveState>((set, get) => ({
  currentUser: null,
  usersList: [],
  quota: null,
  cloudProjects: [],
  isSyncing: false,
  syncProgress: null,
  autoSyncEnabled: true,
  activeTenantFilter: 'all',
  isAuthModalOpen: false,

  fetchStatus: async () => {
    try {
      const status = await window.monoagent.cloudDrive.getStatus();
      const user = await window.monoagent.auth.getCurrentUser();
      const users = await window.monoagent.auth.listUsers();
      const projects = await window.monoagent.cloudDrive.listProjects();

      set({
        currentUser: user,
        usersList: users,
        quota: status.quota,
        cloudProjects: projects,
      });
    } catch (e) {
      console.error('[CloudDriveStore] fetchStatus error:', e);
    }
  },

  switchUser: async (userId: string) => {
    try {
      const res = await window.monoagent.auth.switchUser(userId);
      if (res?.success) {
        await get().fetchStatus();
      }
    } catch (e) {
      console.error('[CloudDriveStore] switchUser error:', e);
    }
  },

  createUser: async (data) => {
    try {
      const res = await window.monoagent.auth.createUser(data);
      if (res?.success) {
        await get().fetchStatus();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  },

  syncCurrentProject: async () => {
    const activeProject = useWorkspaceStore.getState().activeProject;
    if (!activeProject?.path) {
      return { success: false, syncedCount: 0, error: 'No workspace folder open.' };
    }

    set({ isSyncing: true });
    try {
      const res = await window.monoagent.cloudDrive.syncProject(activeProject.path, activeProject.name);
      await get().fetchStatus();
      return res;
    } catch (e: any) {
      return { success: false, syncedCount: 0, error: e?.message || String(e) };
    } finally {
      set({ isSyncing: false, syncProgress: null });
    }
  },

  downloadProject: async (tenantId: string, projectName: string) => {
    try {
      const activeProject = useWorkspaceStore.getState().activeProject;
      const targetDir = activeProject?.path || '';
      if (!targetDir) return false;
      const res = await window.monoagent.cloudDrive.downloadProject(tenantId, projectName, targetDir);
      if (res?.success) {
        await useWorkspaceStore.getState().refreshFileTree();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  },

  setAutoSyncEnabled: (enabled) => set({ autoSyncEnabled: enabled }),
  setActiveTenantFilter: (filter) => set({ activeTenantFilter: filter }),
  setAuthModalOpen: (open) => set({ isAuthModalOpen: open }),
}));
