import * as fs from 'fs';
import * as path from 'path';

/**
 * Recipes (best-agent #15, Windsurf/Cursor workflow pattern): validated,
 * parameterised workflow files the user keeps in the project at
 * `.monoagent/recipes/*.recipe.yaml` and runs with one click. A recipe is
 * a named prompt template: parameters with defaults plus an ordered step
 * list; running it renders the steps ({{param}} substitution) into one
 * agent prompt.
 *
 * The format is a deliberately constrained YAML subset (no YAML library
 * is bundled): top-level `name:` / `description:`, a `params:` block of
 * indented `key: value` pairs, and a `steps:` block of indented `- item`
 * lines. Anything outside that grammar is a validation error with a line
 * number — never a silent mis-parse.
 */

export interface Recipe {
  id: string;
  name: string;
  description: string;
  params: Record<string, string>;
  steps: string[];
  filePath: string;
}

export interface RecipeParseResult {
  recipe?: Recipe;
  error?: string;
}

const PARAM_KEY_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

export function parseRecipe(content: string, filePath: string): RecipeParseResult {
  const lines = content.split(/\r?\n/);
  let name = '';
  let description = '';
  const params: Record<string, string> = {};
  const steps: string[] = [];
  let section: 'top' | 'params' | 'steps' = 'top';

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    if (!raw.trim() || raw.trim().startsWith('#')) continue;

    if (!/^\s/.test(raw)) {
      const m = /^([A-Za-z]+):\s*(.*)$/.exec(raw.trim());
      if (!m) return { error: `Line ${lineNo}: expected "key: value" at the top level.` };
      const [, key, value] = m;
      if (key === 'name') {
        name = value.trim();
        section = 'top';
      } else if (key === 'description') {
        description = value.trim();
        section = 'top';
      } else if (key === 'params') {
        if (value.trim()) return { error: `Line ${lineNo}: "params:" takes no inline value.` };
        section = 'params';
      } else if (key === 'steps') {
        if (value.trim()) return { error: `Line ${lineNo}: "steps:" takes no inline value.` };
        section = 'steps';
      } else {
        return { error: `Line ${lineNo}: unknown top-level key "${key}" (allowed: name, description, params, steps).` };
      }
      continue;
    }

    // Indented lines belong to the current block.
    const trimmed = raw.trim();
    if (section === 'params') {
      const m = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(trimmed);
      if (!m) return { error: `Line ${lineNo}: expected an indented "key: value" param.` };
      if (!PARAM_KEY_RE.test(m[1])) return { error: `Line ${lineNo}: invalid param name "${m[1]}".` };
      params[m[1]] = m[2].trim();
    } else if (section === 'steps') {
      if (!trimmed.startsWith('- ')) return { error: `Line ${lineNo}: steps must be indented "- ..." lines.` };
      const step = trimmed.slice(2).trim();
      if (!step) return { error: `Line ${lineNo}: empty step.` };
      steps.push(step);
    } else {
      return { error: `Line ${lineNo}: indented line outside of a params:/steps: block.` };
    }
  }

  if (!name) return { error: 'Recipe is missing a "name:".' };
  if (steps.length === 0) return { error: `Recipe "${name}" has no steps.` };

  // Every {{param}} referenced by a step must be declared.
  for (const step of steps) {
    for (const ref of step.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)) {
      if (!(ref[1] in params)) {
        return { error: `Recipe "${name}" step references undeclared param {{${ref[1]}}}.` };
      }
    }
  }

  const id = path.basename(filePath).replace(/\.recipe\.yaml$/i, '');
  return { recipe: { id, name, description, params, steps, filePath } };
}

export function renderRecipe(recipe: Recipe, overrides: Record<string, string> = {}): { prompt?: string; error?: string } {
  const values: Record<string, string> = { ...recipe.params };
  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in recipe.params)) {
      return { error: `Unknown param "${key}" for recipe "${recipe.name}".` };
    }
    values[key] = String(value);
  }
  const substitute = (text: string) =>
    text.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, key) => values[key] ?? '');
  const renderedSteps = recipe.steps.map((s, i) => `${i + 1}. ${substitute(s)}`);
  const prompt = [
    `Run the recipe "${recipe.name}"${recipe.description ? ` — ${substitute(recipe.description)}` : ''}.`,
    'Complete every step in order, verifying as you go:',
    ...renderedSteps,
  ].join('\n');
  return { prompt };
}

export class RecipesService {
  private workspaceRoot = '';

  public setWorkspace(root: string): void {
    this.workspaceRoot = root ? path.normalize(root) : '';
  }

  public recipesDir(): string | null {
    return this.workspaceRoot ? path.join(this.workspaceRoot, '.monoagent', 'recipes') : null;
  }

  public listRecipes(): Array<{ recipe?: Recipe; error?: string; filePath: string }> {
    const dir = this.recipesDir();
    if (!dir) return [];
    let files: string[] = [];
    try {
      files = fs.readdirSync(dir).filter((f) => /\.recipe\.yaml$/i.test(f));
    } catch {
      return [];
    }
    return files.sort().map((f) => {
      const filePath = path.join(dir, f);
      try {
        const parsed = parseRecipe(fs.readFileSync(filePath, 'utf8'), filePath);
        return { ...parsed, filePath };
      } catch (err: any) {
        return { error: `Unreadable recipe file: ${err?.message || err}`, filePath };
      }
    });
  }

  public renderById(id: string, overrides: Record<string, string> = {}): { prompt?: string; error?: string } {
    const found = this.listRecipes().find((r) => r.recipe?.id === id);
    if (!found) return { error: `Recipe "${id}" not found.` };
    if (!found.recipe) return { error: found.error || 'Recipe is invalid.' };
    return renderRecipe(found.recipe, overrides);
  }
}
