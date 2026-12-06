import { app, safeStorage } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import {
  AppSettings,
  DEFAULT_NVIDIA_MODEL,
  DEFAULT_ROLE_MODELS,
  NvidiaKeyInfo,
  RoleModelMap,
  SpecialistRole,
} from '../../shared/types';

interface StoredKey {
  id: string;
  /** safeStorage-encrypted (base64). Never a plaintext key. */
  encrypted: string;
  addedAt: number;
}

interface StoredConfig {
  provider: 'nvidia';
  nvidiaModel: string;
  roleModels: RoleModelMap;
  nvidiaKeys: StoredKey[];
  /** Auto-format on write (#12): enabled unless explicitly false. */
  autoFormatOnWrite?: boolean;
  /** Custom formatter command template ({file} placeholder), #12. */
  formatterCommand?: string;
  /** Legacy single-key fields, migrated on load and then removed. */
  nvidiaApiKeyEncrypted?: string;
  nvidiaApiKeyPlain?: string;
}

export const DEPRECATED_NVIDIA_MODELS = new Set([
  'nvidia/llama-3.1-nemotron-ultra-253b-v1',
  'nvidia/llama-3.3-nemotron-super-49b-v1',
  'qwen/qwen2.5-coder-32b-instruct',
  'qwen/qwen3-coder-480b-a35b-instruct',
  'deepseek-ai/deepseek-r1',
  'deepseek-ai/deepseek-v3.1',
  'meta/llama-3.3-70b-instruct',
]);

export function sanitizeNvidiaModel(model?: string): string {
  const clean = (model || '').trim();
  if (!clean || DEPRECATED_NVIDIA_MODELS.has(clean)) {
    return DEFAULT_NVIDIA_MODEL;
  }
  return clean;
}

function sanitizeRoleModels(raw?: Partial<Record<string, string>>): RoleModelMap {
  const out = { ...DEFAULT_ROLE_MODELS };
  if (raw && typeof raw === 'object') {
    for (const role of Object.keys(out) as SpecialistRole[]) {
      const v = raw[role];
      if (typeof v === 'string' && v.trim()) out[role] = sanitizeNvidiaModel(v);
    }
  }
  return out;
}

interface KeyHealth {
  healthy: boolean;
  cooldownUntil?: number;
  lastError?: string;
}

const DEFAULT_CONFIG: StoredConfig = {
  provider: 'nvidia',
  nvidiaModel: DEFAULT_NVIDIA_MODEL,
  roleModels: { ...DEFAULT_ROLE_MODELS },
  nvidiaKeys: [],
};

/**
 * NVIDIA-only settings + multi-key vault.
 *
 * Keys are stored ONLY as Electron safeStorage ciphertext. If OS encryption
 * is unavailable, keys live in process memory only (never on disk) and
 * `encryptionAvailable` reports false so the UI can warn the user.
 * Raw keys are never returned to the renderer — only masked metadata.
 */
export class SettingsStore {
  private configPath: string;
  private config: StoredConfig;
  private memoryOnlyKeys: StoredKey[] = [];
  private memoryPlaintext = new Map<string, string>();
  private health = new Map<string, KeyHealth>();
  private encryptionWarned = false;

  constructor(customConfigPath?: string) {
    if (customConfigPath) {
      this.configPath = customConfigPath;
    } else {
      let baseDir = process.cwd();
      try {
        baseDir = app.getPath('userData');
      } catch {}
      this.configPath = path.join(baseDir, 'monoagent-settings.json');
    }
    this.config = this.load();
  }

