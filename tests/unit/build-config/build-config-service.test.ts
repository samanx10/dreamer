import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const listRepoDirectory = vi.fn();
const fetchPackageJson = vi.fn();
const fetchRepoFile = vi.fn();
vi.mock('@api/integrations/github-repo.service', () => ({ listRepoDirectory, fetchPackageJson, fetchRepoFile }));

const { resolveDetectedBuildConfig } = await import('@api/build-config/build-config.service');

const files = (...names: string[]) => names.map((name) => ({ name, type: 'file' }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('resolveDetectedBuildConfig', () => {
  it('fetches package.json and next.config.* in parallel once the listing is known', async () => {
    listRepoDirectory.mockResolvedValue(files('package.json', 'next.config.js', 'package-lock.json'));
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    fetchPackageJson.mockImplementation(async () => {
      started.push('package.json');
      await gate;
      return { dependencies: { next: '15.0.0', react: '19.0.0' } };
    });
    fetchRepoFile.mockImplementation(async () => {
      started.push('next.config');
      await gate;
      return "module.exports = { output: 'export' }";
    });

    const pending = resolveDetectedBuildConfig('tok', 'o/r', 'main', 'apps/web');
    await vi.waitFor(() => expect(started).toHaveLength(2)); // both in flight before either finished
    release();
    const result = await pending;

    expect(fetchRepoFile).toHaveBeenCalledWith('tok', 'o/r', 'apps/web/next.config.js', 'main');
    expect(fetchPackageJson).toHaveBeenCalledWith('tok', 'o/r', 'apps/web', 'main');
    expect(result.framework.id).toBeTruthy();
    expect(result.installCommand).toContain('npm');
  });

  it('skips both reads when the listing has neither file', async () => {
    listRepoDirectory.mockResolvedValue(files('index.html'));
    await resolveDetectedBuildConfig(undefined, 'o/r', 'main', '');
    expect(fetchPackageJson).not.toHaveBeenCalled();
    expect(fetchRepoFile).not.toHaveBeenCalled();
  });

  it('suggests no commands for a plain site without a package.json', async () => {
    listRepoDirectory.mockResolvedValue(files('index.html', 'style.css'));
    const result = await resolveDetectedBuildConfig(undefined, 'o/r', 'main', '');
    expect(result).toMatchObject({ installCommand: '', buildCommand: '', outputDirectory: '.' });
  });

  it('a failing read still rejects the whole detection, as before', async () => {
    listRepoDirectory.mockResolvedValue(files('package.json'));
    fetchPackageJson.mockRejectedValue(new Error('GitHub 502'));
    await expect(resolveDetectedBuildConfig(undefined, 'o/r', 'main', '')).rejects.toThrow('GitHub 502');
  });
});
