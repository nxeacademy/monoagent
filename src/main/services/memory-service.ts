import * as path from 'path';
import * as fs from 'fs';
import { app } from 'electron';
import { Project, ProjectMemory, ChatSessionRecord } from '../../shared/types';

interface VaultData {
  projects: Project[];
  project_memories: ProjectMemory[];
  chat_sessions: ChatSessionRecord[];
  security_audit_logs: Array<{
    id: string;
    command: string;
    risk_level: string;
    status: string;
    created_at: number;
  }>;
}

export class MemoryService {
  private filePath: string;
  private data: VaultData;

  constructor() {
    const userDataPath = app?.getPath
      ? app.getPath('userData')
      : path.join(process.env.APPDATA || process.cwd(), 'MonoAgent');

    if (!fs.existsSync(userDataPath)) {
      try {
        fs.mkdirSync(userDataPath, { recursive: true });
      } catch (e) {
        console.error('Failed to create userData dir', e);
      }
    }

    this.filePath = path.join(userDataPath, 'monoagent_vault.json');
    this.data = this.loadData();
  }

  private loadData(): VaultData {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          projects: Array.isArray(parsed.projects) ? parsed.projects : [],
          project_memories: Array.isArray(parsed.project_memories) ? parsed.project_memories : [],
          chat_sessions: Array.isArray(parsed.chat_sessions) ? parsed.chat_sessions : [],
          security_audit_logs: Array.isArray(parsed.security_audit_logs) ? parsed.security_audit_logs : []
        };
      }
    } catch (e) {
      console.warn('Could not load monoagent_vault.json, starting fresh', e);
    }
    return {
      projects: [],
      project_memories: [],
      chat_sessions: [],
      security_audit_logs: []
    };
  }

  private persist() {
    try {
      const tempPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tempPath, this.filePath);
    } catch (e) {
      console.error('Failed to persist vault data', e);
    }
  }

  // Project methods
  public saveProject(project: Project) {
    const existingIndex = this.data.projects.findIndex(p => p.id === project.id || p.path === project.path);
    if (existingIndex >= 0) {
      this.data.projects[existingIndex] = { ...this.data.projects[existingIndex], ...project };
    } else {
      this.data.projects.unshift(project);
    }
    this.persist();
  }

  public getProjects(): Project[] {
    return [...this.data.projects].sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0));
  }

  // Memory methods
  public getMemories(projectId: string): ProjectMemory[] {
    return this.data.project_memories
      .filter(m => m.projectId === projectId)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
  }

  public saveMemory(memory: ProjectMemory) {
    const existingIndex = this.data.project_memories.findIndex(m => m.id === memory.id);
    if (existingIndex >= 0) {
      this.data.project_memories[existingIndex] = { ...memory };
    } else {
      this.data.project_memories.unshift(memory);
    }
    this.persist();
  }

  public deleteMemory(id: string) {
    this.data.project_memories = this.data.project_memories.filter(m => m.id !== id);
    this.persist();
  }

  public searchMemories(projectId: string, query: string): ProjectMemory[] {
    const lower = (query || '').toLowerCase();
    return this.data.project_memories
      .filter(m => m.projectId === projectId)
      .filter(m => (m.title && m.title.toLowerCase().includes(lower)) || (m.content && m.content.toLowerCase().includes(lower)))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
  }

  // Chat Session persistence methods
  public getChatSessions(projectPath: string): ChatSessionRecord[] {
    const norm = (projectPath || '').toLowerCase();
    return (this.data.chat_sessions || [])
      .filter((s) => !norm || (s.projectPath || '').toLowerCase() === norm)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  public saveChatSession(session: ChatSessionRecord) {
    if (!this.data.chat_sessions) this.data.chat_sessions = [];
    // Trim stored data URL images inside history to keep JSON vault snappy
    const compactMessages = (session.messages || []).slice(-80).map((m) => ({
      ...m,
      images: undefined,
    }));
    const cleaned: ChatSessionRecord = {
      ...session,
      messages: compactMessages,
      updatedAt: Date.now(),
    };
    const idx = this.data.chat_sessions.findIndex((s) => s.id === cleaned.id);
    if (idx >= 0) {
      this.data.chat_sessions[idx] = cleaned;
    } else {
      this.data.chat_sessions.unshift(cleaned);
    }
    // Retain up to 40 most recent sessions globally
    this.data.chat_sessions = this.data.chat_sessions
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 40);
    this.persist();
  }

  public deleteChatSession(sessionId: string) {
    this.data.chat_sessions = (this.data.chat_sessions || []).filter((s) => s.id !== sessionId);
    this.persist();
  }
}