  public encryptionAvailable(): boolean {
    try {
      return Boolean(safeStorage && safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  private load(): StoredConfig {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf-8'));
        const keys: StoredKey[] = Array.isArray(raw.nvidiaKeys)
          ? raw.nvidiaKeys.filter(
              (k: any) => k && typeof k.id === 'string' && typeof k.encrypted === 'string'
            )
          : [];
        // Migrate the legacy single encrypted key into the vault.
        if (keys.length === 0 && typeof raw.nvidiaApiKeyEncrypted === 'string' && raw.nvidiaApiKeyEncrypted) {
          keys.push({ id: this.newKeyId(), encrypted: raw.nvidiaApiKeyEncrypted, addedAt: Date.now() });
        }
        // Legacy plaintext keys are NOT carried over (security): they are dropped.
        const loaded: StoredConfig = {
          provider: 'nvidia',
          nvidiaModel: sanitizeNvidiaModel(raw.nvidiaModel),
          roleModels: sanitizeRoleModels(raw.roleModels),
          nvidiaKeys: keys,
        };
        return loaded;
      }
    } catch {}
    return { ...DEFAULT_CONFIG, roleModels: { ...DEFAULT_ROLE_MODELS } };
  }

  private persist() {
    try {
      const dir = path.dirname(this.configPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const toStore: StoredConfig = {
        provider: 'nvidia',
        nvidiaModel: this.config.nvidiaModel,
        roleModels: this.config.roleModels,
        nvidiaKeys: this.config.nvidiaKeys,
      };
      fs.writeFileSync(this.configPath, JSON.stringify(toStore, null, 2), 'utf-8');
    } catch (err) {
      console.error('[SettingsStore] Failed to persist config:', err);
    }
  }

  private newKeyId(): string {
    return `nvkey_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  private decrypt(encrypted: string): string {
    try {
      if (this.encryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(encrypted, 'base64')).trim();
      }
    } catch {}
    return '';
  }

  private allStoredKeys(): StoredKey[] {
    return [...this.config.nvidiaKeys, ...this.memoryOnlyKeys];
  }

  private rawKeyFor(stored: StoredKey): string {
    if (this.memoryPlaintext.has(stored.id)) return this.memoryPlaintext.get(stored.id)!;
    return this.decrypt(stored.encrypted);
  }

  /** Add a key to the vault. Returns false if it was a duplicate. */
  public addNvidiaApiKey(apiKey: string): boolean {
    const clean = (apiKey || '').trim();
    if (!clean) return false;
    for (const existing of this.allStoredKeys()) {
      if (this.rawKeyFor(existing) === clean) return false;
    }
    const id = this.newKeyId();
    if (this.encryptionAvailable()) {
      const encrypted = safeStorage.encryptString(clean).toString('base64');
      this.config.nvidiaKeys.push({ id, encrypted, addedAt: Date.now() });
      this.persist();
    } else {
      // No OS encryption: memory only, never written to disk.
      this.memoryOnlyKeys.push({ id, encrypted: '', addedAt: Date.now() });
      this.memoryPlaintext.set(id, clean);
      if (!this.encryptionWarned) {
        this.encryptionWarned = true;
        console.warn('[SettingsStore] safeStorage unavailable — NVIDIA keys kept in memory only.');
      }
    }
    this.health.set(id, { healthy: true });
    return true;
  }

  public removeNvidiaApiKey(id: string): void {
    this.config.nvidiaKeys = this.config.nvidiaKeys.filter((k) => k.id !== id);
    this.memoryOnlyKeys = this.memoryOnlyKeys.filter((k) => k.id !== id);
    this.memoryPlaintext.delete(id);
    this.health.delete(id);
    this.persist();
  }

  /** Ordered list of usable keys: healthy first, then cooling-down keys by soonest recovery. */
  public getNvidiaApiKeys(): Array<{ id: string; key: string }> {
    const now = Date.now();
    const entries = this.allStoredKeys()
      .map((stored) => ({ id: stored.id, key: this.rawKeyFor(stored) }))
      .filter((e) => e.key);
    const score = (id: string): number => {
      const h = this.health.get(id);
      if (!h) return 0;
      if (h.cooldownUntil && h.cooldownUntil > now) return 2 + h.cooldownUntil;
      if (!h.healthy) return 1;
      return 0;
    };
    return entries.sort((a, b) => score(a.id) - score(b.id));
  }

  /** Backwards-compatible accessor: the currently preferred key. */
  public getNvidiaApiKey(): string {
    return this.getNvidiaApiKeys()[0]?.key || '';
  }

  /** Raw entry for one stored key id (main-process use only, e.g. Test Key). */
  public getKeyEntryById(id: string): { id: string; key: string } | null {
    const stored = this.allStoredKeys().find((k) => k.id === id);
    if (!stored) return null;
    const key = this.rawKeyFor(stored);
    return key ? { id: stored.id, key } : null;
  }

  public markKeySuccess(id: string): void {
    this.health.set(id, { healthy: true });
  }

  /** 429/5xx: put the key on cooldown so rotation prefers other keys. */
  public markKeyCooldown(id: string, ms: number, error?: string): void {
    this.health.set(id, { healthy: false, cooldownUntil: Date.now() + ms, lastError: error });
  }

  /** 401/403: key is rejected — mark unhealthy with a long cooldown; never retried in the same request. */
  public markKeyInvalid(id: string, error?: string): void {
    this.health.set(id, { healthy: false, cooldownUntil: Date.now() + 30 * 60 * 1000, lastError: error || 'HTTP 401' });
  }

  public getModelForRole(role?: string): string {
    if (role && role in this.config.roleModels) {
      return this.config.roleModels[role as SpecialistRole];
    }
    return this.config.nvidiaModel;
  }

  private maskKey(key: string): string {
    if (!key) return '';
    if (key.length <= 10) return '••••••••';
    return `${key.slice(0, 6)}••••••${key.slice(-4)}`;
  }

  public getPublicSettings(): AppSettings {
    const keys: NvidiaKeyInfo[] = this.allStoredKeys().map((stored) => {
      const h = this.health.get(stored.id);
      return {
        id: stored.id,
        masked: this.maskKey(this.rawKeyFor(stored)),
        healthy: h ? h.healthy && !(h.cooldownUntil && h.cooldownUntil > Date.now()) : true,
        cooldownUntil: h?.cooldownUntil,
        lastError: h?.lastError,
        addedAt: stored.addedAt,
      };
    });
    return {
      provider: 'nvidia',
      nvidiaModel: this.config.nvidiaModel,
      roleModels: { ...this.config.roleModels },
      nvidiaKeys: keys,
      nvidiaApiKeySet: keys.length > 0,
      nvidiaApiKeyMasked: keys[0]?.masked,
      encryptionAvailable: this.encryptionAvailable(),
      autoFormatOnWrite: this.config.autoFormatOnWrite !== false,
      formatterCommand: this.config.formatterCommand || '',
    };
  }

  /** Formatter settings for the auto-format-on-write hook (#12). */
  public getFormatterSettings(): { autoFormatOnWrite: boolean; formatterCommand?: string } {
    return {
      autoFormatOnWrite: this.config.autoFormatOnWrite !== false,
      formatterCommand: this.config.formatterCommand || undefined,
    };
  }

  public updateSettings(update: {
    nvidiaModel?: string;
    /** Adds this key to the vault (does not replace existing keys). */
    nvidiaApiKey?: string;
    removeNvidiaKeyId?: string;
    roleModels?: Partial<RoleModelMap>;
    autoFormatOnWrite?: boolean;
    formatterCommand?: string;
  }): AppSettings {
    if (typeof update.nvidiaModel === 'string' && update.nvidiaModel.trim()) {
      this.config.nvidiaModel = sanitizeNvidiaModel(update.nvidiaModel);
    }
    if (typeof update.nvidiaApiKey === 'string' && update.nvidiaApiKey.trim()) {
      this.addNvidiaApiKey(update.nvidiaApiKey);
    }
    if (typeof update.removeNvidiaKeyId === 'string' && update.removeNvidiaKeyId) {
      this.removeNvidiaApiKey(update.removeNvidiaKeyId);
    }
    if (typeof update.autoFormatOnWrite === 'boolean') {
      this.config.autoFormatOnWrite = update.autoFormatOnWrite;
    }
    if (typeof update.formatterCommand === 'string') {
      this.config.formatterCommand = update.formatterCommand;
    }
    if (update.roleModels && typeof update.roleModels === 'object') {
      this.config.roleModels = sanitizeRoleModels({ ...this.config.roleModels, ...update.roleModels });
      // Keep the global default in sync with the orchestrator role.
      this.config.nvidiaModel = this.config.roleModels.orchestrator;
    }
    this.persist();
    return this.getPublicSettings();
  }

  // ------------------------------------------------------- Config transfer
  // Best-agent #17: export/import the AGENT configuration as one JSON
  // document — models per role, formatter behaviour, permission mode.
  // API KEYS ARE NEVER EXPORTED (they stay in the encrypted vault).

  public exportAgentConfig(permissionMode?: string): string {
    const doc = {
      kind: 'monoagent-config',
      version: 1,
      nvidiaModel: this.config.nvidiaModel,
      roleModels: this.config.roleModels,
      autoFormatOnWrite: this.config.autoFormatOnWrite !== false,
      formatterCommand: this.config.formatterCommand || '',
      permissionMode: permissionMode || undefined,
    };
    return JSON.stringify(doc, null, 2);
  }

  public importAgentConfig(jsonText: string): { applied: string[]; permissionMode?: string; error?: string } {
    let parsed: any;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return { applied: [], error: 'Config is not valid JSON.' };
    }
    if (!parsed || parsed.kind !== 'monoagent-config') {
      return { applied: [], error: 'Not a MonoAgent config (kind must be "monoagent-config").' };
    }
    if (parsed.version !== 1) {
      return { applied: [], error: `Unsupported config version ${String(parsed.version)}.` };
    }
    const applied: string[] = [];
    const update: Parameters<SettingsStore['updateSettings']>[0] = {};
    if (typeof parsed.nvidiaModel === 'string' && parsed.nvidiaModel.trim()) {
      update.nvidiaModel = parsed.nvidiaModel;
      applied.push('nvidiaModel');
    }
    if (parsed.roleModels && typeof parsed.roleModels === 'object') {
      const known = Object.keys(DEFAULT_ROLE_MODELS);
      const filtered: Record<string, string> = {};
      for (const [role, model] of Object.entries(parsed.roleModels)) {
        if (known.includes(role) && typeof model === 'string' && model.trim()) filtered[role] = model;
      }
      if (Object.keys(filtered).length > 0) {
        update.roleModels = filtered as Partial<RoleModelMap>;
        applied.push(`roleModels (${Object.keys(filtered).length})`);
      }
    }
    if (typeof parsed.autoFormatOnWrite === 'boolean') {
      update.autoFormatOnWrite = parsed.autoFormatOnWrite;
      applied.push('autoFormatOnWrite');
    }
    if (typeof parsed.formatterCommand === 'string') {
      update.formatterCommand = parsed.formatterCommand;
      applied.push('formatterCommand');
    }
    if (Object.keys(update).length > 0) this.updateSettings(update);
    const permissionMode =
      typeof parsed.permissionMode === 'string' && ['ask', 'acceptEdits', 'plan', 'auto'].includes(parsed.permissionMode)
        ? parsed.permissionMode
        : undefined;
    if (permissionMode) applied.push('permissionMode');
    if (applied.length === 0) return { applied: [], error: 'Config contained no applicable settings.' };
    return { applied, permissionMode };
  }
}
