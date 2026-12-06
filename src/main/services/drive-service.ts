import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { EventEmitter } from 'events';
import {
  CloudProject,
  CloudFileRecord,
  DriveStorageQuota,
  CloudSyncEvent,
  UserAccount,
} from '../../shared/types';
import { AuthService } from './auth-service';
import { resolveInsideWorkspace } from './path-jail';

const FIVE_TB_BYTES = 5 * 1024 * 1024 * 1024 * 1024; // 5TB in bytes

export class DriveCloudService extends EventEmitter {
  private driveBaseDir: string;
  private catalogFile: string;
  private authService: AuthService;
  private projectsCatalog: CloudProject[] = [];

  constructor(authService: AuthService) {
    super();
    this.authService = authService;
    this.driveBaseDir = path.join(os.homedir(), '.monoagent', 'cloud_drive_5tb', 'MonoAgent-Cloud');
    this.catalogFile = path.join(this.driveBaseDir, '.system', 'projects-catalog.json');
    this.init();
  }

  private init() {
    try {
      const systemDir = path.join(this.driveBaseDir, '.system');
      if (!fs.existsSync(systemDir)) {
        fs.mkdirSync(systemDir, { recursive: true });
      }

      if (fs.existsSync(this.catalogFile)) {
        const raw = fs.readFileSync(this.catalogFile, 'utf8');
        this.projectsCatalog = JSON.parse(raw);
      } else {
        // Seed initial project index to showcase Owner vs User separation
        this.projectsCatalog = [
          {
            id: 'proj_owner_alpha',
            name: 'MonoAgent-Core-Engine',
            tenantId: 'usr_owner_001',
            tenantName: 'Imon Khan (Owner)',
            fileCount: 42,
            totalBytes: 84 * 1024 * 1024,
            lastSyncedAt: Date.now() - 3600000 * 4,
          },
          {
            id: 'proj_alice_portfolio',
            name: '3D-Landing-Food-App',
            tenantId: 'usr_dev_alice_102',
            tenantName: 'Alice Chen',
            fileCount: 28,
            totalBytes: 32 * 1024 * 1024,
            lastSyncedAt: Date.now() - 3600000 * 24,
          },
          {
            id: 'proj_bob_backend',
            name: 'Microservices-Billing-API',
            tenantId: 'usr_dev_bob_103',
            tenantName: 'Bob Miller',
            fileCount: 35,
            totalBytes: 45 * 1024 * 1024,
            lastSyncedAt: Date.now() - 3600000 * 12,
          },
        ];
        this.saveCatalog();
      }
    } catch (e) {
      console.error('[DriveCloudService] Init error:', e);
    }
  }

  private saveCatalog() {
    try {
      fs.writeFileSync(this.catalogFile, JSON.stringify(this.projectsCatalog, null, 2), 'utf8');
    } catch (e) {
      console.error('[DriveCloudService] Save catalog error:', e);
    }
  }

  private calculateHash(filePath: string): string {
    try {
      const buffer = fs.readFileSync(filePath);
      return crypto.createHash('sha256').update(buffer).digest('hex');
    } catch {
      return '';
    }
  }

  public getQuota(userId?: string): DriveStorageQuota {
    const caller = this.authService.getCurrentUser();
    const targetUserId = userId || caller.id;
    const targetUser = this.authService.listUsers(caller.id).find((u) => u.id === targetUserId) || caller;

    let totalUsedAllTenants = 0;
    for (const p of this.projectsCatalog) {
      totalUsedAllTenants += p.totalBytes;
    }

    let tenantUsed = 0;
    for (const p of this.projectsCatalog) {
      if (p.tenantId === targetUser.id) {
        tenantUsed += p.totalBytes;
      }
    }

    return {
      totalBytes: FIVE_TB_BYTES,
      usedBytes: totalUsedAllTenants,
      freeBytes: Math.max(0, FIVE_TB_BYTES - totalUsedAllTenants),
      tenantUsedBytes: tenantUsed,
      tenantQuotaBytes: targetUser.quotaBytes || (targetUser.role === 'owner' ? FIVE_TB_BYTES : 1024 * 1024 * 1024 * 1024),
    };
  }

