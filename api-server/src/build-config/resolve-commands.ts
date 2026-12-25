import type { FrameworkPreset } from './framework-presets';
import type { PackageJsonShape } from './framework-detector';
import { detectPackageManager } from './package-manager-detector';

export interface BuildCommands {
  installCommand: string;
  buildCommand: string;
  outputDirectory: string;
}

/**
 * The commands a build of this repository runs. The import preview, the wizard
 * and the template checks (scripts/templates/verify.ts) all read them from here,
 * and the wizard stores them on the project as they are, so what the preview
 * shows is what build-engine gets.
 *
 * The lockfile decides how to install; the preset decides how to build. A repo
 * with no recognised framework installs only if it has a package.json, and
 * builds only if that package.json has a build script.
 */
export function buildConfigFor(
  preset: FrameworkPreset,
  rootFiles: readonly string[],
  packageJson?: PackageJsonShape | null
): BuildCommands {
  const { installCommand } = detectPackageManager(rootFiles);
  if (preset.id === 'static') {
    return {
      installCommand: rootFiles.includes('package.json') ? installCommand : '',
      buildCommand: packageJson?.scripts?.build ? 'npm run build' : '',
      outputDirectory: preset.defaultOutputDirectory,
    };
  }
  return { installCommand, buildCommand: preset.defaultBuildCommand, outputDirectory: preset.defaultOutputDirectory };
}
