import { MCPToolDefinition } from '../../shared/types';
import { DriveCloudService } from './drive-service';
import { AuthService } from './auth-service';

export interface MCPCallToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

export class DriveMCPServer {
  private driveService: DriveCloudService;
  private authService: AuthService;

  constructor(driveService: DriveCloudService, authService: AuthService) {
    this.driveService = driveService;
    this.authService = authService;
  }

  public getTools(): MCPToolDefinition[] {
    return [
      {
        name: 'drive_sync_file',
        description: 'Saves or synchronizes a single workspace file directly into the 5TB Cloud Drive under the authenticated user tenant sandbox.',
        inputSchema: {
          type: 'object',
          properties: {
            projectName: { type: 'string', description: 'Target project name' },
            relativePath: { type: 'string', description: 'Path relative to project root (e.g. src/App.tsx)' },
            content: { type: 'string', description: 'File text content' },
          },
          required: ['projectName', 'relativePath'],
        },
      },
      {
        name: 'drive_sync_project',
        description: 'Performs full differential file-by-file synchronization of the active workspace to the 5TB Cloud Drive.',
        inputSchema: {
          type: 'object',
          properties: {
            projectPath: { type: 'string', description: 'Absolute local workspace directory path' },
            projectName: { type: 'string', description: 'Optional project name override' },
          },
          required: ['projectPath'],
        },
      },
      {
        name: 'drive_list_projects',
        description: 'Lists cloud-synced projects on the 5TB Drive. If called by Owner, returns all tenants projects; if called by standard user, returns strictly their own projects.',
        inputSchema: {
          type: 'object',
          properties: {
            includeAllTenants: { type: 'boolean', description: 'Set true to inspect all user projects (Requires Owner role)' },
          },
        },
      },
      {
        name: 'drive_restore_file',
        description: 'Restores a cloud-backed file from the 5TB Drive into the local workspace.',
        inputSchema: {
          type: 'object',
          properties: {
            projectName: { type: 'string', description: 'Project name' },
            relativePath: { type: 'string', description: 'Relative file path' },
            targetTenantId: { type: 'string', description: 'Tenant ID of owner (optional, defaults to self)' },
          },
          required: ['projectName', 'relativePath'],
        },
      },
      {
        name: 'drive_quota_status',
        description: 'Inspects global 5TB Drive storage metrics, total allocated gigabytes, and user tenant consumption.',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
    ];
  }

  public async callTool(name: string, args: Record<string, any>): Promise<MCPCallToolResult> {
    const caller = this.authService.getCurrentUser();

    try {
      switch (name) {
        case 'drive_sync_file': {
          const { projectName, relativePath, content } = args;
          const res = await this.driveService.syncFile(caller.id, projectName, relativePath, content);
          if (!res.success) {
            return {
              isError: true,
              content: [{ type: 'text', text: `Sync failed: ${res.error}` }],
            };
          }
          return {
            content: [
              {
                type: 'text',
                text: `✅ File "${relativePath}" synced to 5TB Cloud Drive.\nDrive File ID: ${res.fileRecord?.driveFileId}\nSHA-256: ${res.fileRecord?.sha256?.slice(0, 16)}...\nSize: ${res.fileRecord?.sizeBytes} bytes.`,
              },
            ],
          };
        }

        case 'drive_sync_project': {
          const { projectPath, projectName } = args;
          const res = await this.driveService.syncProject(projectPath, projectName);
          if (!res.success) {
            return {
              isError: true,
              content: [{ type: 'text', text: `Project sync failed: ${res.error}` }],
            };
          }
          const mb = (res.totalBytes / (1024 * 1024)).toFixed(2);
          return {
            content: [
              {
                type: 'text',
                text: `☁ Project synchronized to 5TB Cloud Drive:\n- Files Synced: ${res.syncedCount}\n- Total Uploaded: ${mb} MB\n- Tenant: ${caller.displayName} (${caller.role.toUpperCase()})`,
              },
            ],
          };
        }

        case 'drive_list_projects': {
          const includeAll = Boolean(args.includeAllTenants);
          if (includeAll && caller.role !== 'owner') {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `⛔ Access Denied (HTTP 403 Forbidden): Standard user "${caller.username}" cannot inspect other developers' workspaces. Only the Owner has global viewing privileges.`,
                },
              ],
            };
          }

          const projects = this.driveService.listProjects(caller.id);
          const formatted = projects.map((p) => ({
            name: p.name,
            developer: p.tenantName,
            tenantId: p.tenantId,
            fileCount: p.fileCount,
            sizeMB: (p.totalBytes / (1024 * 1024)).toFixed(1),
            lastSynced: new Date(p.lastSyncedAt).toLocaleString(),
          }));

          return {
            content: [
              {
                type: 'text',
                text: `📂 5TB Cloud Drive Projects (${projects.length} accessible by ${caller.displayName}):\n\n` +
                  JSON.stringify(formatted, null, 2),
              },
            ],
          };
        }

        case 'drive_quota_status': {
          const quota = this.driveService.getQuota(caller.id);
          const totalTB = (quota.totalBytes / (1024 ** 4)).toFixed(2);
          const freeTB = (quota.freeBytes / (1024 ** 4)).toFixed(2);
          const usedGB = (quota.usedBytes / (1024 ** 3)).toFixed(2);
          const tenantUsedGB = (quota.tenantUsedBytes / (1024 ** 3)).toFixed(2);

          const summary = `📊 5TB Cloud Drive Quota Status:
- Capacity: ${totalTB} TB (5,000 GB)
- Free Space: ${freeTB} TB
- Total Used (All Tenants): ${usedGB} GB
- Your Usage (${caller.displayName}): ${tenantUsedGB} GB
- Role: ${caller.role === 'owner' ? '👑 OWNER (Full Global Access)' : '👤 DEVELOPER (Scoped Sandbox)'}`;

          return {
            content: [{ type: 'text', text: summary }],
          };
        }

        default:
          return {
            isError: true,
            content: [{ type: 'text', text: `Unknown MCP tool: "${name}"` }],
          };
      }
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text', text: `MCP Execution Error: ${err?.message || err}` }],
      };
    }
  }
}
