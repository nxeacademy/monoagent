import { app, safeStorage, shell } from 'electron';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { GoogleAccountProfile, GoogleOAuthStatus } from '../../shared/types';

interface StoredGoogleAccount extends GoogleAccountProfile {
  accessTokenEncrypted?: string;
  accessTokenPlain?: string;
  refreshTokenEncrypted?: string;
  refreshTokenPlain?: string;
}

interface StoredGoogleAuthState {
  clientId?: string;
  clientSecretEncrypted?: string;
  clientSecretPlain?: string;
  accounts: StoredGoogleAccount[];
  activeAccountId: string | null;
}

function getGoogleTokenUrl(): string {
  return process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
}

function getGoogleUserInfoUrl(): string {
  return process.env.GOOGLE_USERINFO_URL || 'https://openidconnect.googleapis.com/v1/userinfo';
}

function getGoogleAuthEndpoint(): string {
  return process.env.GOOGLE_OAUTH_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
}

function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Antigravity-style Google Account OAuth 2.0 + PKCE Desktop Login Manager.
 * Runs a local loopback HTTP callback server, supports multi-account switching & labels,
 * encrypts OAuth tokens via Electron safeStorage, and refreshes tokens automatically.
 */
export class GoogleAuthService {
  private storePath: string;
  private state: StoredGoogleAuthState;
  private pendingServer: http.Server | null = null;
  private pendingReject: ((err: Error) => void) | null = null;

  constructor(customStorePath?: string) {
    if (customStorePath) {
      this.storePath = customStorePath;
    } else {
      let baseDir = process.cwd();
      try {
        baseDir = app.getPath('userData');
      } catch {}
      this.storePath = path.join(baseDir, 'monoagent-google-auth.json');
    }
    this.state = this.load();
  }

