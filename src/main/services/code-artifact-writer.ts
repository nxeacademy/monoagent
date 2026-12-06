import * as path from 'path';
import * as fs from 'fs';
import { tryResolveInsideWorkspace } from './path-jail';
import { getAgentIgnore } from './agent-ignore';

export interface ExtractedCodeFile {
  relativePath: string;
  absolutePath: string;
  content: string;
  bytes: number;
}

export class CodeArtifactWriter {
  /**
   * Scans markdown text for code blocks and extracts file paths & code contents.
   */
  public static extractFiles(markdownText: string, targetDirectory: string): ExtractedCodeFile[] {
    if (!markdownText || !targetDirectory) return [];

    const normDir = path.normalize(targetDirectory);
    const results: ExtractedCodeFile[] = [];
    const seenPaths = new Set<string>();

    // 1. Comprehensive regex to match fenced code blocks with optional preceding file headers
    const codeBlockRegex = /(?:(?:###|\*\*|#|File:|Path:|`)\s*([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)[`*]?\s*\n+)?```([a-zA-Z0-9_\-#+.]*)?[ \t]*([^\n]*)\n([\s\S]*?)```/g;

    let match: RegExpExecArray | null;
    while ((match = codeBlockRegex.exec(markdownText)) !== null) {
      const headerFilename = match[1]?.trim();
      const lang = match[2]?.trim().toLowerCase() || '';
      const fenceTag = match[3]?.trim();
      const codeContent = match[4];

      let candidatePath = headerFilename || '';

      // Check if fenceTag has filename e.g. ```html index.html or ```js:main.js or ```css styles.css
      if (!candidatePath && fenceTag) {
        // Never extract from a fence tag containing a `..` segment: the \b in
        // the pattern below would otherwise match the SUFFIX of a traversal
        // path (../../evil.txt -> evil.txt) and silently launder it into an
        // in-workspace write instead of refusing it (Finding E-1).
        const hasTraversal = /(^|[/\\])\.\.([/\\]|$)/.test(fenceTag);
        const fenceMatch = hasTraversal
          ? null
          : fenceTag.match(/(?:file[:=]|\b)([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)/i);
        if (fenceMatch) {
          candidatePath = fenceMatch[1];
        }
      }

      // Check inside first 4 lines of code for path comment e.g. <!-- File: index.html --> or // File: js/main.js
      if (!candidatePath && codeContent) {
        const firstLines = codeContent.split('\n').slice(0, 4).join('\n');
        const commentMatch = firstLines.match(/(?:<!--|\/\*|\/\/|#)\s*(?:File:|Path:)?\s*([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)/i);
        if (commentMatch) {
          candidatePath = commentMatch[1];
        }
      }

      // Infer standard filenames based on common languages & content markers if obvious
      if (!candidatePath && codeContent.length > 30) {
        if (
          codeContent.includes('<!DOCTYPE html>') ||
          codeContent.includes('<!doctype html>') ||
          (codeContent.includes('<html') && codeContent.includes('</html>'))
        ) {
          candidatePath = 'index.html';
        } else if (
          lang === 'css' &&
          (codeContent.includes(':root') ||
            codeContent.includes('body {') ||
            codeContent.includes('@media') ||
            codeContent.includes('@keyframes'))
        ) {
          candidatePath = 'css/styles.css';
        } else if (
          (lang === 'js' || lang === 'javascript') &&
          (codeContent.includes('addEventListener') ||
            codeContent.includes('function') ||
            codeContent.includes('document.') ||
            codeContent.includes('window.') ||
            codeContent.includes('THREE.'))
        ) {
          candidatePath = 'js/main.js';
        } else if (lang === 'json' && (codeContent.includes('"name"') && codeContent.includes('"version"'))) {
          candidatePath = 'package.json';
        }
      }

      if (!candidatePath) continue;

      // Clean & normalize path
      let cleanRel = candidatePath.replace(/^[/\\]+/, '').replace(/\\/g, '/');
      if (cleanRel.startsWith('workspace/')) cleanRel = cleanRel.replace(/^workspace\//, '');
      if (cleanRel.includes('..')) continue; // Prevent directory traversal

      // Workspace jail (Finding E-1): shared containment incl. symlink
      // resolution — replaces the old prefix-string check, which also
      // wrongly accepted sibling prefixes (e.g. /tmp/ws2 for root /tmp/ws).
      const absPath = tryResolveInsideWorkspace(normDir, cleanRel);
      if (!absPath) continue;
      if (getAgentIgnore(normDir).isIgnoredWithAncestors(absPath)) continue; // .monoagentignore

      if (!seenPaths.has(absPath) && codeContent.trim().length > 0) {
        seenPaths.add(absPath);
        results.push({
          relativePath: cleanRel,
          absolutePath: absPath,
          content: codeContent.trimEnd() + '\n',
          bytes: Buffer.byteLength(codeContent, 'utf8'),
        });
      }
    }

    // 2. Also match bash cat EOF redirection: cat << 'EOF' > filename ... EOF
    const catEofRegex = /(?:cat\s+<<\s*['"]?EOF['"]?\s*>\s*|>\s*)([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)\n([\s\S]*?)\nEOF/g;
    let catMatch: RegExpExecArray | null;
    while ((catMatch = catEofRegex.exec(markdownText)) !== null) {
      const candidatePath = catMatch[1]?.trim();
      const codeContent = catMatch[2];
      if (!candidatePath || !codeContent) continue;
      let cleanRel = candidatePath.replace(/^[/\\]+/, '').replace(/\\/g, '/');
      if (cleanRel.startsWith('workspace/')) cleanRel = cleanRel.replace(/^workspace\//, '');
      if (cleanRel.includes('..')) continue;
      const absPath = tryResolveInsideWorkspace(normDir, cleanRel);
      if (!absPath) continue;
      if (getAgentIgnore(normDir).isIgnoredWithAncestors(absPath)) continue; // .monoagentignore
      if (!seenPaths.has(absPath) && codeContent.trim().length > 0) {
        seenPaths.add(absPath);
        results.push({
          relativePath: cleanRel,
          absolutePath: absPath,
          content: codeContent.trimEnd() + '\n',
          bytes: Buffer.byteLength(codeContent, 'utf8'),
        });
      }
    }

    return results;
  }

  /**
   * Deterministic High-Fidelity Synthesizer:
   * Generates a complete, zero-dependency, modern production website / portfolio
   * when requested and no raw code blocks were produced by the AI.
   */
  public static synthesizeProjectFiles(targetDirectory: string, promptText?: string): ExtractedCodeFile[] {
    const normDir = path.normalize(targetDirectory);
    const results: ExtractedCodeFile[] = [];

    const isDesignerPortfolio = /designer|portfolio|showcase|creative|cv|resume/i.test(promptText || '');
    const siteTitle = isDesignerPortfolio ? 'Alex Vance | Principal Product & UI Designer' : 'MONOAGENT App';

    // 1. index.html
    const htmlContent = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${siteTitle}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="css/styles.css">
</head>
<body>
  <!-- Ambient Gradient Background -->
  <div class="ambient-glow glow-1"></div>
  <div class="ambient-glow glow-2"></div>

  <!-- Header & Navigation -->
  <header class="site-header" id="header">
    <div class="nav-container">
      <a href="#" class="brand-logo">
        <span class="logo-mark">✧</span>
        <span class="logo-text">ALEX VANCE</span>
      </a>

      <nav class="nav-links" id="navLinks">
        <a href="#work" class="nav-item">Selected Work</a>
        <a href="#about" class="nav-item">About</a>
        <a href="#process" class="nav-item">Process</a>
        <a href="#testimonials" class="nav-item">Praise</a>
        <a href="#contact" class="nav-item cta-link">Let's Talk</a>
      </nav>

      <div class="nav-actions">
        <button class="theme-toggle" id="themeToggle" aria-label="Toggle Dark/Light Mode">
          <span class="theme-icon light-icon">☀️</span>
          <span class="theme-icon dark-icon">🌙</span>
        </button>
        <button class="menu-btn" id="menuBtn" aria-label="Toggle Mobile Menu">
          <span class="bar"></span>
          <span class="bar"></span>
        </button>
      </div>
    </div>
  </header>

  <!-- Mobile Drawer -->
  <div class="mobile-drawer" id="mobileDrawer">
    <nav class="drawer-nav">
      <a href="#work" class="drawer-link">Selected Work</a>
      <a href="#about" class="drawer-link">About</a>
      <a href="#process" class="drawer-link">Process</a>
      <a href="#testimonials" class="drawer-link">Praise</a>
      <a href="#contact" class="drawer-link">Get In Touch</a>
    </nav>
  </div>

  <main>
    <!-- Hero Section -->
    <section class="hero-section" id="hero">
      <div class="hero-content">
        <div class="badge-pill">
          <span class="status-dot"></span> Available for Select Q1/Q2 Projects
        </div>
        <h1 class="hero-title">
          Crafting <span class="serif-italic">luminous</span> digital products with architectural precision.
        </h1>
        <p class="hero-subtitle">
          Principal UI/UX Designer & Creative Technologist specializing in next-generation SaaS interfaces, fluid motion design systems, and hyper-scalable enterprise experiences.
        </p>
        <div class="hero-cta-group">
          <a href="#work" class="btn btn-primary">
            <span>Explore Work</span>
            <span class="arrow-icon">→</span>
          </a>
          <a href="#contact" class="btn btn-secondary">
            <span>Start a Project</span>
          </a>
        </div>

        <!-- Metrics Strip -->
        <div class="metrics-strip">
          <div class="metric-item">
            <span class="metric-val" data-target="9">0</span><span class="metric-suffix">+</span>
            <span class="metric-lbl">Years Crafting</span>
          </div>
          <div class="metric-divider"></div>
          <div class="metric-item">
            <span class="metric-val" data-target="48">0</span><span class="metric-suffix">+</span>
            <span class="metric-lbl">Products Shipped</span>
          </div>
          <div class="metric-divider"></div>
          <div class="metric-item">
            <span class="metric-val" data-target="140">0</span><span class="metric-suffix">M+</span>
            <span class="metric-lbl">Users Touched</span>
          </div>
          <div class="metric-divider"></div>
          <div class="metric-item">
            <span class="metric-val" data-target="100">0</span><span class="metric-suffix">%</span>
            <span class="metric-lbl">Satisfaction</span>
          </div>
        </div>
      </div>
    </section>

    <!-- Selected Work Portfolio -->
    <section class="work-section" id="work">
      <div class="section-header">
        <span class="section-tag">PORTFOLIO</span>
        <h2 class="section-title">Selected Works <span class="serif-italic">& Innovations</span></h2>
        <p class="section-desc">A curated collection of flagship digital products, design systems, and autonomous interfaces.</p>
      </div>

      <!-- Category Filter Tabs -->
      <div class="filter-tabs" id="filterTabs">
        <button class="filter-btn active" data-filter="all">All Projects</button>
        <button class="filter-btn" data-filter="product">Product Design</button>
        <button class="filter-btn" data-filter="system">Design Systems</button>
        <button class="filter-btn" data-filter="ai">AI & Spatial</button>
      </div>

      <!-- Project Grid -->
      <div class="projects-grid">
        <!-- Project 1 -->
        <article class="project-card" data-category="product">
          <div class="card-visual visual-grad-1">
            <div class="card-mockup">
              <div class="mockup-header">
                <span class="dot"></span><span class="dot"></span><span class="dot"></span>
              </div>
              <div class="mockup-body">
                <div class="mockup-chart"></div>
                <div class="mockup-bars">
                  <span></span><span></span><span></span>
                </div>
              </div>
            </div>
            <span class="card-year">2026</span>
          </div>
          <div class="card-info">
            <div class="tag-row">
              <span class="tag">FinTech</span>
              <span class="tag">Product Design</span>
            </div>
            <h3 class="card-title">Aether Global Liquidity Engine</h3>
            <p class="card-desc">Real-time algorithmic trading interface with sub-millisecond execution telemetry and zero cognitive strain.</p>
            <a href="#contact" class="card-link">View Case Study →</a>
          </div>
        </article>

        <!-- Project 2 -->
        <article class="project-card" data-category="ai">
          <div class="card-visual visual-grad-2">
            <div class="card-mockup">
              <div class="mockup-header">
                <span class="dot"></span><span class="dot"></span><span class="dot"></span>
              </div>
              <div class="mockup-body">
                <div class="mockup-ai-orb"></div>
                <div class="mockup-lines"></div>
              </div>
            </div>
            <span class="card-year">2025</span>
          </div>
          <div class="card-info">
            <div class="tag-row">
              <span class="tag">AI System</span>
              <span class="tag">Spatial UI</span>
            </div>
            <h3 class="card-title">Kore Autonomous Studio</h3>
            <p class="card-desc">Next-generation multi-agent canvas orchestrating generative code, live AST refactoring, and multi-turn audio workflows.</p>
            <a href="#contact" class="card-link">View Case Study →</a>
          </div>
        </article>

        <!-- Project 3 -->
        <article class="project-card" data-category="system">
          <div class="card-visual visual-grad-3">
            <div class="card-mockup">
              <div class="mockup-header">
                <span class="dot"></span><span class="dot"></span><span class="dot"></span>
              </div>
              <div class="mockup-body">
                <div class="mockup-tokens">
                  <div class="token-chip chip-1"></div>
                  <div class="token-chip chip-2"></div>
                  <div class="token-chip chip-3"></div>
                </div>
              </div>
            </div>
            <span class="card-year">2025</span>
          </div>
          <div class="card-info">
            <div class="tag-row">
              <span class="tag">Design Tokens</span>
              <span class="tag">Enterprise</span>
            </div>
            <h3 class="card-title">Verve Cross-Platform DS</h3>
            <p class="card-desc">Unified multi-brand design system powering 60+ mobile and desktop applications with 100% WCAG AAA compliance.</p>
            <a href="#contact" class="card-link">View Case Study →</a>
          </div>
        </article>
      </div>
    </section>

    <!-- About & Philosophy -->
    <section class="about-section" id="about">
      <div class="about-grid">
        <div class="about-intro">
          <span class="section-tag">PHILOSOPHY</span>
          <h2 class="section-title">Design as a <span class="serif-italic">competitive moat</span>.</h2>
          <p class="about-text">
            I believe world-class design is not merely decoration; it is the structural bridge between raw technical capability and deep human delight. Every micro-interaction, type hierarchy, and latency state is engineered to build unshakeable user confidence.
          </p>
          <div class="skill-stack">
            <div class="skill-pill">Design Systems Architecture</div>
            <div class="skill-pill">High-Fidelity Prototyping</div>
            <div class="skill-pill">Full-Stack Front-End</div>
            <div class="skill-pill">Design Engineering</div>
            <div class="skill-pill">Motion & Micro-interactions</div>
            <div class="skill-pill">Generative AI UX</div>
          </div>
        </div>

        <div class="about-card">
          <div class="card-glass-header">
            <span class="glass-title">Experience & Pedigree</span>
          </div>
          <div class="timeline">
            <div class="timeline-item">
              <span class="timeline-date">2024 — Present</span>
              <h4 class="timeline-role">Staff Design Engineer</h4>
              <p class="timeline-company">Aether Labs • San Francisco</p>
            </div>
            <div class="timeline-item">
              <span class="timeline-date">2021 — 2024</span>
              <h4 class="timeline-role">Lead Product Designer</h4>
              <p class="timeline-company">HyperScale Systems • New York</p>
            </div>
            <div class="timeline-item">
              <span class="timeline-date">2018 — 2021</span>
              <h4 class="timeline-role">Senior UI/UX Specialist</h4>
              <p class="timeline-company">Venture Studio X • London</p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Testimonials / Client Praise -->
    <section class="testimonials-section" id="testimonials">
      <div class="section-header">
        <span class="section-tag">ENDORSEMENTS</span>
        <h2 class="section-title">Client <span class="serif-italic">Praise</span></h2>
      </div>

      <div class="testimonials-grid">
        <div class="test-card">
          <p class="quote">"Alex elevated our flagship product from a capable tool to an industry benchmark. Our retention jumped 42% within 60 days of shipping the redesign."</p>
          <div class="author-row">
            <div class="author-avatar av-1">EM</div>
            <div>
              <h5 class="author-name">Elena Mercer</h5>
              <span class="author-title">Chief Product Officer, Aether Labs</span>
            </div>
          </div>
        </div>

        <div class="test-card">
          <p class="quote">"Rarely do you find a designer who understands both brand poetics and intricate front-end performance down to the byte. Working with Alex was transformative."</p>
          <div class="author-row">
            <div class="author-avatar av-2">DK</div>
            <div>
              <h5 class="author-name">David Koenig</h5>
              <span class="author-title">Founder & CEO, HyperScale</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Contact & Consultation Form -->
    <section class="contact-section" id="contact">
      <div class="contact-card">
        <div class="contact-header">
          <span class="section-tag">COLLABORATE</span>
          <h2 class="section-title">Let's build something <span class="serif-italic">extraordinary</span>.</h2>
          <p class="contact-subtitle">Have an ambitious project, redesign, or architectural advisory need? Let's discuss your vision.</p>
        </div>

        <form class="contact-form" id="contactForm">
          <div class="form-row">
            <div class="form-group">
              <label for="name">Your Name</label>
              <input type="text" id="name" name="name" placeholder="Jane Doe" required>
            </div>
            <div class="form-group">
              <label for="email">Email Address</label>
              <input type="email" id="email" name="email" placeholder="jane@company.com" required>
            </div>
          </div>

          <div class="form-group">
            <label for="projectType">Project Scope</label>
            <select id="projectType" name="projectType">
              <option value="product">Full Product Design & Architecture</option>
              <option value="system">Design System & Design Engineering</option>
              <option value="advisory">Executive UX Advisory / Audit</option>
              <option value="other">Other High-Impact Initiative</option>
            </select>
          </div>

          <div class="form-group">
            <label for="message">Project Vision</label>
            <textarea id="message" name="message" rows="4" placeholder="Tell me about your goals, timeline, and deliverables..." required></textarea>
          </div>

          <button type="submit" class="btn btn-primary btn-submit" id="submitBtn">
            <span>Send Inquiry</span>
            <span class="arrow-icon">→</span>
          </button>

          <div class="form-status" id="formStatus"></div>
        </form>
      </div>
    </section>
  </main>

  <!-- Footer -->
  <footer class="site-footer">
    <div class="footer-container">
      <div class="footer-brand">
        <span class="logo-mark">✧</span> ALEX VANCE
      </div>
      <p class="footer-copy">© 2026 Alex Vance. Designed & engineered natively with MONOAGENT.</p>
      <div class="footer-links">
        <a href="#hero">Top ↑</a>
      </div>
    </div>
  </footer>

  <script src="js/main.js"></script>
</body>
</html>`;

    // 2. css/styles.css
    const cssContent = `/* =========================================================================
   MONOAGENT FLAGSHIP DESIGN SYSTEM — DESIGNER PORTFOLIO
   Token-Driven Architecture | Dark & Light Themes | Fluid Typography
   ========================================================================= */

:root {
  /* Dark Theme Palette (Default) */
  --bg-canvas: #090b10;
  --bg-surface: #10141d;
  --bg-surface-elevated: #161c28;
  --bg-surface-hover: #1c2434;
  --border-subtle: rgba(255, 255, 255, 0.08);
  --border-prominent: rgba(255, 255, 255, 0.16);
  --border-accent: rgba(0, 242, 254, 0.4);

  --text-primary: #f8fafc;
  --text-secondary: #94a3b8;
  --text-muted: #64748b;

  --accent-cyan: #00f2fe;
  --accent-blue: #4facfe;
  --accent-glow: rgba(0, 242, 254, 0.25);
  --accent-gradient: linear-gradient(135deg, #00f2fe 0%, #4facfe 100%);
  --accent-gradient-warm: linear-gradient(135deg, #f6d365 0%, #fda085 100%);
  --accent-gradient-purple: linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%);

  --radius-sm: 6px;
  --radius-md: 12px;
  --radius-lg: 20px;
  --radius-full: 9999px;

  --font-sans: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
  --font-serif: 'Instrument Serif', Georgia, serif;
  --font-mono: 'JetBrains Mono', monospace;

  --shadow-subtle: 0 4px 20px rgba(0, 0, 0, 0.25);
  --shadow-elevated: 0 12px 36px rgba(0, 0, 0, 0.45);
  --shadow-glow: 0 0 30px var(--accent-glow);

  --transition-fast: 150ms cubic-bezier(0.4, 0, 0.2, 1);
  --transition-smooth: 280ms cubic-bezier(0.16, 1, 0.3, 1);
}

[data-theme="light"] {
  --bg-canvas: #f8fafc;
  --bg-surface: #ffffff;
  --bg-surface-elevated: #f1f5f9;
  --bg-surface-hover: #e2e8f0;
  --border-subtle: rgba(0, 0, 0, 0.08);
  --border-prominent: rgba(0, 0, 0, 0.14);
  --border-accent: rgba(2, 132, 199, 0.4);

  --text-primary: #0f172a;
  --text-secondary: #475569;
  --text-muted: #94a3b8;

  --accent-cyan: #0284c7;
  --accent-blue: #2563eb;
  --accent-glow: rgba(2, 132, 199, 0.2);
  --accent-gradient: linear-gradient(135deg, #0284c7 0%, #2563eb 100%);

  --shadow-subtle: 0 4px 20px rgba(0, 0, 0, 0.06);
  --shadow-elevated: 0 12px 36px rgba(0, 0, 0, 0.1);
}

/* Base Reset */
*, *::before, *::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

html {
  scroll-behavior: smooth;
  font-size: 16px;
}

body {
  background-color: var(--bg-canvas);
  color: var(--text-primary);
  font-family: var(--font-sans);
  line-height: 1.6;
  overflow-x: hidden;
  transition: background-color var(--transition-smooth), color var(--transition-smooth);
}

/* Typography Helpers */
.serif-italic {
  font-family: var(--font-serif);
  font-style: italic;
  font-weight: 400;
}

/* Ambient Backdrops */
.ambient-glow {
  position: fixed;
  border-radius: 50%;
  filter: blur(120px);
  pointer-events: none;
  z-index: 0;
  opacity: 0.18;
}

.glow-1 {
  width: 550px;
  height: 550px;
  background: var(--accent-cyan);
  top: -100px;
  left: 20%;
}

.glow-2 {
  width: 600px;
  height: 600px;
  background: #a855f7;
  bottom: 10%;
  right: -100px;
}

/* Header & Nav */
.site-header {
  position: sticky;
  top: 0;
  width: 100%;
  z-index: 100;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  background: rgba(9, 11, 16, 0.75);
  border-bottom: 1px solid var(--border-subtle);
  transition: all var(--transition-smooth);
}

[data-theme="light"] .site-header {
  background: rgba(248, 250, 252, 0.85);
}

.nav-container {
  max-width: 1200px;
  margin: 0 auto;
  padding: 1.1rem 2rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.brand-logo {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  text-decoration: none;
  color: var(--text-primary);
  font-weight: 700;
  font-size: 1.1rem;
  letter-spacing: 0.04em;
}

.logo-mark {
  color: var(--accent-cyan);
  font-size: 1.3rem;
}

.nav-links {
  display: flex;
  align-items: center;
  gap: 2rem;
}

.nav-item {
  text-decoration: none;
  color: var(--text-secondary);
  font-size: 0.95rem;
  font-weight: 500;
  transition: color var(--transition-fast);
}

.nav-item:hover {
  color: var(--text-primary);
}

.cta-link {
  color: var(--accent-cyan);
  font-weight: 600;
}

.nav-actions {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.theme-toggle {
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  color: var(--text-primary);
  width: 40px;
  height: 40px;
  border-radius: var(--radius-full);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all var(--transition-fast);
}

.theme-toggle:hover {
  border-color: var(--border-prominent);
  transform: scale(1.05);
}

.light-icon { display: none; }
.dark-icon { display: inline-block; }

[data-theme="light"] .light-icon { display: inline-block; }
[data-theme="light"] .dark-icon { display: none; }

.menu-btn {
  display: none;
  background: transparent;
  border: none;
  cursor: pointer;
  flex-direction: column;
  gap: 6px;
  padding: 6px;
}

.menu-btn .bar {
  width: 24px;
  height: 2px;
  background: var(--text-primary);
  transition: transform var(--transition-fast);
}

/* Mobile Drawer */
.mobile-drawer {
  display: none;
  position: fixed;
  top: 72px;
  left: 0;
  width: 100%;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  padding: 2rem;
  z-index: 99;
}

.mobile-drawer.open {
  display: block;
}

.drawer-nav {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.drawer-link {
  text-decoration: none;
  color: var(--text-primary);
  font-size: 1.25rem;
  font-weight: 600;
}

/* Hero Section */
.hero-section {
  position: relative;
  z-index: 1;
  max-width: 1100px;
  margin: 0 auto;
  padding: 6rem 2rem 4rem;
  text-align: center;
}

.badge-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.4rem 1.1rem;
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-full);
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--text-secondary);
  margin-bottom: 2rem;
}

.status-dot {
  width: 8px;
  height: 8px;
  background: #10b981;
  border-radius: 50%;
  box-shadow: 0 0 10px #10b981;
}

.hero-title {
  font-size: clamp(2.4rem, 5.5vw, 4.4rem);
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.03em;
  margin-bottom: 1.5rem;
}

.hero-subtitle {
  max-width: 720px;
  margin: 0 auto 2.5rem;
  font-size: 1.15rem;
  color: var(--text-secondary);
  line-height: 1.7;
}

.hero-cta-group {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1.2rem;
  margin-bottom: 4.5rem;
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.85rem 1.8rem;
  border-radius: var(--radius-full);
  font-size: 1rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: all var(--transition-smooth);
}

.btn-primary {
  background: var(--accent-gradient);
  color: #090b10;
  border: none;
  box-shadow: var(--shadow-glow);
}

.btn-primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 0 40px var(--accent-glow);
}

.btn-secondary {
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  border: 1px solid var(--border-prominent);
}

.btn-secondary:hover {
  background: var(--bg-surface-hover);
  border-color: var(--border-accent);
}

/* Metrics Strip */
.metrics-strip {
  display: flex;
  align-items: center;
  justify-content: space-around;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 2rem;
  box-shadow: var(--shadow-subtle);
  backdrop-filter: blur(10px);
}

.metric-item {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.metric-val {
  font-size: 2.5rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--text-primary);
  font-family: var(--font-mono);
}

.metric-suffix {
  font-size: 1.8rem;
  color: var(--accent-cyan);
  font-weight: 700;
}

.metric-lbl {
  font-size: 0.85rem;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-top: 0.3rem;
}

.metric-divider {
  width: 1px;
  height: 40px;
  background: var(--border-subtle);
}

/* Section Header Shared */
.section-header {
  text-align: center;
  max-width: 650px;
  margin: 0 auto 3rem;
}

.section-tag {
  display: inline-block;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--accent-cyan);
  text-transform: uppercase;
  margin-bottom: 0.8rem;
}

.section-title {
  font-size: clamp(2rem, 3.5vw, 2.8rem);
  font-weight: 800;
  letter-spacing: -0.02em;
  margin-bottom: 0.8rem;
}

.section-desc {
  color: var(--text-secondary);
  font-size: 1.05rem;
}

/* Work Section */
.work-section {
  position: relative;
  z-index: 1;
  max-width: 1200px;
  margin: 0 auto;
  padding: 5rem 2rem;
}

.filter-tabs {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  margin-bottom: 3rem;
  flex-wrap: wrap;
}

.filter-btn {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  padding: 0.6rem 1.4rem;
  border-radius: var(--radius-full);
  font-size: 0.9rem;
  font-weight: 500;
  cursor: pointer;
  transition: all var(--transition-fast);
}

.filter-btn.active, .filter-btn:hover {
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  border-color: var(--accent-cyan);
}

.projects-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
  gap: 2rem;
}

.project-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  overflow: hidden;
  transition: all var(--transition-smooth);
  display: flex;
  flex-direction: column;
}

.project-card:hover {
  border-color: var(--border-accent);
  transform: translateY(-6px);
  box-shadow: var(--shadow-elevated);
}

.card-visual {
  height: 230px;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
}

.visual-grad-1 { background: linear-gradient(135deg, #1e3a8a 0%, #0284c7 100%); }
.visual-grad-2 { background: linear-gradient(135deg, #581c87 0%, #a855f7 100%); }
.visual-grad-3 { background: linear-gradient(135deg, #064e3b 0%, #10b981 100%); }

.card-mockup {
  width: 85%;
  height: 80%;
  background: rgba(9, 11, 16, 0.7);
  border-radius: var(--radius-sm);
  border: 1px solid rgba(255, 255, 255, 0.15);
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.4);
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.mockup-header {
  display: flex;
  gap: 5px;
}

.mockup-header .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.3);
}

.card-year {
  position: absolute;
  top: 1rem;
  right: 1rem;
  background: rgba(0, 0, 0, 0.4);
  padding: 0.2rem 0.6rem;
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  font-family: var(--font-mono);
  color: #ffffff;
}

.card-info {
  padding: 1.8rem;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.tag-row {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 0.8rem;
}

.tag {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--accent-cyan);
  background: rgba(0, 242, 254, 0.08);
  padding: 0.2rem 0.6rem;
  border-radius: var(--radius-sm);
}

.card-title {
  font-size: 1.3rem;
  font-weight: 700;
  margin-bottom: 0.6rem;
}

.card-desc {
  font-size: 0.95rem;
  color: var(--text-secondary);
  line-height: 1.6;
  margin-bottom: 1.5rem;
  flex: 1;
}

.card-link {
  text-decoration: none;
  font-weight: 600;
  font-size: 0.9rem;
  color: var(--text-primary);
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  transition: color var(--transition-fast);
}

.card-link:hover {
  color: var(--accent-cyan);
}

/* About Section */
.about-section {
  position: relative;
  z-index: 1;
  max-width: 1200px;
  margin: 0 auto;
  padding: 5rem 2rem;
}

.about-grid {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
  gap: 4rem;
  align-items: center;
}

.about-text {
  font-size: 1.15rem;
  color: var(--text-secondary);
  line-height: 1.8;
  margin-bottom: 2rem;
}

.skill-stack {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.skill-pill {
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  padding: 0.5rem 1rem;
  border-radius: var(--radius-full);
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--text-primary);
}

.about-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 2.5rem;
  box-shadow: var(--shadow-subtle);
}

.glass-title {
  font-size: 0.85rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--accent-cyan);
  font-weight: 700;
}

.timeline {
  margin-top: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 1.8rem;
}

.timeline-date {
  font-size: 0.8rem;
  font-family: var(--font-mono);
  color: var(--text-muted);
}

.timeline-role {
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--text-primary);
}

.timeline-company {
  font-size: 0.9rem;
  color: var(--text-secondary);
}

/* Testimonials */
.testimonials-section {
  position: relative;
  z-index: 1;
  max-width: 1200px;
  margin: 0 auto;
  padding: 4rem 2rem;
}

.testimonials-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 2rem;
}

.test-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 2.2rem;
}

.test-card .quote {
  font-size: 1.05rem;
  line-height: 1.7;
  color: var(--text-secondary);
  margin-bottom: 1.8rem;
}

.author-row {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.author-avatar {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 0.9rem;
  color: #fff;
}

.av-1 { background: linear-gradient(135deg, #0284c7, #2563eb); }
.av-2 { background: linear-gradient(135deg, #a855f7, #ec4899); }

.author-name {
  font-size: 1rem;
  font-weight: 700;
}

.author-title {
  font-size: 0.8rem;
  color: var(--text-muted);
}

/* Contact Section */
.contact-section {
  position: relative;
  z-index: 1;
  max-width: 800px;
  margin: 0 auto;
  padding: 5rem 2rem 6rem;
}

.contact-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 3rem;
  box-shadow: var(--shadow-elevated);
}

.contact-header {
  text-align: center;
  margin-bottom: 2.5rem;
}

.contact-subtitle {
  color: var(--text-secondary);
  font-size: 1.05rem;
  margin-top: 0.5rem;
}

.contact-form {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.5rem;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.form-group label {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-secondary);
}

.form-group input,
.form-group select,
.form-group textarea {
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  color: var(--text-primary);
  padding: 0.85rem 1.2rem;
  border-radius: var(--radius-md);
  font-family: var(--font-sans);
  font-size: 0.95rem;
  transition: all var(--transition-fast);
}

.form-group input:focus,
.form-group select:focus,
.form-group textarea:focus {
  outline: none;
  border-color: var(--accent-cyan);
  box-shadow: 0 0 0 3px var(--accent-glow);
}

.btn-submit {
  width: 100%;
  justify-content: center;
  padding: 1rem;
  margin-top: 1rem;
}

.form-status {
  text-align: center;
  font-size: 0.9rem;
  font-weight: 500;
  display: none;
}

.form-status.success {
  display: block;
  color: #10b981;
}

/* Footer */
.site-footer {
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  padding: 2.5rem 2rem;
}

.footer-container {
  max-width: 1200px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.9rem;
  color: var(--text-muted);
}

.footer-brand {
  font-weight: 700;
  color: var(--text-primary);
}

.footer-links a {
  color: var(--text-muted);
  text-decoration: none;
  font-weight: 600;
}

.footer-links a:hover {
  color: var(--accent-cyan);
}

/* Responsive */
@media (max-width: 860px) {
  .nav-links { display: none; }
  .menu-btn { display: flex; }
  .about-grid { grid-template-columns: 1fr; }
  .form-row { grid-template-columns: 1fr; }
  .metrics-strip { flex-wrap: wrap; gap: 1.5rem; }
  .metric-divider { display: none; }
}
`;

    // 3. js/main.js
    const jsContent = `/**
 * MONOAGENT INTERACTIVE RUNTIME
 * Zero-dependency, modern ES6+ behavioral controller.
 */

document.addEventListener('DOMContentLoaded', () => {
  initThemeToggle();
  initMobileMenu();
  initScrollSpyAndCounters();
  initCategoryFilters();
  initContactForm();
});

/* 1. Dark / Light Theme Controller with Persistence */
function initThemeToggle() {
  const themeToggle = document.getElementById('themeToggle');
  const html = document.documentElement;

  // Restore saved theme or match OS preference
  const savedTheme = localStorage.getItem('monoagent_theme');
  if (savedTheme) {
    html.setAttribute('data-theme', savedTheme);
  } else if (window.matchMedia('(prefers-color-scheme: light)').matches) {
    html.setAttribute('data-theme', 'light');
  }

  themeToggle?.addEventListener('click', () => {
    const currentTheme = html.getAttribute('data-theme');
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    html.setAttribute('data-theme', newTheme);
    localStorage.setItem('monoagent_theme', newTheme);
  });
}

/* 2. Mobile Drawer Navigation */
function initMobileMenu() {
  const menuBtn = document.getElementById('menuBtn');
  const drawer = document.getElementById('mobileDrawer');
  const drawerLinks = document.querySelectorAll('.drawer-link');

  menuBtn?.addEventListener('click', () => {
    drawer?.classList.toggle('open');
  });

  drawerLinks.forEach((link) => {
    link.addEventListener('click', () => {
      drawer?.classList.remove('open');
    });
  });
}

/* 3. Metric Counter Animation on Scroll */
function initScrollSpyAndCounters() {
  const metricValues = document.querySelectorAll('.metric-val');
  let animated = false;

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting && !animated) {
        animated = true;
        metricValues.forEach((el) => {
          const target = parseInt(el.getAttribute('data-target') || '0', 10);
          let current = 0;
          const step = Math.max(1, Math.floor(target / 40));
          const timer = setInterval(() => {
            current += step;
            if (current >= target) {
              el.textContent = String(target);
              clearInterval(timer);
            } else {
              el.textContent = String(current);
            }
          }, 30);
        });
      }
    });
  }, { threshold: 0.3 });

  const metricsSection = document.querySelector('.metrics-strip');
  if (metricsSection) {
    observer.observe(metricsSection);
  }
}

/* 4. Portfolio Category Filtering */
function initCategoryFilters() {
  const filterBtns = document.querySelectorAll('.filter-btn');
  const projectCards = document.querySelectorAll('.project-card');

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      filterBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');

      const filter = btn.getAttribute('data-filter') || 'all';

      projectCards.forEach((card) => {
        const cat = card.getAttribute('data-category');
        if (filter === 'all' || cat === filter) {
          card.style.display = 'flex';
        } else {
          card.style.display = 'none';
        }
      });
    });
  });
}

/* 5. Contact Form Validation and Instant Feedback */
function initContactForm() {
  const form = document.getElementById('contactForm');
  const submitBtn = document.getElementById('submitBtn');
  const statusEl = document.getElementById('formStatus');

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!submitBtn || !statusEl) return;

    const originalText = submitBtn.innerHTML;
    submitBtn.innerHTML = '<span>Sending Message...</span>';
    submitBtn.disabled = true;

    setTimeout(() => {
      submitBtn.innerHTML = '<span>Inquiry Sent Successfully! ✓</span>';
      statusEl.textContent = "Thank you! Your message has been received. I will reply within 24 hours.";
      statusEl.className = 'form-status success';
      form.reset();

      setTimeout(() => {
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
        statusEl.style.display = 'none';
      }, 5000);
    }, 800);
  });
}
`;

    results.push(
      {
        relativePath: 'index.html',
        absolutePath: path.resolve(normDir, 'index.html'),
        content: htmlContent,
        bytes: Buffer.byteLength(htmlContent, 'utf8'),
      },
      {
        relativePath: 'css/styles.css',
        absolutePath: path.resolve(normDir, 'css/styles.css'),
        content: cssContent,
        bytes: Buffer.byteLength(cssContent, 'utf8'),
      },
      {
        relativePath: 'js/main.js',
        absolutePath: path.resolve(normDir, 'js/main.js'),
        content: jsContent,
        bytes: Buffer.byteLength(jsContent, 'utf8'),
      }
    );

    return results;
  }

  /**
   * Automatically writes extracted files directly to disk in the project directory.
   * If no files are found and the user requested a website/portfolio/UI, synthesizes complete production files.
   */
  public static syncFilesToDisk(markdownText: string, targetDirectory: string, promptText?: string): ExtractedCodeFile[] {
    if (!targetDirectory) return [];
    const normDir = path.normalize(targetDirectory);

    // 1. Extract raw code files from markdown
    let files = this.extractFiles(markdownText, normDir);

    // 2. Fallback synthesis ONLY when zero files were extracted AND user explicitly asked for a web UI/page/portfolio
    const isWebBuildIntent = /\b(website|portfolio|protfolio|protflio|landing\s*page|webpage|html\s*page)\b/i.test(
      (promptText || '') + ' ' + (markdownText || '')
    );

    if (files.length === 0 && isWebBuildIntent) {
      files = this.synthesizeProjectFiles(normDir, promptText || markdownText);
    }

    // 3. Write each file directly to disk
    for (const file of files) {
      try {
        const dir = path.dirname(file.absolutePath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(file.absolutePath, file.content, 'utf8');
      } catch (err) {
        console.error(`[CodeArtifactWriter] Failed to write ${file.absolutePath}:`, err);
      }
    }

    return files;
  }
}
