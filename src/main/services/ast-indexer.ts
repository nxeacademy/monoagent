import * as fs from 'fs';
import * as path from 'path';

export interface CodebaseSymbol {
  name: string;
  kind: 'function' | 'class' | 'interface' | 'type' | 'variable' | 'component';
  filePath: string;
  line: number;
  signature: string;
}

export interface CodebaseIndex {
  projectPath: string;
  indexedAt: number;
  fileCount: number;
  symbols: CodebaseSymbol[];
  summary: string;
}

export class ASTCodebaseIndexer {
  private cache: Map<string, CodebaseIndex> = new Map();

  public async indexWorkspace(projectPath: string): Promise<CodebaseIndex> {
    if (!fs.existsSync(projectPath)) {
      throw new Error(`Project path does not exist: ${projectPath}`);
    }

    const symbols: CodebaseSymbol[] = [];
    const files = this.collectSourceFiles(projectPath);

    for (const file of files) {
      try {
        const content = fs.readFileSync(file, 'utf-8');
        const fileSymbols = this.parseSymbols(content, path.relative(projectPath, file));
        symbols.push(...fileSymbols);
      } catch {}
    }

    // Build dense, token-efficient architectural summary
    const summary = this.buildSummary(projectPath, files, symbols);

    const index: CodebaseIndex = {
      projectPath,
      indexedAt: Date.now(),
      fileCount: files.length,
      symbols,
      summary,
    };

    this.cache.set(projectPath, index);
    return index;
  }

  public async getCodebaseSummary(projectPath: string): Promise<string> {
    const cached = this.cache.get(projectPath);
    if (cached && Date.now() - cached.indexedAt < 300000) {
      return cached.summary;
    }
    const fresh = await this.indexWorkspace(projectPath);
    return fresh.summary;
  }

  public async searchSymbols(projectPath: string, query: string): Promise<CodebaseSymbol[]> {
    let index = this.cache.get(projectPath);
    if (!index) {
      index = await this.indexWorkspace(projectPath);
    }
    const q = query.toLowerCase();
    return index.symbols
      .filter((s) => s.name.toLowerCase().includes(q) || s.signature.toLowerCase().includes(q))
      .slice(0, 25);
  }

  private collectSourceFiles(dir: string, list: string[] = []): string[] {
    const IGNORE_DIRS = new Set([
      'node_modules',
      '.git',
      'dist',
      'release',
      'build',
      '.next',
      '.turbo',
      'coverage',
      'out',
    ]);

    const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.py', '.json']);

    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (!IGNORE_DIRS.has(entry.name)) {
            this.collectSourceFiles(path.join(dir, entry.name), list);
          }
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (EXTENSIONS.has(ext)) {
            list.push(path.join(dir, entry.name));
          }
        }
      }
    } catch {}

    return list;
  }

  private parseSymbols(content: string, relPath: string): CodebaseSymbol[] {
    const symbols: CodebaseSymbol[] = [];
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      // Exported functions
      const fnMatch = line.match(/^export\s+(?:async\s+)?function\s+([a-zA-Z0-9_$]+)\s*\(([^)]*)\)/);
      if (fnMatch) {
        symbols.push({
          name: fnMatch[1],
          kind: 'function',
          filePath: relPath,
          line: i + 1,
          signature: `export function ${fnMatch[1]}(${fnMatch[2].slice(0, 50)})`,
        });
        continue;
      }

      // Exported const arrow functions or React components
      const constMatch = line.match(/^export\s+const\s+([a-zA-Z0-9_$]+)(?::\s*React\.FC<[^>]*>)?\s*=\s*(?:\([^)]*\)|async\s*\([^)]*\))\s*=>/);
      if (constMatch) {
        const isComponent = /^[A-Z]/.test(constMatch[1]);
        symbols.push({
          name: constMatch[1],
          kind: isComponent ? 'component' : 'function',
          filePath: relPath,
          line: i + 1,
          signature: `export const ${constMatch[1]}`,
        });
        continue;
      }

      // Exported Interfaces
      const ifaceMatch = line.match(/^export\s+interface\s+([a-zA-Z0-9_$]+)/);
      if (ifaceMatch) {
        symbols.push({
          name: ifaceMatch[1],
          kind: 'interface',
          filePath: relPath,
          line: i + 1,
          signature: line.replace('{', '').trim(),
        });
        continue;
      }

      // Exported Types
      const typeMatch = line.match(/^export\s+type\s+([a-zA-Z0-9_$]+)/);
      if (typeMatch) {
        symbols.push({
          name: typeMatch[1],
          kind: 'type',
          filePath: relPath,
          line: i + 1,
          signature: line.slice(0, 80).trim(),
        });
        continue;
      }

      // Exported Classes
      const classMatch = line.match(/^export\s+(?:abstract\s+)?class\s+([a-zA-Z0-9_$]+)/);
      if (classMatch) {
        symbols.push({
          name: classMatch[1],
          kind: 'class',
          filePath: relPath,
          line: i + 1,
          signature: line.replace('{', '').trim(),
        });
        continue;
      }
    }

    return symbols;
  }

  private buildSummary(projectPath: string, files: string[], symbols: CodebaseSymbol[]): string {
    const components = symbols.filter((s) => s.kind === 'component').map((s) => s.name);
    const interfaces = symbols.filter((s) => s.kind === 'interface').map((s) => s.name);
    const functions = symbols.filter((s) => s.kind === 'function').map((s) => s.name);

    return `=== REPOSITORY AST SYMBOL INDEX (@codebase) ===
Root: ${path.basename(projectPath)} (${files.length} source files, ${symbols.length} exported symbols)

Key Components (${components.length}):
${components.slice(0, 15).join(', ')}${components.length > 15 ? '...' : ''}

Key Contracts & Interfaces (${interfaces.length}):
${interfaces.slice(0, 15).join(', ')}${interfaces.length > 15 ? '...' : ''}

Key Exported Functions (${functions.length}):
${functions.slice(0, 15).join(', ')}${functions.length > 15 ? '...' : ''}

Top Files:
${files.slice(0, 12).map((f) => `• ${path.relative(projectPath, f)}`).join('\n')}
=================================================`;
  }
}

export const astCodebaseIndexer = new ASTCodebaseIndexer();
