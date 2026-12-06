import React, { useState, useEffect } from 'react';
import {
  X,
  Minus,
  Maximize2,
  Crown,
  Settings,
  Cpu,
  Shield,
  Palette,
  Keyboard,
  Globe,
  Code2,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  Volume2,
  Flame,
  Key,
  Eye,
  EyeOff,
  AlertCircle,
  Trash2,
  Plus,
  Activity,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { useAuthStore } from '../../store/authStore';
import { ModelSelectorPopover } from '../chat/ModelSelectorPopover';
import { AgentConfigSection } from './AgentConfigSection';
import { AboutModal } from './AboutModal';
import { sound } from '../../utils/audioFeedback';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { SpecialistRole } from '@shared/types';

export type SettingsTabId = 'creator' | 'nvidia' | 'security' | 'appearance' | 'shortcuts';

const ROLE_ORDER: SpecialistRole[] = [
  'orchestrator',
  'architect',
  'coder',
  'frontend',
  'backend',
  'database',
  'researcher',
  'tester',
  'debugger',
  'reviewer',
  'documentation',
];

export const FloatingSettingsModal: React.FC = () => {
  const { isSettingsModalOpen, closeSettingsModal } = useWorkspaceStore();
  const {
    nvidiaModel,
    setNvidiaModel,
    roleModels,
    setRoleModel,
    nvidiaModels,
    nvidiaKeys,
    encryptionAvailable,
    nvidiaApiKeySet,
    refreshNvidiaModels,
    saveSettings,
    loadSettings,
  } = useAgentStore();

  const [activeTab, setActiveTab] = useState<SettingsTabId>('nvidia');
  const [showAboutModal, setShowAboutModal] = useState(false);

  // NVIDIA key input state
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isSettingsModalOpen) closeSettingsModal();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSettingsModalOpen, closeSettingsModal]);

  useEffect(() => {
    if (isSettingsModalOpen) {
      loadSettings();
      refreshNvidiaModels();
      setTestResult(null);
    }
  }, [isSettingsModalOpen]);

  const handleAddKey = async () => {
    const candidate = apiKeyInput.trim();
    if (!candidate) return;
    setIsSavingKey(true);
    setTestResult(null);
    try {
      await saveSettings({ nvidiaApiKey: candidate });
      setApiKeyInput('');
      setTestResult({ ok: true, message: 'NVIDIA API key added to the encrypted vault.' });
      sound.playSuccess();
    } catch (err: any) {
      setTestResult({ ok: false, message: err?.message || 'Failed to save API key.' });
      sound.playAlert();
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleTestNewKey = async () => {
    const candidate = apiKeyInput.trim();
    if (!candidate) return;
    setIsTestingKey(true);
    setTestResult(null);
    try {
      const res = await window.monoagent.settings.testNvidiaKey(candidate);
      if (res.ok) {
        await saveSettings({ nvidiaApiKey: candidate });
        setApiKeyInput('');
        setTestResult({
          ok: true,
          message: `Key verified against NVIDIA (${res.modelCount || res.models?.length || 0} models accessible) and added to the vault.`,
        });
        sound.playSuccess();
      } else {
        setTestResult({ ok: false, message: res.error || 'Connection failed.' });
        sound.playAlert();
      }
    } catch (err: any) {
      setTestResult({ ok: false, message: err?.message || 'Verification failed.' });
      sound.playAlert();
    } finally {
      setIsTestingKey(false);
    }
  };

  const handleTestStoredKey = async (keyId: string) => {
    setTestingKeyId(keyId);
    setTestResult(null);
    try {
      const res = await window.monoagent.settings.testNvidiaKey({ keyId });
      setTestResult({
        ok: res.ok,
        message: res.ok
          ? `Stored key verified (${res.modelCount || res.models?.length || 0} models accessible).`
          : res.error || 'Stored key test failed.',
      });
      await loadSettings();
    } catch (err: any) {
      setTestResult({ ok: false, message: err?.message || 'Stored key test failed.' });
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleRemoveKey = async (keyId: string) => {
    await saveSettings({ removeNvidiaKeyId: keyId });
    sound.playClick();
  };

  if (!isSettingsModalOpen) return null;

  const navItems = [
    { id: 'nvidia', label: 'NVIDIA Command Center', icon: Cpu, color: 'text-emerald-400' },
    { id: 'creator', label: 'Founder & Studio', icon: Crown, color: 'text-amber-400' },
    { id: 'security', label: 'Security & Sandbox', icon: Shield, color: 'text-violet-400' },
    { id: 'appearance', label: 'Appearance & Haptics', icon: Palette, color: 'text-pink-400' },
    { id: 'shortcuts', label: 'Keybindings & Shortcuts', icon: Keyboard, color: 'text-sky-400' },
  ] as const;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xl animate-in fade-in duration-200 select-none font-sans"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSettingsModal();
      }}
    >
      <div
        className="grad-border relative w-[920px] max-w-[96vw] h-[660px] max-h-[92vh] rounded-3xl shadow-[0_35px_110px_rgba(0,0,0,0.9)] backdrop-blur-3xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
        style={{ ['--gb-fill' as any]: 'rgba(4,9,22,0.98)' }}
      >
        {/* Top Window Titlebar */}
        <div className="h-11 px-4 bg-[#060a14]/90 border-b border-white/[0.08] flex items-center justify-between shrink-0 select-none">
          <div className="flex items-center gap-2">
            <button
              onClick={closeSettingsModal}
              className="w-3.5 h-3.5 rounded-full bg-[#ff5f57] border border-[#e0443e] hover:brightness-110 flex items-center justify-center group cursor-pointer"
              title="Close (Esc)"
            >
              <X size={8} className="text-black/70 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={closeSettingsModal}
              className="w-3.5 h-3.5 rounded-full bg-[#febc2e] border border-[#d89e24] hover:brightness-110 flex items-center justify-center group cursor-pointer"
              title="Minimize"
            >
              <Minus size={8} className="text-black/70 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={() => {}}
              className="w-3.5 h-3.5 rounded-full bg-[#28c840] border border-[#1aab29] flex items-center justify-center group"
            >
              <Maximize2 size={7} className="text-black/70 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Settings size={14} className="text-cyan-400" />
            <span className="text-xs font-bold font-mono tracking-wider text-slate-200 uppercase">
              MONOAGENT Studio Settings
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-500/30 font-bold">
              NVIDIA Core
            </span>
            <button
              onClick={closeSettingsModal}
              className="p-1 text-slate-400 hover:text-white hover:bg-white/[0.08] rounded-lg transition-colors cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="flex-1 flex overflow-hidden">
          {/* Left Navigation Rail */}
          <div className="w-64 bg-[#050811]/95 border-r border-white/[0.08] p-3 flex flex-col justify-between shrink-0">
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-mono font-bold tracking-widest text-slate-500 uppercase px-2 mb-1">
                Engine & Control
              </span>
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      sound.playClick();
                    }}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-all text-left cursor-pointer border ${
                      isActive
                        ? 'bg-gradient-to-r from-emerald-500/20 to-cyan-500/10 border-emerald-400/40 text-emerald-200 font-semibold shadow-[0_0_15px_rgba(16,185,129,0.18)]'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    <Icon size={15} className={item.color} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="p-3 rounded-2xl bg-black/40 border border-white/[0.06] flex flex-col gap-1.5 text-[11px] font-mono">
              <div className="flex items-center justify-between text-slate-400">
                <span>AI Engine:</span>
                <span className="text-emerald-400 font-bold">NVIDIA</span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>NVIDIA Keys:</span>
                <span className={nvidiaApiKeySet ? 'text-emerald-400 font-bold' : 'text-slate-500'}>
                  {nvidiaKeys.length} CONFIGURED
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>Live Models:</span>
                <span className="text-cyan-300 font-bold">{nvidiaModels.length}</span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>Key Encryption:</span>
                <span className={encryptionAvailable ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                  {encryptionAvailable ? 'safeStorage' : 'MEMORY ONLY'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  closeSettingsModal();
                  useAuthStore.getState().openAccountModal();
                }}
                className="mt-1.5 w-full py-1.5 px-2.5 rounded-xl bg-white/[0.06] hover:bg-emerald-500/20 border border-white/[0.1] hover:border-emerald-400/40 text-slate-200 text-[10.5px] font-semibold cursor-pointer transition-all"
              >
                Accounts & Drive Sync →
              </button>
            </div>
          </div>

          {/* Right Main Content */}
          <div className="flex-1 p-6 overflow-y-auto no-scrollbar flex flex-col gap-5 text-slate-200 bg-gradient-to-br from-[#080d1c] via-[#060a14] to-[#040710]">
            {/* TAB: NVIDIA MODEL COMMAND CENTER */}
            {activeTab === 'nvidia' && (
              <div className="flex flex-col gap-4 animate-in fade-in duration-150">
                <div className="p-5 rounded-2xl bg-[#090f1e]/90 border border-emerald-500/30 flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                        <Cpu size={16} className="text-emerald-400" />
                        <span>NVIDIA Model Command Center</span>
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        MonoAgent's only AI engine. Streaming chat + native workspace tools, with
                        automatic key rotation and per-role models — all served by NVIDIA.
                      </p>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-mono font-bold border bg-emerald-500/25 text-emerald-200 border-emerald-400 shrink-0">
                      ENGINE ACTIVE
                    </span>
                  </div>

                  {!encryptionAvailable && (
                    <div className="px-3 py-2 rounded-xl text-xs font-mono flex items-center gap-2 border bg-amber-950/40 border-amber-500/30 text-amber-300">
                      <AlertCircle size={14} />
                      <span>
                        OS encryption (safeStorage) is unavailable on this system — keys are kept
                        in memory only and must be re-added after restart. They are never written
                        to disk in plaintext.
                      </span>
                    </div>
                  )}

                  {/* Multi-key vault */}
                  <div className="flex flex-col gap-2 pt-3 border-t border-white/[0.08]">
                    <label className="text-xs font-mono font-semibold text-slate-200 flex items-center gap-1.5">
                      <Key size={13} className="text-emerald-400" />
                      <span>NVIDIA API Keys ({nvidiaKeys.length}) — rotation & failover enabled</span>
                    </label>

                    {nvidiaKeys.length > 0 && (
                      <div className="flex flex-col gap-1.5">
                        {nvidiaKeys.map((k) => (
                          <div
                            key={k.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/40 border border-white/[0.08]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  k.healthy ? 'bg-emerald-400' : 'bg-amber-400'
                                }`}
                              />
                              <span className="text-xs font-mono text-slate-200 truncate">{k.masked}</span>
                              <span className="text-[10px] font-mono text-slate-500">
                                {k.healthy
                                  ? 'healthy'
                                  : k.cooldownUntil && k.cooldownUntil > Date.now()
                                    ? `cooldown until ${new Date(k.cooldownUntil).toLocaleTimeString()}`
                                    : k.lastError || 'unhealthy'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleTestStoredKey(k.id)}
                                disabled={testingKeyId === k.id}
                                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] disabled:opacity-40 text-slate-200 text-[11px] font-mono font-semibold cursor-pointer transition-all flex items-center gap-1"
                              >
                                <Activity size={11} />
                                {testingKeyId === k.id ? 'Testing...' : 'Test'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveKey(k.id)}
                                className="p-1.5 rounded-lg bg-rose-950/50 hover:bg-rose-900/50 border border-rose-500/30 text-rose-300 cursor-pointer transition-all"
                                title="Remove this key"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type={showKey ? 'text' : 'password'}
                          value={apiKeyInput}
                          onChange={(e) => setApiKeyInput(e.target.value)}
                          placeholder="Paste nvapi-... key to add to the vault"
                          className="w-full px-3 py-2 pr-9 rounded-xl bg-black/50 border border-white/[0.12] text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-400/60"
                        />
                        <button
                          type="button"
                          onClick={() => setShowKey(!showKey)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                          title={showKey ? 'Hide key' : 'Show key'}
                        >
                          {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddKey}
                        disabled={isSavingKey || !apiKeyInput.trim()}
                        className="px-3.5 py-2 rounded-xl bg-[#04160d]/85 hover:bg-[#07270f]/90 border-[1.5px] border-emerald-400/70 disabled:opacity-40 text-emerald-100 text-xs font-mono font-semibold cursor-pointer transition-all flex items-center gap-1 shadow-[0_0_14px_rgba(16,185,129,0.3)]"
                      >
                        <Plus size={12} />
                        {isSavingKey ? 'Adding...' : 'Add Key'}
                      </button>
                      <button
                        type="button"
                        onClick={handleTestNewKey}
                        disabled={isTestingKey || !apiKeyInput.trim()}
                        className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] disabled:opacity-40 text-slate-200 text-xs font-mono font-semibold cursor-pointer transition-all"
                      >
                        {isTestingKey ? 'Testing...' : 'Test & Add'}
                      </button>
                    </div>

                    {testResult && (
                      <div
                        className={`mt-1 px-3 py-2 rounded-xl text-xs font-mono flex items-center gap-2 border ${
                          testResult.ok
                            ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                            : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
                        }`}
                      >
                        {testResult.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                        <span>{testResult.message}</span>
                      </div>
                    )}
                  </div>

                  {/* Default model */}
                  <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-4">
                    <div>
                      <h5 className="text-xs font-bold text-slate-200">
                        Default NVIDIA Model ({nvidiaModels.length} live)
                      </h5>
                      <p className="text-[11px] text-slate-400">
                        Live model list from integrate.api.nvidia.com/v1 — utility/embedding/guard
                        models are filtered out automatically.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => refreshNvidiaModels()}
                        className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-slate-200 cursor-pointer transition-all"
                        title="Refresh live model list"
                      >
                        <RefreshCw size={13} />
                      </button>
                      <ModelSelectorPopover
                        selectedModel={nvidiaModel}
                        availableModels={nvidiaModels}
                        onSelectModel={setNvidiaModel}
                        onRefreshModels={refreshNvidiaModels}
                        placement="top"
                      />
                    </div>
                  </div>
                </div>

                {/* Per-role model assignment */}
                <div className="p-5 rounded-2xl bg-[#090f1e]/90 border border-white/[0.08] flex flex-col gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-100">Multi-Model Specialist Roles</h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Each specialist runs on its assigned NVIDIA model — 2–3 models work together
                      on one task (flagship reasoning, fast coding, fast passes).
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {ROLE_ORDER.map((role) => (
                      <div
                        key={role}
                        className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl bg-black/30 border border-white/[0.06]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-200 truncate">
                            {SPECIALIST_REGISTRY[role].name}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {SPECIALIST_REGISTRY[role].tagline}
                          </div>
                        </div>
                        <ModelSelectorPopover
                          selectedModel={roleModels[role]}
                          availableModels={nvidiaModels}
                          onSelectModel={(id) => setRoleModel(role, id)}
                          onRefreshModels={refreshNvidiaModels}
                          placement="top"
                        />
                      </div>
                    ))}
                  </div>

                  <AgentConfigSection />
                </div>
              </div>
            )}

            {/* TAB: FOUNDER & STUDIO */}
            {activeTab === 'creator' && (
              <div className="flex flex-col gap-4 animate-in fade-in duration-150">
                <div className="relative overflow-hidden rounded-3xl border border-cyan-500/40 bg-gradient-to-br from-[#0c142b] via-[#091024] to-[#050812] p-5 shadow-2xl shadow-cyan-950/40">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-cyan-500 via-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-lg shadow-cyan-500/40 shrink-0">
                        <Crown size={28} className="text-amber-300 drop-shadow" />
                      </div>
                      <div>
                        <div className="text-lg font-bold text-white tracking-wide">Imon Khan</div>
                        <div className="text-xs font-mono text-cyan-300 font-semibold tracking-wider uppercase">
                          Founder & CEO
                        </div>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-cyan-950/70 border border-cyan-400/40 text-[10px] font-mono font-bold text-cyan-300 tracking-wider">
                      CREATOR & ARCHITECT
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/[0.08] text-xs font-mono">
                    <div className="p-3 rounded-xl bg-black/40 border border-white/[0.06] flex flex-col">
                      <span className="text-slate-400 text-[11px] flex items-center gap-1.5 mb-1">
                        <Globe size={13} className="text-cyan-400" /> Agency & Enterprise
                      </span>
                      <span className="font-bold text-cyan-200 text-sm">OREXYB AG AGENCY</span>
                    </div>
                    <div className="p-3 rounded-xl bg-black/40 border border-white/[0.06] flex flex-col">
                      <span className="text-slate-400 text-[11px] flex items-center gap-1.5 mb-1">
                        <Code2 size={13} className="text-emerald-400" /> Engineering Role
                      </span>
                      <span className="font-bold text-emerald-300 text-sm">Lead Software Engineer</span>
                    </div>
                  </div>

                  <button
                    onClick={() => setShowAboutModal(true)}
                    className="w-full mt-4 py-2.5 px-3 rounded-xl bg-cyan-950/60 hover:bg-cyan-900/60 border border-cyan-500/40 text-cyan-200 text-xs font-mono font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles size={13} className="text-cyan-400" />
                    <span>View Full Executive Studio Credentials</span>
                  </button>
                </div>

                <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                      <Flame size={14} className="text-amber-400" />
                      NVIDIA-Only Clean Architecture
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      One engine: NVIDIA models with multi-key rotation, live model discovery and
                      per-role specialist models.
                    </p>
                  </div>
                  <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
                    ACTIVE
                  </span>
                </div>
              </div>
            )}

            {/* TAB: SECURITY */}
            {activeTab === 'security' && (
              <div className="flex flex-col gap-4 animate-in fade-in duration-150">
                <div className="p-4 rounded-2xl bg-[#090f1e]/90 border border-white/[0.08] flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <Shield size={16} className="text-emerald-400" />
                    <h4 className="text-xs font-bold text-slate-100">Workspace Security & Encrypted Credentials</h4>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                    <div className="p-3 rounded-xl bg-black/40 border border-white/[0.06] flex items-center justify-between">
                      <span className="text-slate-300">Active Workspace CWD Binding</span>
                      <span className="text-emerald-400 font-bold">ENFORCED</span>
                    </div>
                    <div className="p-3 rounded-xl bg-black/40 border border-white/[0.06] flex items-center justify-between">
                      <span className="text-slate-300">NVIDIA Keys — safeStorage Only</span>
                      <span className="text-emerald-400 font-bold">
                        {encryptionAvailable ? 'ACTIVE' : 'MEMORY ONLY'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: APPEARANCE */}
            {activeTab === 'appearance' && (
              <div className="flex flex-col gap-4 animate-in fade-in duration-150">
                <div className="p-4 rounded-2xl bg-[#090f1e]/90 border border-white/[0.08] flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <Palette size={16} className="text-pink-400" />
                    <h4 className="text-xs font-bold text-slate-100">Executive Design Aesthetics</h4>
                  </div>
                  <div className="p-3 rounded-xl bg-black/40 border border-white/[0.06] flex items-center justify-between mt-1">
                    <div className="flex items-center gap-2">
                      <Volume2 size={15} className="text-cyan-400" />
                      <span className="text-xs font-mono text-slate-200">Web Audio Haptic Sound Effects</span>
                    </div>
                    <button
                      onClick={() => sound.playSuccess()}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-cyan-950/50 border border-white/[0.08] text-[11px] font-mono text-cyan-300 cursor-pointer transition-all"
                    >
                      Test Chime
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: SHORTCUTS */}
            {activeTab === 'shortcuts' && (
              <div className="flex flex-col gap-4 animate-in fade-in duration-150">
                <div className="p-4 rounded-2xl bg-[#090f1e]/90 border border-white/[0.08] flex flex-col gap-2 text-xs font-mono">
                  <div className="flex items-center gap-2 mb-1">
                    <Keyboard size={16} className="text-sky-400" />
                    <h4 className="text-xs font-bold text-slate-100 font-sans">Studio Shortcuts</h4>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.06] flex items-center justify-between">
                    <span className="text-slate-300">Open Settings & NVIDIA Command Center</span>
                    <span className="px-2 py-0.5 rounded bg-white/[0.08] text-cyan-300 font-bold">Ctrl + ,</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.06] flex items-center justify-between">
                    <span className="text-slate-300">Command Palette</span>
                    <span className="px-2 py-0.5 rounded bg-white/[0.08] text-cyan-300 font-bold">Ctrl + P</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.06] flex items-center justify-between">
                    <span className="text-slate-300">Save File</span>
                    <span className="px-2 py-0.5 rounded bg-white/[0.08] text-cyan-300 font-bold">Ctrl + S</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.06] flex items-center justify-between">
                    <span className="text-slate-300">Codebase AST Context</span>
                    <span className="px-2 py-0.5 rounded bg-white/[0.08] text-emerald-300 font-bold">@codebase</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <AboutModal isOpen={showAboutModal} onClose={() => setShowAboutModal(false)} />
    </div>
  );
};
