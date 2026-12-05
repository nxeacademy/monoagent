import React, { useEffect, useState } from 'react';
import {
  X,
  UserCheck,
  LogOut,
  Plus,
  RefreshCw,
  Key,
  Sparkles,
  Code2,
  Zap,
  ShieldCheck,
  Terminal,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  Loader2,
  Tag,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { sound } from '../../utils/audioFeedback';

export const AccountCenterModal: React.FC = () => {
  const {
    googleStatus,
    isAccountModalOpen,
    closeAccountModal,
    isSigningIn,
    authError,
    saveGoogleClient,
    signInGoogle,
    cancelGoogleSignIn,
    switchGoogleAccount,
    setGoogleAccountLabel,
    signOutGoogleAccount,
  } = useAuthStore();

  const { nvidiaApiKeySet, nvidiaApiKeyMasked, nvidiaModels, nvidiaKeys } = useAgentStore();

  const { openSettingsModal } = useWorkspaceStore();

  const [showOAuthSetup, setShowOAuthSetup] = useState(!googleStatus.clientConfigured);
  const [clientIdInput, setClientIdInput] = useState('');
  const [clientSecretInput, setClientSecretInput] = useState('');
  const [accountLabelInput, setAccountLabelInput] = useState('personal');
  const [includeDriveScope, setIncludeDriveScope] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isAccountModalOpen) {
        closeAccountModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAccountModalOpen, closeAccountModal]);

  useEffect(() => {
    if (isAccountModalOpen && (!googleStatus.clientConfigured || !googleStatus.clientSecretConfigured)) {
      setShowOAuthSetup(true);
    }
  }, [isAccountModalOpen, googleStatus.clientConfigured, googleStatus.clientSecretConfigured]);

  if (!isAccountModalOpen) return null;

  const activeAccount =
    googleStatus.accounts.find((a) => a.id === googleStatus.activeAccountId) ||
    googleStatus.accounts[0] ||
    null;

  const handleSaveOAuthClient = async () => {
    if (!clientIdInput.trim() && !clientSecretInput.trim()) return;
    await saveGoogleClient(clientIdInput.trim(), clientSecretInput.trim() || undefined);
    setClientIdInput('');
    setClientSecretInput('');
    if (googleStatus.clientConfigured || clientIdInput.trim()) {
      setShowOAuthSetup(false);
    }
    sound.playSuccess();
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xl animate-in fade-in duration-150 select-none font-sans"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeAccountModal();
      }}
    >
      <div className="w-[780px] max-w-[96vw] max-h-[88vh] bg-[#080d1b]/98 border border-white/[0.15] rounded-3xl shadow-[0_35px_110px_rgba(0,0,0,0.9)] backdrop-blur-3xl flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-5 py-3.5 bg-[#060a14]/90 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-tr from-sky-500 via-cyan-500 to-emerald-500 flex items-center justify-center text-white shadow-md shadow-cyan-500/20">
              <UserCheck size={15} />
            </div>
            <div>
              <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-slate-100">
                Accounts & Drive Sync
              </h3>
              <p className="text-[10.5px] text-slate-400">
                Multi-account Google OAuth 2.0 for Cloud Drive sync — AI is powered by NVIDIA only
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeAccountModal}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
          {/* Active Google Account Hero */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-[#0c152b] via-[#091122] to-[#060a15] border border-cyan-500/30 flex items-center justify-between gap-4 flex-wrap">
            {activeAccount ? (
              <div className="flex items-center gap-3.5 min-w-0">
                {activeAccount.picture ? (
                  <img
                    src={activeAccount.picture}
                    alt={activeAccount.name}
                    className="w-11 h-11 rounded-full border-2 border-cyan-400/50 object-cover shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center text-white font-bold text-base shrink-0">
                    {activeAccount.name.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-white truncate">
                      {activeAccount.name}
                    </span>
                    {activeAccount.label && (
                      <span className="px-2 py-0.5 rounded-full text-[9.5px] font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-400/35 uppercase font-semibold">
                        {activeAccount.label}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[9.5px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
                      Signed In
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-400 truncate mt-0.5">
                    {activeAccount.email}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-white/[0.06] border border-white/[0.12] flex items-center justify-center text-slate-400 font-bold text-base">
                  G
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-200">No Google Account Signed In</div>
                  <div className="text-xs text-slate-400">
                    Connect your Google account via PKCE OAuth 2.0 to switch profiles and authorize Google scopes.
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 shrink-0">
              {isSigningIn ? (
                <button
                  type="button"
                  onClick={cancelGoogleSignIn}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-mono font-semibold cursor-pointer"
                >
                  <Loader2 size={13} className="animate-spin" />
                  <span>Cancel Browser Sign-In</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    signInGoogle({
                      label: accountLabelInput,
                      includeDriveScope,
                    })
                  }
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold shadow-lg transition-all cursor-pointer"
                >
                  <span className="w-4 h-4 rounded-full bg-gradient-to-tr from-sky-500 via-emerald-500 to-amber-500 text-white text-[10px] font-black flex items-center justify-center">
                    G
                  </span>
                  <span>{activeAccount ? 'Add Google Account' : 'Sign in with Google'}</span>
                </button>
              )}
            </div>
          </div>

          {authError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs font-mono flex items-center gap-2">
              <AlertCircle size={14} className="text-rose-400 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {/* Google OAuth Client & Scope Controls */}
          <div className="p-4 rounded-2xl bg-[#090f1e]/90 border border-white/[0.08] flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowOAuthSetup((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-bold text-slate-200 hover:text-cyan-300 cursor-pointer"
              >
                {showOAuthSetup ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <ShieldCheck size={14} className="text-sky-400" />
                <span>Google OAuth 2.0 Desktop Client & Scopes</span>
              </button>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    googleStatus.clientConfigured
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}
                >
                  {googleStatus.clientConfigured
                    ? `ID: ${googleStatus.clientIdMasked}`
                    : 'Client ID Needed'}
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    googleStatus.clientSecretConfigured
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}
                >
                  {googleStatus.clientSecretConfigured ? 'Secret ✓' : 'Secret Needed'}
                </span>
              </div>
            </div>

            {/* Scopes + Label before login */}
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-300 pt-1">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDriveScope}
                  onChange={(e) => setIncludeDriveScope(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Google Drive Scope</span>
              </label>
              <div className="flex items-center gap-1.5 ml-auto">
                <Tag size={11} className="text-cyan-400" />
                <span className="text-slate-400">Label:</span>
                <input
                  type="text"
                  value={accountLabelInput}
                  onChange={(e) => setAccountLabelInput(e.target.value)}
                  placeholder="personal / work"
                  className="w-24 px-2 py-0.5 rounded-lg bg-black/50 border border-white/[0.12] text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            {showOAuthSetup && (
              <div className="pt-3 border-t border-white/[0.08] flex flex-col gap-2">
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Create an <strong className="text-slate-200">OAuth Client ID (Desktop app)</strong> in Google Cloud Console. Loopback PKCE redirect (<code className="text-cyan-300">http://127.0.0.1</code>) is handled automatically.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={clientIdInput}
                    onChange={(e) => setClientIdInput(e.target.value)}
                    placeholder="Google OAuth Client ID (e.g. 123456-abc.apps.googleusercontent.com)"
                    className="flex-1 px-3 py-1.5 rounded-xl bg-black/50 border border-white/[0.12] text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                  <input
                    type="password"
                    value={clientSecretInput}
                    onChange={(e) => setClientSecretInput(e.target.value)}
                    placeholder="Client Secret (GOCSPX-... required by Google Desktop OAuth)"
                    className="sm:w-56 px-3 py-1.5 rounded-xl bg-black/50 border border-white/[0.12] text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    disabled={!clientIdInput.trim() && !clientSecretInput.trim()}
                    onClick={handleSaveOAuthClient}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-mono font-semibold cursor-pointer"
                  >
                    Save Client
                  </button>
                </div>
              </div>
            )}

            {/* Connected Multi-Account Roster */}
            {googleStatus.accounts.length > 0 && (
              <div className="pt-3 border-t border-white/[0.08] flex flex-col gap-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Signed-In Google Accounts ({googleStatus.accounts.length})
                </span>
                {googleStatus.accounts.map((acc) => {
                  const isActive = acc.id === googleStatus.activeAccountId;
                  return (
                    <div
                      key={acc.id}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs ${
                        isActive
                          ? 'bg-cyan-500/10 border-cyan-400/40 text-slate-100'
                          : 'bg-black/35 border-white/[0.06] text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300 font-bold text-xs shrink-0">
                          {acc.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold truncate">{acc.email}</span>
                            {acc.label && (
                              <span className="px-1.5 py-0.2 rounded bg-white/[0.08] text-[9px] font-mono text-cyan-300">
                                {acc.label}
                              </span>
                            )}
                            {acc.hasDriveScope && (
                              <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-[9px] font-mono text-sky-300 border border-sky-400/30">
                                DRIVE
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => switchGoogleAccount(acc.id)}
                            className="px-2 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 text-cyan-200 cursor-pointer"
                          >
                            Switch
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const nextLabel = window.prompt(
                              `Account label for ${acc.email} (e.g. personal, work):`,
                              acc.label || ''
                            );
                            if (nextLabel !== null) setGoogleAccountLabel(acc.id, nextLabel);
                          }}
                          className="px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 cursor-pointer"
                        >
                          Label
                        </button>
                        <button
                          type="button"
                          onClick={() => signOutGoogleAccount(acc.id)}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                          title="Sign out"
                        >
                          <LogOut size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* AI Engine — NVIDIA only */}
          <div className="p-4 rounded-2xl bg-[#090f1e]/90 border border-white/[0.08] flex flex-col gap-3">
            <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <Key size={14} className="text-emerald-400" />
              <span>AI Engine</span>
            </span>
            <div className="p-3 rounded-xl bg-black/40 border border-emerald-500/25 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-bold text-emerald-200 flex items-center gap-1.5 text-xs">
                    <Code2 size={13} className="text-emerald-400" />
                    NVIDIA Core
                  </span>
                  <span
                    className={`text-[9px] font-mono px-1.5 py-0.2 rounded ${
                      nvidiaApiKeySet
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {nvidiaApiKeySet ? nvidiaApiKeyMasked : 'Not Set'}
                  </span>
                </div>
                <p className="text-[10.5px] text-slate-400">
                  {nvidiaKeys.length} key{nvidiaKeys.length === 1 ? '' : 's'} in the encrypted vault ·{' '}
                  {nvidiaModels.length} live models accessible.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  closeAccountModal();
                  openSettingsModal();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-[10px] font-mono text-emerald-200 cursor-pointer"
              >
                Open NVIDIA Command Center
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