  public listProjects(requestingUserId?: string): CloudProject[] {
    const caller = this.authService.getCurrentUser();
    const callerId = requestingUserId || caller.id;
    const isOwner = this.authService.isOwner(callerId);

    if (isOwner) {
      // Owner can view ALL projects across all tenants in the 5TB drive
      return this.projectsCatalog.map((p) => ({
        ...p,
        isOwnerView: true,
      }));
    }

    // Standard user can only see their own tenant's projects
    return this.projectsCatalog
      .filter((p) => p.tenantId === callerId)
      .map((p) => ({
        ...p,
        isOwnerView: false,
      }));
  }

  public async syncFile(
    tenantId: string,
    projectName: string,
    relativePath: string,
    content?: string
  ): Promise<{ success: boolean; fileRecord?: CloudFileRecord; error?: string }> {
    try {
      const caller = this.authService.getCurrentUser();
      if (!this.authService.canAccessTenant(caller.id, tenantId)) {
        return { success: false, error: 'Access Denied: You cannot write to another tenant sandbox.' };
      }

      // Workspace jail (Finding E-1): tenantId / projectName / relativePath
      // are caller-influenced — resolve each level through the jail so a
      // `../` in any of them cannot escape the tenant sandbox.
      const tenantsRoot = path.join(this.driveBaseDir, 'tenants');
      const tenantFolder = resolveInsideWorkspace(tenantsRoot, path.join(tenantId, projectName));
      const targetFilePath = resolveInsideWorkspace(tenantFolder, relativePath);

      const targetDir = path.dirname(targetFilePath);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      if (content !== undefined) {
        fs.writeFileSync(targetFilePath, content, 'utf8');
      }

      const stat = fs.statSync(targetFilePath);
      const hash = this.calculateHash(targetFilePath);

      const fileRecord: CloudFileRecord = {
        path: relativePath.replace(/\\/g, '/'),
        sizeBytes: stat.size,
        sha256: hash,
        lastModified: stat.mtimeMs,
        driveFileId: `drv_${crypto.randomBytes(8).toString('hex')}`,
      };

      // Update project catalog
      let proj = this.projectsCatalog.find((p) => p.tenantId === tenantId && p.name === projectName);
      if (!proj) {
        proj = {
          id: `proj_${Date.now().toString(36)}`,
          name: projectName,
          tenantId,
          tenantName: caller.displayName,
          fileCount: 1,
          totalBytes: stat.size,
          lastSyncedAt: Date.now(),
          files: [fileRecord],
        };
        this.projectsCatalog.push(proj);
      } else {
        proj.lastSyncedAt = Date.now();
        if (!proj.files) proj.files = [];
        const existingIdx = proj.files.findIndex((f) => f.path === fileRecord.path);
        if (existingIdx !== -1) {
          proj.totalBytes = proj.totalBytes - proj.files[existingIdx].sizeBytes + stat.size;
          proj.files[existingIdx] = fileRecord;
        } else {
          proj.files.push(fileRecord);
          proj.fileCount = proj.files.length;
          proj.totalBytes += stat.size;
        }
      }

      this.saveCatalog();
      return { success: true, fileRecord };
    } catch (e: any) {
      return { success: false, error: e?.message || String(e) };
    }
  }

  public async syncProject(
    localProjectPath: string,
    projectName?: string
  ): Promise<{ success: boolean; syncedCount: number; totalBytes: number; error?: string }> {
    const caller = this.authService.getCurrentUser();
    const cleanProjectName = projectName || path.basename(localProjectPath);
    const tenantId = caller.id;

    if (!fs.existsSync(localProjectPath)) {
      return { success: false, syncedCount: 0, totalBytes: 0, error: 'Local workspace path does not exist.' };
    }

    const ignoredFolders = new Set(['node_modules', '.git', 'dist', 'release', '.cache', '.turbo', '.next', 'build']);

    const discoverFiles = (dir: string, baseDir: string): string[] => {
      let results: string[] = [];
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (ignoredFolders.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results = results.concat(discoverFiles(full, baseDir));
        } else if (entry.isFile()) {
          results.push(path.relative(baseDir, full));
        }
      }
      return results;
    };