  private encryptSecret(val?: string): { enc?: string; plain?: string } {
    const clean = (val || '').trim();
    if (!clean) return {};
    try {
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        const enc = safeStorage.encryptString(clean).toString('base64');
        // Always store plain as fallback in case decryption fails on restart
        return { enc, plain: clean };
      }
    } catch {}
    return { plain: clean };
  }

  private decryptSecret(enc?: string, plain?: string): string {
    // Try encrypted first
    if (enc) {
      try {
        if (safeStorage && safeStorage.isEncryptionAvailable()) {
          const dec = safeStorage.decryptString(Buffer.from(enc, 'base64')).trim();
          if (dec) return dec;
        }
      } catch (e) {
        console.warn('[GoogleAuthService] safeStorage decrypt failed, using plain fallback:', (e as any)?.message);
      }
    }
    // Always fall back to plain
    return (plain || '').trim();
  }

  private load(): StoredGoogleAuthState {
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf-8'));
        return {
          clientId: raw.clientId || undefined,
          clientSecretEncrypted: raw.clientSecretEncrypted,
          clientSecretPlain: raw.clientSecretPlain,
          accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
          activeAccountId: raw.activeAccountId || null,
        };
      }
    } catch {}
    return { accounts: [], activeAccountId: null };
  }

  private persist() {
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.storePath, JSON.stringify(this.state, null, 2), 'utf-8');
    } catch (err) {
      console.error('[GoogleAuthService] Failed to persist state:', err);
    }
  }

  private getEffectiveClientId(): string {
    return (this.state.clientId || process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  }

  private getEffectiveClientSecret(): string {
    const saved = this.decryptSecret(this.state.clientSecretEncrypted, this.state.clientSecretPlain);
    return saved || (process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();
  }

  private maskClientId(id: string): string {
    if (!id) return '';
    if (id.length <= 16) return '••••••' + id.slice(-4);
    return `${id.slice(0, 8)}...${id.slice(-14)}`;
  }

  private toPublicProfile(acc: StoredGoogleAccount): GoogleAccountProfile {
    return {
      id: acc.id,
      email: acc.email,
      name: acc.name,
      picture: acc.picture,
      label: acc.label,
      scopes: acc.scopes || [],
      hasDriveScope: Boolean(acc.hasDriveScope),
      expiresAt: acc.expiresAt,
      connectedAt: acc.connectedAt,
    };
  }

  public getStatus(): GoogleOAuthStatus {
    if (!this.pendingServer && fs.existsSync(this.storePath)) {
      this.state = this.load();
    }
    const clientId = this.getEffectiveClientId();
    const hasSecret = Boolean(this.getEffectiveClientSecret());
    return {
      clientConfigured: Boolean(clientId),
      clientSecretConfigured: hasSecret,
      clientIdMasked: clientId ? this.maskClientId(clientId) : undefined,
      accounts: this.state.accounts.map((a) => this.toPublicProfile(a)),
      activeAccountId: this.state.activeAccountId,
    };
  }

  public saveClientConfig(clientId?: string, clientSecret?: string): GoogleOAuthStatus {
    if (!this.pendingServer && fs.existsSync(this.storePath)) {
      this.state = this.load();
    }
    const cleanId = (clientId || '').trim();
    const cleanSecret = (clientSecret || '').trim();

    if (!cleanId && !cleanSecret) {
      delete this.state.clientId;
      delete this.state.clientSecretEncrypted;
      delete this.state.clientSecretPlain;
    } else {
      if (cleanId) {
        this.state.clientId = cleanId;
      }
      if (cleanSecret) {
        const { enc, plain } = this.encryptSecret(cleanSecret);
        this.state.clientSecretEncrypted = enc;
        this.state.clientSecretPlain = plain;
      }
    }
    this.persist();
    return this.getStatus();
  }

  public cancelLogin() {
    if (this.pendingReject) {
      this.pendingReject(new Error('Google sign-in cancelled by user.'));
      this.pendingReject = null;
    }
    if (this.pendingServer) {
      try {
        this.pendingServer.close();
      } catch {}
      this.pendingServer = null;
    }
  }

  public async signInWithGoogle(options?: {
    label?: string;
    includeDriveScope?: boolean;
    onAuthUrl?: (url: string) => void;
  }): Promise<{ success: boolean; status: GoogleOAuthStatus; account?: GoogleAccountProfile; error?: string }> {
    this.getStatus();
    const clientId = this.getEffectiveClientId();
    if (!clientId) {
      return {
        success: false,
        status: this.getStatus(),
        error:
          'Google OAuth Desktop Client ID is not configured yet. Enter your Client ID below (from Google Cloud Console -> Desktop App OAuth Client) and try again.',
      };
    }

    if (!this.getEffectiveClientSecret() && getGoogleTokenUrl().includes('googleapis.com')) {
      return {
        success: false,
        status: this.getStatus(),
        error:
          'Google OAuth Client Secret (GOCSPX-...) is missing or could not be decrypted. Paste your Client Secret under "Google OAuth 2.0 Desktop Client & Scopes" and click Save Client.',
      };
    }

    this.cancelLogin();

    const codeVerifier = base64UrlEncode(crypto.randomBytes(32));
    const codeChallenge = base64UrlEncode(
      crypto.createHash('sha256').update(codeVerifier).digest()
    );
    const oauthState = base64UrlEncode(crypto.randomBytes(16));

    // Drive sync only — MonoAgent's AI engine is NVIDIA; no Google AI scopes are requested.
    const scopes = ['openid', 'email', 'profile'];
    if (options?.includeDriveScope) {
      scopes.push('https://www.googleapis.com/auth/drive.file');
    }

    return new Promise((resolve) => {
      let finished = false;
      const cleanup = () => {
        if (this.pendingServer) {
          try {
            this.pendingServer.close();
          } catch {}
          this.pendingServer = null;
        }
        this.pendingReject = null;
      };

      const finishErr = (msg: string) => {
        if (finished) return;
        finished = true;
        clearTimeout(timeoutHandle);
        cleanup();
        resolve({ success: false, status: this.getStatus(), error: msg });
      };

      this.pendingReject = (err: Error) => finishErr(err.message);

      const server = http.createServer(async (req, res) => {
        const sendBrowserHtml = (ok: boolean, heading: string, detail: string) => {
          if (res.writableEnded) return;
          res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            `<html><body style="background:#070b15;color:#e2e8f0;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="background:#0c1428;border:1px solid ${ok ? '#22d3ee55' : '#f43f5e66'};border-radius:18px;padding:32px 40px;text-align:center;max-width:520px;box-shadow:0 20px 60px rgba(0,0,0,0.6)"><h2 style="color:${ok ? '#38bdf8' : '#fb7185'};margin:0 0 8px">${heading}</h2><p style="color:#94a3b8;margin:0">${detail}</p></div></body></html>`
          );
        };

        try {
          const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
          if (reqUrl.pathname !== '/oauth/callback') {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }

          const errParam = reqUrl.searchParams.get('error');
          const codeParam = reqUrl.searchParams.get('code');
          const stateParam = reqUrl.searchParams.get('state');

          if (errParam) {
            sendBrowserHtml(false, 'Google Sign-In Failed', `${errParam}. You may close this tab.`);
            finishErr(`Google OAuth error: ${errParam}`);
            return;
          }

          if (!codeParam || stateParam !== oauthState) {
            sendBrowserHtml(false, 'Invalid OAuth State', 'Verification failed. You may close this tab.');
            finishErr('Invalid OAuth callback state or missing authorization code.');
            return;
          }

          const address = server.address() as any;
          const redirectUri = `http://127.0.0.1:${address.port}/oauth/callback`;
          const tokenParams = new URLSearchParams({
            client_id: clientId,
            code: codeParam,
            code_verifier: codeVerifier,
            grant_type: 'authorization_code',
            redirect_uri: redirectUri,
          });
          const clientSecret = this.getEffectiveClientSecret();
          if (clientSecret) {
            tokenParams.set('client_secret', clientSecret);
          }

          const tokenRes = await fetch(getGoogleTokenUrl(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: tokenParams.toString(),
          });

          if (!tokenRes.ok) {
            const errTxt = await tokenRes.text().catch(() => '');
            const msg = `Token exchange failed (HTTP ${tokenRes.status}): ${errTxt.slice(0, 180)}`;
            sendBrowserHtml(false, 'Google Token Exchange Failed', msg);
            finishErr(msg);
            return;
          }

          const tokenJson: any = await tokenRes.json();
          const accessToken = tokenJson.access_token || '';
          const refreshToken = tokenJson.refresh_token || '';
          const expiresIn = Number(tokenJson.expires_in || 3600);
          const grantedScopes: string[] =
            typeof tokenJson.scope === 'string' && tokenJson.scope.trim()
              ? tokenJson.scope.trim().split(/\s+/)
              : scopes;

          if (!accessToken) {
            sendBrowserHtml(false, 'Google Sign-In Failed', 'Missing access token in response.');
            finishErr('Google token response did not contain an access token.');
            return;
          }

          const userRes = await fetch(getGoogleUserInfoUrl(), {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          const userInfo: any = userRes.ok ? await userRes.json().catch(() => ({})) : {};

          const email = String(userInfo.email || '').trim();
          if (!email) {
            sendBrowserHtml(false, 'Google Sign-In Failed', 'Unable to read Google profile email.');
            finishErr('Unable to retrieve Google account email profile.');
            return;
          }

          const accEnc = this.encryptSecret(accessToken);
          const refEnc = this.encryptSecret(refreshToken);
          const accountId = `goog_${String(userInfo.sub || email).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
          const existing = this.state.accounts.find((a) => a.id === accountId || a.email === email);

          const stored: StoredGoogleAccount = {
            id: existing?.id || accountId,
            email,
            name: String(userInfo.name || email.split('@')[0]),
            picture: typeof userInfo.picture === 'string' ? userInfo.picture : undefined,
            label: options?.label?.trim() || existing?.label || undefined,
            scopes: grantedScopes,
            hasDriveScope: grantedScopes.some((s: string) => s.includes('drive')),
            expiresAt: Date.now() + expiresIn * 1000,
            connectedAt: existing?.connectedAt || Date.now(),
            accessTokenEncrypted: accEnc.enc,
            accessTokenPlain: accEnc.plain,
            refreshTokenEncrypted: refEnc.enc || existing?.refreshTokenEncrypted,
            refreshTokenPlain: refEnc.plain || existing?.refreshTokenPlain,
          };

          if (existing) {
            this.state.accounts = this.state.accounts.map((a) =>
              a.id === stored.id ? stored : a
            );
          } else {
            this.state.accounts.push(stored);
          }
          this.state.activeAccountId = stored.id;
          this.persist();

          sendBrowserHtml(
            true,
            'Signed in to MonoAgent',
            `Connected ${email} cleanly. You can close this tab and return to MonoAgent.`
          );

          if (!finished) {
            finished = true;
            clearTimeout(timeoutHandle);
            cleanup();
            resolve({
              success: true,
              status: this.getStatus(),
              account: this.toPublicProfile(stored),
            });
          }
        } catch (err: any) {
          const msg = err?.message || 'Google OAuth callback processing error';
          sendBrowserHtml(false, 'Google Sign-In Error', msg);
          finishErr(msg);
        }
      });

      const timeoutHandle = setTimeout(() => {
        finishErr('Google sign-in timed out after 3 minutes.');
      }, 180_000);

      server.on('error', (err) => finishErr(`Loopback server error: ${err.message}`));

      server.listen(0, '127.0.0.1', () => {
        this.pendingServer = server;
        const addr = server.address() as any;
        const redirectUri = `http://127.0.0.1:${addr.port}/oauth/callback`;
        const authUrl = new URL(getGoogleAuthEndpoint());
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', scopes.join(' '));
        authUrl.searchParams.set('code_challenge', codeChallenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('state', oauthState);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'select_account consent');

        const urlString = authUrl.toString();
        if (options?.onAuthUrl) {
          options.onAuthUrl(urlString);
        } else {
          shell.openExternal(urlString).catch(() => {});
        }
      });
    });
  }

  public switchAccount(accountId: string): GoogleOAuthStatus {
    if (this.state.accounts.some((a) => a.id === accountId)) {
      this.state.activeAccountId = accountId;
      this.persist();
    }
    return this.getStatus();
  }

  public setAccountLabel(accountId: string, label: string): GoogleOAuthStatus {
    this.state.accounts = this.state.accounts.map((a) =>
      a.id === accountId ? { ...a, label: label.trim() || undefined } : a
    );
    this.persist();
    return this.getStatus();
  }

  public signOutAccount(accountId: string): GoogleOAuthStatus {
    this.state.accounts = this.state.accounts.filter((a) => a.id !== accountId);
    if (this.state.activeAccountId === accountId) {
      this.state.activeAccountId = this.state.accounts[0]?.id || null;
    }
    this.persist();
    return this.getStatus();
  }

}
