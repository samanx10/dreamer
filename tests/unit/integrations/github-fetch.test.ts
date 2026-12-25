import '../../setup/test-env';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRepo, githubFetch } from '@api/integrations/github-repo.service';

afterEach(() => vi.unstubAllGlobals());
const auth = (call: unknown[]) => ((call[1] as RequestInit).headers as Record<string, string>).Authorization;

describe('githubFetch', () => {
  it('repeats a read without an expired token, but never a write', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) =>
      new Response('{}', { status: (init.headers as Record<string, string>).Authorization ? 401 : 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    expect((await githubFetch('/repos/o/r', 'old')).status).toBe(200);
    expect(fetchMock.mock.calls.map(auth)).toEqual(['Bearer old', undefined]);
    fetchMock.mockClear();
    expect((await githubFetch('/x', 'old', { method: 'POST', body: {} })).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('getRepo returns a private repository only if the token can see it', async () => {
    const repo = { id: 1, full_name: 'o/r', name: 'r', private: true, default_branch: 'main', updated_at: 'x' };
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) =>
      (init.headers as Record<string, string>).Authorization === 'Bearer good'
        ? new Response(JSON.stringify(repo))
        : new Response('{}', { status: 404 })
    ));
    await expect(getRepo('good', 'o/r')).resolves.toEqual({ repositoryId: 1, fullName: 'o/r', name: 'r', defaultBranch: 'main', isPrivate: true, updatedAt: 'x' });
    for (const token of ['other', undefined]) {
      await expect(getRepo(token, 'o/r')).rejects.toMatchObject({ code: 'GITHUB_REPO_NOT_FOUND', statusCode: 404 });
    }
  });
});
