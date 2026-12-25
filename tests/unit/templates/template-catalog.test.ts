import '../../setup/test-env';
import { describe, expect, it } from 'vitest';
import { detectFramework } from '@api/build-config/framework-detector';
import { buildConfigFor } from '@api/build-config/resolve-commands';
import { TEMPLATES } from '@api/templates/template-catalog';

/** What the detector reads from each template's repository. */
const SOURCES: Record<string, { packageJson: object; next?: { filename: string; source: string } }> = {
  'vite-react': { packageJson: { scripts: { build: 'vite build' }, dependencies: { react: '^19' }, devDependencies: { vite: '^7' } } },
  vue: { packageJson: { scripts: { build: 'vite build' }, dependencies: { vue: '^3' }, devDependencies: { vite: '^7' } } },
  svelte: { packageJson: { scripts: { build: 'vite build' }, devDependencies: { svelte: '^5', vite: '^7' } } },
  'next-static': {
    packageJson: { scripts: { build: 'next build' }, dependencies: { next: '^16', react: '^19' } },
    next: { filename: 'next.config.mjs', source: "export default { output: 'export' };" },
  },
};

describe('template catalog', () => {
  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s is detected as the catalog says', (id, template) => {
    const { packageJson, next } = SOURCES[id]!;
    const files = ['package.json', 'package-lock.json', ...(next ? [next.filename] : [])];
    const { preset } = detectFramework({ rootFiles: files, packageJson }, next);
    expect(preset.id).toBe(template.presetId);
    expect(preset.deploymentType).toBe('STATIC');
    expect(preset.requiresUnsupportedRuntime).toBe(false);
    expect(buildConfigFor(preset, files, packageJson).installCommand).toBe('npm ci --legacy-peer-deps');
  });
});

describe('buildConfigFor without a recognised framework', () => {
  const { preset } = detectFramework({ rootFiles: ['package.json'], packageJson: { dependencies: { express: '^5' } } });

  it('installs only with a package.json and builds only with a build script', () => {
    expect(preset.id).toBe('static');
    expect(buildConfigFor(preset, ['index.html'], null)).toEqual({ installCommand: '', buildCommand: '', outputDirectory: '.' });
    expect(buildConfigFor(preset, ['package.json', 'yarn.lock'], { scripts: { build: 'webpack' } })).toEqual({
      installCommand: 'yarn install --frozen-lockfile',
      buildCommand: 'npm run build',
      outputDirectory: '.',
    });
  });
});
