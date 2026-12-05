import React, { useEffect, useState } from 'react';
import {
  Cloud,
  HardDrive,
  RefreshCw,
  FolderSync,
  ShieldCheck,
  User,
  Users,
  Download,
  CheckCircle2,
  AlertCircle,
  FileCode,
  ExternalLink,
  ChevronRight,
  Database,
  Lock,
  Sparkles,
} from 'lucide-react';
import { useCloudDriveStore } from '../../store/cloudDriveStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

export const CloudDrivePanel: React.FC = () => {
  const {
    currentUser,
    usersList,
    quota,
    cloudProjects,
    isSyncing,
    syncProgress,
    autoSyncEnabled,
    activeTenantFilter,
    fetchStatus,
    syncCurrentProject,
    downloadProject,
    setAutoSyncEnabled,
    setActiveTenantFilter,
    setAuthModalOpen,
  } = useCloudDriveStore();

  const { activeProject } = useWorkspaceStore();
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    fetchStatus();
    const unsub = window.monoagent.cloudDrive.onSyncEvent((evt: any) => {
      useCloudDriveStore.setState({ syncProgress: evt });
    });
    return () => unsub();
  }, []);

  const isOwner = currentUser?.role === 'owner';

  const filteredProjects = cloudProjects.filter((p) => {
    if (!isOwner) return true; // Standard user already filtered by backend
    if (activeTenantFilter === 'all') return true;
    return p.tenantId === activeTenantFilter;
  });

  const handleSync = async () => {
    setSyncNotice(null);
    const res = await syncCurrentProject();
    if (res.success) {
      setSyncNotice(`Synced ${res.syncedCount} files to 5TB Drive!`);
      setTimeout(() => setSyncNotice(null), 4000);
    } else {
      setSyncNotice(`Error: ${res.error}`);
    }
  };

  const totalCapacityTB = quota ? (quota.totalBytes / (1024 ** 4)).toFixed(1) : '5.0';
  const freeTB = quota ? (quota.freeBytes / (1024 ** 4)).toFixed(2) : '4.85';
  const usedGB = quota ? (quota.usedBytes / (1024 ** 3)).toFixed(1) : '142.0';
  const usedPercent = quota ? Math.min(100, Math.max(1, Math.round((quota.usedBytes / quota.totalBytes) * 100))) : 3;

  return (
    <div className="flex flex-col h-full bg-[#070b15] text-slate-300 font-sans select-none overflow-hidden">
      {/* Panel Header */}
      <div className="h-10 border-b border-white/[0.06] flex items-center justify-between px-3 shrink-0 bg-[#090e1c]">
        <div className="flex items-center gap-2">
          <Cloud size={14} className="text-cyan-400" />
          <span className="text-xs font-bold text-slate-200 tracking-wider">5TB CLOUD DRIVE</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded-full bg-cyan-950/40 border border-cyan-800/40 text-[9px] font-mono text-cyan-300 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            MCP Live
          </span>
          <button
            onClick={fetchStatus}
            className="p-1 hover:text-white rounded hover:bg-white/[0.04] transition-colors"
            title="Refresh Cloud Storage Status"
          >
            <RefreshCw size={11} className={isSyncing ? 'animate-spin text-cyan-400' : ''} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 scrollbar-thin">
        {/* User Identity & Multi-Tenant Role Card */}
        <div className="p-2.5 rounded-xl bg-gradient-to-b from-white/[0.04] to-transparent border border-white/[0.08] flex flex-col gap-2 shadow-inner">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-300 font-bold text-xs">
                {currentUser?.displayName?.charAt(0) || 'U'}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-[11px] font-semibold text-slate-200 truncate">
                  {currentUser?.displayName || 'Loading user...'}
                </span>
                <span className="text-[9px] font-mono text-slate-400 truncate">
                  {currentUser?.email || ''}
                </span>
              </div>
            </div>

            <button
              onClick={() => setAuthModalOpen(true)}
              className="px-2 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-[10px] font-mono text-cyan-300 border border-white/[0.08] transition-colors cursor-pointer"
              title="Switch user account or add developer"
            >
              Switch
            </button>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-white/[0.04]">
            <div className="flex items-center gap-1.5">
              <span
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold font-mono tracking-wide ${
                  isOwner
                    ? 'bg-gradient-to-r from-amber-500/20 to-orange-500/20 text-amber-300 border border-amber-500/30'
                    : 'bg-gradient-to-r from-violet-500/20 to-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                }`}
              >
                {isOwner ? '👑 OWNER (FULL 5TB ACCESS)' : '👤 DEVELOPER (SCOPED SANDBOX)'}
              </span>
            </div>
            <span className="text-[10px] font-mono text-slate-400">
              {isOwner ? 'Global View' : 'Private'}
            </span>
          </div>
        </div>

        {/* 5TB Capacity Meter */}
        <div className="p-3 rounded-xl bg-[#050811] border border-white/[0.06] flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-slate-200">
              <HardDrive size={13} className="text-cyan-400" />
              <span>Storage Usage</span>
            </div>
            <span className="text-[11px] font-mono font-bold text-cyan-300">
              {freeTB} TB Free
            </span>
          </div>

          {/* Progress Bar */}
          <div className="w-full h-2 rounded-full bg-white/[0.06] overflow-hidden p-0.5">
            <div
              style={{ width: `${Math.max(4, usedPercent)}%` }}
              className="h-full rounded-full bg-gradient-to-r from-cyan-500 via-sky-400 to-violet-500 transition-all duration-300 shadow-[0_0_8px_rgba(6,182,212,0.6)]"
            />
          </div>

          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
            <span>{usedGB} GB Used ({usedPercent}%)</span>
            <span>{totalCapacityTB} TB Total</span>
          </div>
        </div>

        {/* Multi-Tenant Filtering: Owner Can View All Developers */}
        {isOwner && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-300">
              <div className="flex items-center gap-1 text-amber-300">
                <Users size={12} />
                <span>Owner View (All Developers):</span>
              </div>
              <span className="text-[9px] font-mono text-slate-500">{usersList.length} Accounts</span>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none">
              <button
                onClick={() => setActiveTenantFilter('all')}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-mono whitespace-nowrap transition-colors cursor-pointer ${
                  activeTenantFilter === 'all'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold'
                    : 'bg-white/[0.03] text-slate-400 hover:text-slate-200'
                }`}
              >
                All Projects ({cloudProjects.length})
              </button>
              {usersList.map((u) => (
                <button
                  key={u.id}
                  onClick={() => setActiveTenantFilter(u.id)}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-mono whitespace-nowrap transition-colors cursor-pointer ${
                    activeTenantFilter === u.id
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold'
                      : 'bg-white/[0.03] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {u.displayName.split(' ')[0]}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Sync Controls Card */}
        <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.06] flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-200">Active Workspace Sync</span>
            <button
              onClick={() => setAutoSyncEnabled(!autoSyncEnabled)}
              className={`text-[9px] font-mono px-2 py-0.5 rounded-full border cursor-pointer ${
                autoSyncEnabled
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {autoSyncEnabled ? 'Auto-Sync ON' : 'Auto-Sync OFF'}
            </button>
          </div>

          {activeProject ? (
            <button
              onClick={handleSync}
              disabled={isSyncing}
              className={`w-full py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md ${
                isSyncing
                  ? 'bg-cyan-950 text-cyan-300 border border-cyan-800'
                  : 'bg-gradient-to-r from-cyan-600 to-violet-600 hover:from-cyan-500 hover:to-violet-500 text-white shadow-[0_0_15px_rgba(6,182,212,0.3)]'
              }`}
            >
              <FolderSync size={13} className={isSyncing ? 'animate-spin' : ''} />
              <span>{isSyncing ? 'Mirroring File-by-File...' : 'Sync Workspace to 5TB Cloud'}</span>
            </button>
          ) : (
            <span className="text-[10px] text-slate-500 italic text-center py-1">
              Open a local project folder to enable 5TB cloud sync.
            </span>
          )}

          {/* Sync Progress Bar */}
          {syncProgress && syncProgress.type === 'progress' && (
            <div className="flex flex-col gap-1 mt-1 p-2 bg-[#050811] rounded-lg border border-white/[0.06]">
              <div className="flex items-center justify-between text-[10px] font-mono text-cyan-300">
                <span className="truncate max-w-[160px]">Syncing: {syncProgress.file}</span>
                <span>{syncProgress.percentage}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  style={{ width: `${syncProgress.percentage}%` }}
                  className="h-full bg-cyan-400 rounded-full transition-all duration-150"
                />
              </div>
              <span className="text-[9px] font-mono text-slate-500 text-right">
                {syncProgress.syncedFiles} / {syncProgress.totalFiles} files
              </span>
            </div>
          )}

          {syncNotice && (
            <div className="p-2 rounded-lg bg-emerald-950/30 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono flex items-center gap-1.5">
              <CheckCircle2 size={12} className="shrink-0" />
              <span className="truncate">{syncNotice}</span>
            </div>
          )}
        </div>

        {/* Cloud Projects List */}
        <div className="flex flex-col gap-2 mt-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
            <span>Cloud Projects ({filteredProjects.length})</span>
            <span className="text-[10px] font-mono text-slate-500">5TB Mirror</span>
          </div>

          <div className="flex flex-col gap-2">
            {filteredProjects.map((p) => {
              const sizeMB = (p.totalBytes / (1024 * 1024)).toFixed(1);
              return (
                <div
                  key={p.id}
                  className="p-2.5 rounded-xl bg-white/[0.02] hover:bg-white/[0.05] border border-white/[0.06] flex flex-col gap-1.5 transition-colors group"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <FileCode size={12} className="text-cyan-400 shrink-0" />
                      <span className="text-xs font-bold text-slate-200 truncate group-hover:text-cyan-300">
                        {p.name}
                      </span>
                    </div>

                    <button
                      onClick={() => downloadProject(p.tenantId, p.name)}
                      className="px-2 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.1] text-[9.5px] font-mono text-cyan-300 border border-white/[0.08] flex items-center gap-1 transition-colors cursor-pointer"
                      title="Pull cloud files into local folder"
                    >
                      <Download size={10} /> Pull
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                    <span className="flex items-center gap-1">
                      <User size={10} className="text-slate-500" />
                      <span className={p.tenantId === currentUser?.id ? 'text-cyan-300 font-semibold' : 'text-slate-400'}>
                        {p.tenantName}
                      </span>
                    </span>
                    <span>{p.fileCount} files • {sizeMB} MB</span>
                  </div>
                </div>
              );
            })}

            {filteredProjects.length === 0 && (
              <div className="text-center py-6 text-xs text-slate-500 flex flex-col items-center gap-2">
                <Database size={20} className="text-slate-600" />
                <span>No cloud projects found for this view.</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
