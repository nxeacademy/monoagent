import { EventEmitter } from 'events';
import { ApprovalRequest } from '../../shared/types';

export class SecurityService extends EventEmitter {
  private pendingApprovals: Map<string, { request: ApprovalRequest; resolve: (approved: boolean) => void }> = new Map();
  private sandboxChecker: ((command: string) => { allowed: boolean; reason?: string }) | null = null;

  /** Sandbox gate (feature 46): when set, sandbox-blocked commands are refused before any approval prompt. */
  public setSandboxChecker(fn: (command: string) => { allowed: boolean; reason?: string }): void {
    this.sandboxChecker = fn;
  }

  public classifyRisk(command: string): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
    const cmd = command.toLowerCase().trim();

    if (
      cmd.includes('rm -rf /') ||
      cmd.includes('format c:') ||
      cmd.includes('git push --force') ||
      cmd.includes('git push -f')
    ) {
      return 'CRITICAL';
    }

    if (
      cmd.includes('rm -rf') ||
      cmd.includes('rimraf') ||
      cmd.includes('git reset --hard') ||
      cmd.includes('del /f') ||
      cmd.includes('drop table') ||
      cmd.includes('drop database')
    ) {
      return 'HIGH';
    }

    if (
      cmd.includes('npm install') ||
      cmd.includes('npm i') ||
      cmd.includes('pip install') ||
      cmd.includes('yarn add') ||
      cmd.includes('pnpm add')
    ) {
      return 'MEDIUM';
    }

    return 'LOW';
  }

  public async requestApproval(command: string, description: string): Promise<boolean> {
    if (this.sandboxChecker) {
      const verdict = this.sandboxChecker(command);
      if (!verdict.allowed) {
        return false; // Sandbox-blocked: never even prompt
      }
    }
    const riskLevel = this.classifyRisk(command);

    if (riskLevel === 'CRITICAL') {
      return false; // Automatically block critical operations
    }

    if (riskLevel === 'LOW') {
      return true; // Auto-allow low risk
    }

    const id = `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const request: ApprovalRequest = {
      id,
      command,
      description,
      riskLevel,
      status: 'pending',
      createdAt: Date.now(),
    };

    return new Promise((resolve) => {
      this.pendingApprovals.set(id, { request, resolve });
      this.emit('approval-needed', request);
    });
  }

  public handleResponse(id: string, approved: boolean) {
    const item = this.pendingApprovals.get(id);
    if (item) {
      item.request.status = approved ? 'approved' : 'rejected';
      item.resolve(approved);
      this.pendingApprovals.delete(id);
    }
  }
}

