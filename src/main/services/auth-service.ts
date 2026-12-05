import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { UserAccount, UserRole } from '../../shared/types';

const FIVE_TB_BYTES = 5 * 1024 * 1024 * 1024 * 1024; // 5,497,558,138,880 bytes
const ONE_TB_BYTES = 1 * 1024 * 1024 * 1024 * 1024;

export class AuthService {
  private configDir: string;
  private registryFile: string;
  private users: UserAccount[] = [];
  private activeUserId: string = 'usr_owner_001';

  constructor() {
    this.configDir = path.join(os.homedir(), '.monoagent', 'cloud_auth');
    this.registryFile = path.join(this.configDir, 'tenants-registry.json');
    this.init();
  }

  private init() {
    try {
      if (!fs.existsSync(this.configDir)) {
        fs.mkdirSync(this.configDir, { recursive: true });
      }

      if (fs.existsSync(this.registryFile)) {
        const raw = fs.readFileSync(this.registryFile, 'utf8');
        const data = JSON.parse(raw);
        this.users = data.users || [];
        this.activeUserId = data.activeUserId || 'usr_owner_001';
      }

      if (this.users.length === 0) {
        // Seed default multi-tenant accounts
        this.users = [
          {
            id: 'usr_owner_001',
            username: 'admin',
            displayName: 'Imon Khan (Owner / Lead Architect)',
            email: 'imon@monoagent.cloud',
            role: 'owner',
            createdAt: Date.now(),
            lastLoginAt: Date.now(),
            quotaBytes: FIVE_TB_BYTES,
            usedBytes: 142 * 1024 * 1024 * 1024, // 142 GB
            projectCount: 4,
          },
          {
            id: 'usr_dev_alice_102',
            username: 'alice',
            displayName: 'Alice Chen (UI/UX Specialist)',
            email: 'alice@monoagent.team',
            role: 'user',
            createdAt: Date.now() - 86400000 * 5,
            lastLoginAt: Date.now() - 3600000 * 2,
            quotaBytes: ONE_TB_BYTES,
            usedBytes: 38 * 1024 * 1024 * 1024, // 38 GB
            projectCount: 2,
          },
          {
            id: 'usr_dev_bob_103',
            username: 'bob',
            displayName: 'Bob Miller (Systems & Core Builder)',
            email: 'bob@monoagent.team',
            role: 'user',
            createdAt: Date.now() - 86400000 * 12,
            lastLoginAt: Date.now() - 86400000,
            quotaBytes: ONE_TB_BYTES,
            usedBytes: 54 * 1024 * 1024 * 1024, // 54 GB
            projectCount: 3,
          },
        ];
        this.activeUserId = 'usr_owner_001';
        this.save();
      }
    } catch (e) {
      console.error('[AuthService] Init error:', e);
    }
  }

  private save() {
    try {
      fs.writeFileSync(
        this.registryFile,
        JSON.stringify(
          {
            users: this.users,
            activeUserId: this.activeUserId,
            updatedAt: Date.now(),
          },
          null,
          2
        ),
        'utf8'
      );
    } catch (e) {
      console.error('[AuthService] Save error:', e);
    }
  }

  public getCurrentUser(): UserAccount {
    const user = this.users.find((u) => u.id === this.activeUserId) || this.users[0];
    return { ...user };
  }

  public isOwner(userId?: string): boolean {
    const targetId = userId || this.activeUserId;
    const user = this.users.find((u) => u.id === targetId);
    return user?.role === 'owner';
  }

  public canAccessTenant(requestingUserId: string, targetTenantId: string): boolean {
    if (this.isOwner(requestingUserId)) return true;
    return requestingUserId === targetTenantId;
  }

  public listUsers(requestingUserId?: string): UserAccount[] {
    const callerId = requestingUserId || this.activeUserId;
    if (this.isOwner(callerId)) {
      // Owner can view all team members and their metrics
      return this.users.map((u) => ({ ...u }));
    }
    // Standard user can only see their own account details
    return this.users.filter((u) => u.id === callerId).map((u) => ({ ...u }));
  }

  public switchUser(userId: string): { success: boolean; user?: UserAccount; error?: string } {
    const user = this.users.find((u) => u.id === userId);
    if (!user) {
      return { success: false, error: 'User not found in registry.' };
    }
    this.activeUserId = user.id;
    user.lastLoginAt = Date.now();
    this.save();
    return { success: true, user: { ...user } };
  }

  public createUser(
    requestingUserId: string,
    data: { username: string; displayName: string; email: string; role?: UserRole }
  ): { success: boolean; user?: UserAccount; error?: string } {
    if (!this.isOwner(requestingUserId)) {
      return { success: false, error: 'Access Denied: Only Owner can create new users.' };
    }

    const cleanUsername = data.username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanUsername) {
      return { success: false, error: 'Invalid username.' };
    }

    if (this.users.some((u) => u.username === cleanUsername || u.email === data.email)) {
      return { success: false, error: 'A user with this username or email already exists.' };
    }

    const newUser: UserAccount = {
      id: `usr_dev_${cleanUsername}_${Date.now().toString(36)}`,
      username: cleanUsername,
      displayName: data.displayName || cleanUsername,
      email: data.email,
      role: data.role || 'user',
      createdAt: Date.now(),
      lastLoginAt: Date.now(),
      quotaBytes: data.role === 'owner' ? FIVE_TB_BYTES : ONE_TB_BYTES,
      usedBytes: 0,
      projectCount: 0,
    };

    this.users.push(newUser);
    this.save();
    return { success: true, user: { ...newUser } };
  }

  public updateStorageMetrics(tenantId: string, usedBytesDelta: number, projectCountDelta: number = 0) {
    const user = this.users.find((u) => u.id === tenantId);
    if (user) {
      user.usedBytes = Math.max(0, user.usedBytes + usedBytesDelta);
      if (projectCountDelta !== 0) {
        user.projectCount = Math.max(0, user.projectCount + projectCountDelta);
      }
      this.save();
    }
  }
}
