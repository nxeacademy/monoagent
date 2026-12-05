import React, { useState } from 'react';
import {
  X,
  Shield,
  User,
  UserPlus,
  Check,
  Lock,
  Crown,
  Key,
  Database,
  Cloud,
} from 'lucide-react';
import { useCloudDriveStore } from '../../store/cloudDriveStore';

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    setAuthModalOpen,
    currentUser,
    usersList,
    switchUser,
    createUser,
  } = useCloudDriveStore();

  const [isCreating, setIsCreating] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'user' | 'owner'>('user');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isAuthModalOpen) return null;

  const isOwner = currentUser?.role === 'owner';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!username || !email) {
      setErrorMsg('Username and email are required.');
      return;
    }

    const success = await createUser({
      username,
      displayName: displayName || username,
      email,
      role,
    });

    if (success) {
      setIsCreating(false);
      setUsername('');
      setDisplayName('');
      setEmail('');
    } else {
      setErrorMsg('Failed to create developer account. Make sure username/email is unique.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-[#070b15] border border-white/[0.1] rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.8)] overflow-hidden flex flex-col font-sans">
        {/* Header */}
        <div className="h-12 border-b border-white/[0.08] bg-[#090e1c] px-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud size={16} className="text-cyan-400" />
            <span className="text-xs font-bold text-slate-100 tracking-wider">
              5TB CLOUD AUTH & RBAC ENGINE
            </span>
          </div>
          <button
            onClick={() => setAuthModalOpen(false)}
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-white/[0.06] transition-colors"
          >
            <X size={15} />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 flex flex-col gap-4">
          <div className="text-xs text-slate-400 leading-relaxed">
            Multi-Tenant Role-Based Access Control on your 5TB Drive.
            <span className="block text-amber-300 font-semibold mt-0.5">
              👑 Owner can view all developers' projects. Standard users are strictly sandboxed.
            </span>
          </div>

          {!isCreating ? (
            <>
              {/* Account Switcher List */}
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-semibold text-slate-300">Registered Developers:</span>
                <div className="flex flex-col gap-2 max-h-56 overflow-y-auto pr-1">
                  {usersList.map((u) => {
                    const isSelected = u.id === currentUser?.id;
                    const isUserOwner = u.role === 'owner';
                    const quotaTB = (u.quotaBytes / (1024 ** 4)).toFixed(1);

                    return (
                      <div
                        key={u.id}
                        onClick={() => switchUser(u.id)}
                        className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                          isSelected
                            ? 'bg-cyan-500/15 border-cyan-500/40 shadow-[0_0_15px_rgba(6,182,212,0.2)]'
                            : 'bg-white/[0.02] hover:bg-white/[0.06] border-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                              isUserOwner
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/20'
                            }`}
                          >
                            {isUserOwner ? <Crown size={14} /> : <User size={14} />}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-200 truncate">
                                {u.displayName}
                              </span>
                              <span
                                className={`text-[9px] font-mono font-bold px-1.5 py-0.2 rounded ${
                                  isUserOwner
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-cyan-950 text-cyan-400'
                                }`}
                              >
                                {isUserOwner ? 'OWNER' : 'USER'}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-400 truncate">
                              {u.email} • {quotaTB} TB Quota
                            </span>
                          </div>
                        </div>

                        {isSelected && (
                          <div className="flex items-center gap-1 text-[11px] font-mono font-bold text-cyan-400 shrink-0">
                            <Check size={14} /> Active
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Add Developer button (Owner only) */}
              {isOwner ? (
                <button
                  onClick={() => setIsCreating(true)}
                  className="w-full py-2 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 text-xs font-semibold border border-white/[0.08] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <UserPlus size={13} className="text-cyan-400" />
                  <span>Register New Developer into 5TB Drive</span>
                </button>
              ) : (
                <div className="text-[10px] text-slate-500 italic text-center py-1">
                  Only the Owner can invite or register new team developers.
                </div>
              )}
            </>
          ) : (
            /* Create Developer Form */
            <form onSubmit={handleCreate} className="flex flex-col gap-3">
              <span className="text-xs font-bold text-slate-200">New Developer Registration:</span>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-mono text-slate-400">Username (ID):</label>
                <input
                  type="text"
                  placeholder="e.g. david"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#050811] border border-white/[0.1] rounded-lg text-xs text-slate-200 focus:border-cyan-400 outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-mono text-slate-400">Display Name:</label>
                <input
                  type="text"
                  placeholder="e.g. David King (AI Researcher)"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#050811] border border-white/[0.1] rounded-lg text-xs text-slate-200 focus:border-cyan-400 outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-mono text-slate-400">Team Email:</label>
                <input
                  type="email"
                  placeholder="david@monoagent.team"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#050811] border border-white/[0.1] rounded-lg text-xs text-slate-200 focus:border-cyan-400 outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-mono text-slate-400">Role & Access Level:</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="px-2.5 py-1.5 bg-[#050811] border border-white/[0.1] rounded-lg text-xs text-slate-200 focus:border-cyan-400 outline-none cursor-pointer"
                >
                  <option value="user">User / Developer (Scoped 1TB Sandbox)</option>
                  <option value="owner">Owner / Super Admin (Full 5TB Visibility)</option>
                </select>
              </div>

              {errorMsg && (
                <span className="text-[10px] font-mono text-rose-400">{errorMsg}</span>
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="flex-1 py-1.5 rounded-lg bg-white/[0.04] text-slate-400 text-xs font-semibold hover:bg-white/[0.08] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold shadow-md transition-colors"
                >
                  Create Account
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
