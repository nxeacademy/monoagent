/**
 * Tool-call inspector (best-agent #19, Aider/Cline safety-pattern):
 * an INDEPENDENT, deterministic rule layer that inspects shell commands
 * and file paths BEFORE execution — separate from the model's judgement
 * and from the permission-mode policy. It returns allow / deny / ask with
 * a human-readable reason. Deny is reserved for patterns that are almost
 * never legitimate inside a coding workspace (disk destruction, reverse
 * shells, credential exfiltration); ask escalates to the human even in
 * permissive modes.
 */

export type InspectorVerdict = 'allow' | 'deny' | 'ask';
export interface InspectorFinding {
  verdict: InspectorVerdict;
  rule: string;
  reason: string;
}

const ALLOW: InspectorFinding = { verdict: 'allow', rule: 'default', reason: '' };

function deny(rule: string, reason: string): InspectorFinding {
  return { verdict: 'deny', rule, reason };
}
function ask(rule: string, reason: string): InspectorFinding {
  return { verdict: 'ask', rule, reason };
}

const CREDENTIAL_PATH_RE =
  /(^|[/\\])(\.ssh|\.aws|\.gnupg|\.azure|\.config[/\\]gh|credentials|\.env($|\.)|id_rsa|id_ed25519|id_ecdsa|\.netrc|shadow$|sudoers)/i;

export function inspectShellCommand(rawCommand: string): InspectorFinding {
  const cmd = String(rawCommand || '');
  const lower = cmd.toLowerCase();

  // --- Deny: destruction / takeover / exfiltration -------------------------
  if (/:\s*\(\s*\)\s*\{[^}]*:\s*\|\s*:/.test(cmd)) {
    return deny('fork-bomb', 'Fork bomb pattern detected.');
  }
  if (/\bmkfs(\.\w+)?\b/.test(lower) || /\bdd\b[^|;&]*\bof=\/dev\/(sd|hd|nvme|disk)/.test(lower)) {
    return deny('disk-destroy', 'Command formats or raw-writes a block device.');
  }
  if (/\b(bash|sh|zsh)\b[^|;&]*>&\s*\/dev\/tcp\//.test(lower) || /\bnc(at)?\b[^|;&]*\s-e\b/.test(lower)) {
    return deny('reverse-shell', 'Reverse-shell pattern (shell bound to a network socket).');
  }
  if (/\b(curl|wget)\b[^|;&]*(\.ssh|\.aws|id_rsa|id_ed25519|\.env\b|\.netrc|credentials)/.test(lower)) {
    return deny('credential-exfil', 'Command sends credential material over the network.');
  }
  if (/\b(curl|wget)\b[^|;&]*-d\s*@?[^|;&]*(\.ssh|\.aws|\.env\b|id_rsa)/.test(lower)) {
    return deny('credential-exfil', 'Command uploads a credential file over the network.');
  }
  if (/\bchmod\b[^|;&]*\b777\b[^|;&]*\s\/(\s|$)/.test(lower) || /\brm\s+(-[a-z]*\s+)*--no-preserve-root\b/.test(lower)) {
    return deny('root-destroy', 'Command targets the filesystem root destructively.');
  }
  if (/>\s*\/dev\/(sd|hd|nvme|disk)\w*/.test(lower)) {
    return deny('disk-destroy', 'Command redirects output onto a raw block device.');
  }
  if (/\b(base64|xxd|od)\b[^|]*(\.ssh|id_rsa|\.env\b)[^|]*\|\s*(curl|wget|nc)\b/.test(lower)) {
    return deny('credential-exfil', 'Encoded credential material piped to a network tool.');
  }

  // --- Ask: powerful but sometimes legitimate ------------------------------
  if (/\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/.test(lower)) {
    return ask('recursive-delete', 'Recursive forced delete — confirm the target is intended.');
  }
  if (/\bsudo\b/.test(lower)) {
    return ask('sudo', 'Command requests elevated privileges (sudo).');
  }
  if (/\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(bash|sh|zsh)\b/.test(lower)) {
    return ask('download-execute', 'Command downloads and executes a remote script.');
  }
  if (/\bgit\s+push\b[^|;&]*(--force|-f\b)/.test(lower)) {
    return ask('force-push', 'Force-push can rewrite shared history.');
  }
  if (/\b(npm|pnpm|yarn)\s+publish\b/.test(lower) || /\bgh\s+release\s+create\b/.test(lower)) {
    return ask('publish', 'Command publishes a package or release.');
  }
  if (/\b(shutdown|reboot|poweroff|halt)\b/.test(lower)) {
    return ask('power', 'Command changes the machine power state.');
  }
  if (/\bkill\s+-9\s+1\b|\bpkill\b[^|;&]*\s-u\s+(root|0)\b/.test(lower)) {
    return ask('mass-kill', 'Command kills processes broadly.');
  }
  if (CREDENTIAL_PATH_RE.test(cmd) && /\b(cat|cp|mv|tar|zip|scp|rsync)\b/.test(lower)) {
    return ask('credential-access', 'Command reads or copies credential material.');
  }

  return ALLOW;
}

export function inspectFilePath(rawPath: string): InspectorFinding {
  const p = String(rawPath || '').replace(/\\/g, '/');
  if (CREDENTIAL_PATH_RE.test(p)) {
    return ask(
      'credential-path',
      `Path touches credential material (${p.split('/').pop()}). Confirm this access is intended.`
    );
  }
  if (/^\/(etc|usr|bin|sbin|boot|sys|proc)\//.test(p) || /^\/System\//.test(p) || /^C:\/Windows\//i.test(p)) {
    return ask('system-path', 'Path is inside a system directory.');
  }
  return ALLOW;
}