    const filesToSync = discoverFiles(localProjectPath, localProjectPath);
    const totalFiles = filesToSync.length;
    let syncedCount = 0;
    let totalBytes = 0;

    this.emit('sync-event', {
      type: 'start',
      projectId: cleanProjectName,
      projectName: cleanProjectName,
      totalFiles,
      syncedFiles: 0,
      percentage: 0,
    } as CloudSyncEvent);

    // Jail the cloud destination (Finding E-1): projectName is caller input.
    let cloudProjectDir: string;
    try {
      cloudProjectDir = resolveInsideWorkspace(
        path.join(this.driveBaseDir, 'tenants'),
        path.join(tenantId, cleanProjectName)
      );
    } catch (err: any) {
      return { success: false, syncedCount: 0, totalBytes: 0, error: err?.message || 'Invalid project path.' };
    }
    for (const relPath of filesToSync) {
      const srcPath = path.join(localProjectPath, relPath);
      const destPath = resolveInsideWorkspace(cloudProjectDir, relPath);

      const destDir = path.dirname(destPath);
      if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
      }

      const stat = fs.statSync(srcPath);
      fs.copyFileSync(srcPath, destPath);

      syncedCount++;
      totalBytes += stat.size;

      const percentage = Math.round((syncedCount / totalFiles) * 100);
      this.emit('sync-event', {
        type: 'progress',
        projectId: cleanProjectName,
        projectName: cleanProjectName,
        file: relPath,
        syncedFiles: syncedCount,
        totalFiles,
        percentage,
      } as CloudSyncEvent);
    }

    // Update catalog
    let proj = this.projectsCatalog.find((p) => p.tenantId === tenantId && p.name === cleanProjectName);
    if (!proj) {
      proj = {
        id: `proj_${Date.now().toString(36)}`,
        name: cleanProjectName,
        tenantId,
        tenantName: caller.displayName,
        fileCount: syncedCount,
        totalBytes,
        lastSyncedAt: Date.now(),
      };
      this.projectsCatalog.push(proj);
    } else {
      proj.fileCount = syncedCount;
      proj.totalBytes = totalBytes;
      proj.lastSyncedAt = Date.now();
    }

    this.saveCatalog();
    this.authService.updateStorageMetrics(tenantId, totalBytes, 1);

    this.emit('sync-event', {
      type: 'complete',
      projectId: cleanProjectName,
      projectName: cleanProjectName,
      syncedFiles: syncedCount,
      totalFiles,
      percentage: 100,
    } as CloudSyncEvent);

    return { success: true, syncedCount, totalBytes };
  }

  public async downloadProject(
    targetTenantId: string,
    projectName: string,
    targetLocalDir: string
  ): Promise<{ success: boolean; filesRestored: number; error?: string }> {
    const caller = this.authService.getCurrentUser();
    if (!this.authService.canAccessTenant(caller.id, targetTenantId)) {
      return { success: false, filesRestored: 0, error: 'Access Denied: You cannot download another user\'s project.' };
    }

    // Jail the cloud source dir (Finding E-1): projectName is caller input and
    // must not traverse into another tenant's folder.
    let cloudProjectDir: string;
    try {
      cloudProjectDir = resolveInsideWorkspace(
        path.join(this.driveBaseDir, 'tenants'),
        path.join(targetTenantId, projectName)
      );
    } catch (err: any) {
      return { success: false, filesRestored: 0, error: err?.message || 'Invalid project path.' };
    }
    if (!fs.existsSync(cloudProjectDir)) {
      return { success: false, filesRestored: 0, error: 'Cloud project folder does not exist on 5TB drive.' };
    }

    const copyRecursive = (src: string, dest: string): number => {
      let count = 0;
      if (!fs.existsSync(dest)) {
        fs.mkdirSync(dest, { recursive: true });
      }
      const entries = fs.readdirSync(src, { withFileTypes: true });
      for (const entry of entries) {
        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);
        if (entry.isDirectory()) {
          count += copyRecursive(srcPath, destPath);
        } else {
          fs.copyFileSync(srcPath, destPath);
          count++;
        }
      }
      return count;
    };

    const filesRestored = copyRecursive(cloudProjectDir, targetLocalDir);
    return { success: true, filesRestored };
  }
}
