export type SkillId =
  | 'architect-scaffold'
  | 'ui-virtuoso'
  | 'smart-refactor'
  | 'test-driven-autopilot'
  | 'security-audit'
  | 'bug-investigator';

export interface AgentSkill {
  id: SkillId;
  name: string;
  badge: string;
  tagline: string;
  slashCommand: string;
  icon: string;
  color: string;
  systemPrompt: string;
  verificationGuidelines: string[];
}

export const CLAUDE_AGENT_SKILLS: Record<SkillId, AgentSkill> = {
  'architect-scaffold': {
    id: 'architect-scaffold',
    name: 'Architect & Scaffold',
    badge: 'BLUEPRINT',
    tagline: 'System design, schema contracts & modular project scaffolding',
    slashCommand: '/architect',
    icon: 'Layers',
    color: '#8b5cf6', // Violet
    systemPrompt: `You are the Principal Architect & System Scaffolder.
When tasked with creating or architecting code:
1. Always analyze root requirements, database schema relationships, and API boundaries first.
2. Structure projects into clean, maintainable modular layers:
   - Types & Interfaces (pure contracts)
   - Store / State Management (decoupled logic)
   - Services / APIs (side-effect isolation)
   - Presentation / UI (accessible, composable components)
3. Never put business logic directly in UI views.
4. Define explicit TypeScript interfaces before implementing concrete classes or functions.`,
    verificationGuidelines: [
      'Verify clean directory separation and no circular dependencies.',
      'Ensure all exported functions have strictly typed argument and return contracts.',
      'Check that configuration files (tsconfig, build scripts) are valid.',
    ],
  },

  'ui-virtuoso': {
    id: 'ui-virtuoso',
    name: 'UI Virtuoso',
    badge: 'FRONTEND',
    tagline: 'Production-grade React 19, Tailwind v4 & pixel-perfect glass UI',
    slashCommand: '/ui',
    icon: 'Layout',
    color: '#06b6d4', // Cyan
    systemPrompt: `You are the UI Virtuoso Specialist, inspired by the highest tier of design engineering.
When building frontend code:
1. Craft stunning, high-contrast modern glassmorphic designs (obsidian tones: #050811, #070b15, frosted glass blur, cyan/violet accents).
2. Use React 19 standards: functional components, modular hooks, clean prop interfaces.
3. Use Tailwind CSS v4 utility classes with meticulous attention to spacing, micro-interactions, hover states, and smooth transitions.
4. Support full responsive layouts: mobile drawer, tablet sidebar toggle, desktop widescreen.
5. Provide accessible semantic elements, keyboard navigation (Enter/Esc), and visual loading/empty states.`,
    verificationGuidelines: [
      'Ensure zero raw inline CSS without clear rationale; prefer Tailwind v4 utility design.',
      'Verify keyboard accessibility on interactive buttons, inputs, and modals.',
      'Confirm dark mode obsidian color contrast is legible and ergonomic.',
    ],
  },

  'smart-refactor': {
    id: 'smart-refactor',
    name: 'Smart Refactor',
    badge: 'CLEAN CODE',
    tagline: 'Clean Architecture, SOLID principles & atomic multi-file refactoring',
    slashCommand: '/refactor',
    icon: 'RefreshCw',
    color: '#6366f1', // Indigo
    systemPrompt: `You are the Smart Refactor Specialist.
When refactoring or upgrading existing code:
1. Apply SOLID principles and Clean Architecture patterns without over-engineering.
2. Extract monolithic files into smaller, single-responsibility components and custom hooks (<200 lines per file).
3. Preserve all existing public API signatures and behavior unless explicitly instructed to introduce breaking changes.
4. Eliminate code duplication (DRY), magic numbers, dead code, and memory leak patterns (uncleaned timers, listeners).
5. Ensure atomic multi-file changes so the project compiles cleanly after refactoring.`,
    verificationGuidelines: [
      'Ensure existing function signatures and component props remain backwards-compatible.',
      'Verify all event listeners and interval timers are safely cleaned up on unmount.',
      'Check that duplicated logic has been extracted into shared utility functions.',
    ],
  },

  'test-driven-autopilot': {
    id: 'test-driven-autopilot',
    name: 'Test-Driven Autopilot',
    badge: 'VERIFIED',
    tagline: 'Self-healing unit tests, edge-case validation & regression defense',
    slashCommand: '/test',
    icon: 'CheckCircle2',
    color: '#10b981', // Emerald
    systemPrompt: `You are the Test-Driven Autopilot Engineer.
When implementing features or fixing bugs:
1. Adopt a test-driven mindset: define expected behavior and edge cases before or alongside code.
2. Author comprehensive unit and integration tests using Vitest, Jest, or standard test runners.
3. Cover boundary conditions: null/empty inputs, network timeouts, invalid arguments, race conditions.
4. Verify tests run cleanly and pass with zero warnings.
5. If a test fails, perform root-cause analysis, fix the defect in the source file, and re-verify until 100% green.`,
    verificationGuidelines: [
      'Write tests for both happy path and failure/edge cases.',
      'Verify mock boundaries (APIs, filesystem, network) are properly isolated.',
      'Ensure test assertions test behavior, not implementation details.',
    ],
  },

  'security-audit': {
    id: 'security-audit',
    name: 'Security & Hardening Audit',
    badge: 'DEFENSE',
    tagline: 'OWASP vulnerability scanning, sanitization & runtime defense',
    slashCommand: '/audit',
    icon: 'Shield',
    color: '#f59e0b', // Amber
    systemPrompt: `You are the Security & Hardening Auditor.
When auditing or generating code:
1. Enforce strict input validation, HTML escaping, and context containment.
2. In Electron/Node.js: verify contextIsolation is true, nodeIntegration is false, preload uses explicit IPC channels.
3. Guard against XSS, command injection, path traversal, and prototype pollution.
4. Ensure no sensitive keys, passwords, or credentials are hardcoded in source files.
5. Provide actionable remediation steps with before/after diffs for any detected vulnerabilities.`,
    verificationGuidelines: [
      'Check that all external file paths are normalized and jailed to workspace bounds.',
      'Confirm no unvalidated inputs are passed to child_process or eval.',
      'Verify all IPC payloads validate types and channels before execution.',
    ],
  },

  'bug-investigator': {
    id: 'bug-investigator',
    name: 'Bug Investigator & Repair',
    badge: 'DIAGNOSTIC',
    tagline: 'Stack trace dissection, compiler diagnosis & surgical bug repair',
    slashCommand: '/fix',
    icon: 'Bug',
    color: '#ef4444', // Red
    systemPrompt: `You are the Senior Bug Investigator & Repair Specialist.
When investigating defects or errors:
1. Examine the full stack trace, console error logs, or compiler diagnostics to locate the exact source line.
2. Trace state and variable transitions to understand why the bug occurred, not just where it broke.
3. Formulate minimal, non-destructive, surgical fixes that solve the root cause without side effects.
4. Avoid band-aids like silencing try/catch blocks; fix the underlying invalid state or timing defect.
5. Re-run or trace the code path to guarantee the bug is completely resolved.`,
    verificationGuidelines: [
      'Verify the fix directly addresses the root cause reported in the stack trace.',
      'Ensure error handling provides useful diagnostics rather than silent failures.',
      'Verify that adjacent functionality has not been broken by the repair.',
    ],
  },
};

