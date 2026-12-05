import * as fs from 'fs';
import * as path from 'path';
import { ProjectManifest } from '../../shared/types';

export class ProjectScannerService {
  public scanProject(projectPath: string): ProjectManifest {
    const pkgPath = path.join(projectPath, 'package.json');
    const requirementsPath = path.join(projectPath, 'requirements.txt');
    const cargoPath = path.join(projectPath, 'Cargo.toml');

    let manifest: ProjectManifest = {
      scripts: {},
      dependencies: {},
      devDependencies: {},
      framework: 'Unknown',
      language: 'Unknown',
      packageManager: 'unknown',
    };

    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        manifest.name = pkg.name;
        manifest.version = pkg.version;
        manifest.scripts = pkg.scripts || {};
        manifest.dependencies = pkg.dependencies || {};
        manifest.devDependencies = pkg.devDependencies || {};
        manifest.packageManager = 'npm';

        // Check yarn/pnpm lockfiles
        if (fs.existsSync(path.join(projectPath, 'pnpm-lock.yaml'))) {
          manifest.packageManager = 'pnpm';
        } else if (fs.existsSync(path.join(projectPath, 'yarn.lock'))) {
          manifest.packageManager = 'yarn';
        }

        // Detect Framework
        const allDeps = { ...manifest.dependencies, ...manifest.devDependencies };
        if (allDeps['next']) manifest.framework = 'Next.js';
        else if (allDeps['react']) manifest.framework = 'React';
        else if (allDeps['vue']) manifest.framework = 'Vue';
        else if (allDeps['@angular/core']) manifest.framework = 'Angular';
        else if (allDeps['express']) manifest.framework = 'Express.js';
        else if (allDeps['@nestjs/core']) manifest.framework = 'NestJS';
        else if (allDeps['electron']) manifest.framework = 'Electron';
        else manifest.framework = 'Node.js';

        // Detect Language
        if (allDeps['typescript'] || fs.existsSync(path.join(projectPath, 'tsconfig.json'))) {
          manifest.language = 'TypeScript';
        } else {
          manifest.language = 'JavaScript';
        }
      } catch (e) {
        console.error('Error parsing package.json:', e);
      }
    } else if (fs.existsSync(requirementsPath)) {
      manifest.language = 'Python';
      manifest.packageManager = 'pip';
      manifest.framework = 'Python Script / App';
    } else if (fs.existsSync(cargoPath)) {
      manifest.language = 'Rust';
      manifest.packageManager = 'cargo';
      manifest.framework = 'Rust Binary / Crate';
    }

    return manifest;
  }
}

