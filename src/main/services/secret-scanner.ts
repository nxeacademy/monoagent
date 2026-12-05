export interface SecretFinding {
  kind: string;
  line: number;
  redacted: string;
}

const PATTERNS: Array<{ kind: string; re: RegExp }> = [
  { kind: 'NVIDIA API key', re: /nvapi-[A-Za-z0-9_\-]{20,}/ },
  { kind: 'OpenAI-style key', re: /sk-[A-Za-z0-9]{20,}/ },
  { kind: 'AWS access key', re: /AKIA[0-9A-Z]{16}/ },
  { kind: 'GitHub token', re: /gh[opsu]_[A-Za-z0-9]{30,}/ },
  { kind: 'Google API key', re: /AIza[0-9A-Za-z_\-]{30,}/ },
  { kind: 'Generic bearer/JWT', re: /eyJ[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/ },
  { kind: 'Private key block', re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

/** Secret scanner (feature 48): finds credential-shaped strings in content about to be written/committed. */
export function scanForSecrets(content: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const lines = (content || '').split('\n');
  lines.forEach((line, i) => {
    for (const p of PATTERNS) {
      const m = line.match(p.re);
      if (m) {
        findings.push({
          kind: p.kind,
          line: i + 1,
          redacted: `${m[0].slice(0, 6)}••••••${m[0].slice(-2)}`,
        });
      }
    }
  });
  return findings;
}

export function redactSecrets(text: string): string {
  let out = text || '';
  for (const p of PATTERNS) {
    out = out.replace(new RegExp(p.re.source, 'g'), (m) => `${m.slice(0, 6)}••••••`);
  }
  return out;
}