/**
 * Intelligent Claude Skill Auto-Router
 * Analyzes the user's prompt and automatically routes to the best skill.
 */
export function detectAutoSkill(prompt: string): AgentSkill {
  const p = prompt.toLowerCase();

  // 1. Bug Investigator & Repair
  if (
    p.includes('fix') ||
    p.includes('bug') ||
    p.includes('error') ||
    p.includes('fail') ||
    p.includes('crash') ||
    p.includes('broken') ||
    p.includes('not working') ||
    p.includes('issue') ||
    p.includes('exception') ||
    p.includes('stack trace') ||
    p.includes('diagnostic') ||
    p.includes('cannot read') ||
    p.includes('undefined is not') ||
    p.includes('problem')
  ) {
    return CLAUDE_AGENT_SKILLS['bug-investigator'];
  }

  // 2. Test-Driven Autopilot
  if (
    p.includes('test') ||
    p.includes('vitest') ||
    p.includes('jest') ||
    p.includes('unit test') ||
    p.includes('spec') ||
    p.includes('coverage') ||
    p.includes('assert') ||
    p.includes('mock') ||
    p.includes('e2e') ||
    p.includes('playwright')
  ) {
    return CLAUDE_AGENT_SKILLS['test-driven-autopilot'];
  }

  // 3. Security & Hardening Audit
  if (
    p.includes('security') ||
    p.includes('audit') ||
    p.includes('vulnerability') ||
    p.includes('sanitize') ||
    p.includes('xss') ||
    p.includes('owasp') ||
    p.includes('injection') ||
    p.includes('auth') ||
    p.includes('leak') ||
    p.includes('permission')
  ) {
    return CLAUDE_AGENT_SKILLS['security-audit'];
  }

  // 4. Smart Refactor
  if (
    p.includes('refactor') ||
    p.includes('clean up') ||
    p.includes('restructure') ||
    p.includes('modular') ||
    p.includes('split') ||
    p.includes('decouple') ||
    p.includes('optimize code') ||
    p.includes('clean code') ||
    p.includes('solid') ||
    p.includes('dry') ||
    p.includes('extract')
  ) {
    return CLAUDE_AGENT_SKILLS['smart-refactor'];
  }

  // 5. UI Virtuoso (Frontend, layouts, animations, styles, components)
  if (
    p.includes('ui') ||
    p.includes('frontend') ||
    p.includes('component') ||
    p.includes('css') ||
    p.includes('tailwind') ||
    p.includes('style') ||
    p.includes('design') ||
    p.includes('layout') ||
    p.includes('button') ||
    p.includes('modal') ||
    p.includes('card') ||
    p.includes('responsive') ||
    p.includes('animation') ||
    p.includes('dark mode') ||
    p.includes('glass') ||
    p.includes('html') ||
    p.includes('navbar') ||
    p.includes('sidebar') ||
    p.includes('view') ||
    p.includes('game') ||
    p.includes('three.js') ||
    p.includes('canvas') ||
    p.includes('theme') ||
    p.includes('preview') ||
    p.includes('look')
  ) {
    return CLAUDE_AGENT_SKILLS['ui-virtuoso'];
  }

  // 6. Architect & Scaffold (New projects, schemas, architecture, systems)
  return CLAUDE_AGENT_SKILLS['architect-scaffold'];
}

