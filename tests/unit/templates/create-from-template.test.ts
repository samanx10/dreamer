import '../../setup/test-env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaMock } from '../../mocks/prisma.mock';

process.env.TEMPLATE_REPO_OWNER = 'dreamer-templates';

const prismaMock = createPrismaMock();
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));

const { encryptForStorage } = await import('@api/lib/crypto');
const { createFromTemplate, listTemplates, resetTemplateCache } = await import('@api/templates/template.service');

const TEMPLATE_REPO = { id: 1, name: 'dreamer-starter-vue', full_name: 'dreamer-templates/dreamer-starter-vue', private: false, default_branch: 'main', updated_at: 'x', is_template: true };
const NEW_REPO = { id: 77, name: 'my-site', full_name: 'octo/my-site', private: true, default_branch: 'main', updated_at: '2026-12-25T00:00:00Z' };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** What GitHub answers to POST .../generate and GET /user in each test. */
let generate: () => Response;
let me: () => Response;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url.endsWith('/generate')) return generate();
  if (url.endsWith('/user')) return me();
  if (url.includes('/contents/')) return json(200, {});
  return url.endsWith('dreamer-starter-vue') ? json(200, TEMPLATE_REPO) : json(404, { message: 'Not Found', init: init?.method });
});

beforeEach(() => {
  vi.clearAllMocks();
  resetTemplateCache();
  vi.stubGlobal('fetch', fetchMock);
  generate = () => json(201, NEW_REPO);
  me = () => json(200, { login: 'octo' });
  prismaMock.user.findUnique.mockResolvedValue({ personalAccessToken: encryptForStorage('ghp_user') });
  prismaMock.auditLog.create.mockResolvedValue({});
});
afterEach(() => vi.unstubAllGlobals());

const create = () => createFromTemplate('user-1', 'vue', { name: 'my-site', isPrivate: true }, {});

describe('listTemplates', () => {
  it('lists only templates that are really published as template repositories', async () => {
    expect((await listTemplates('user-1')).map((t) => t.id)).toEqual(['vue']);
  });
});

describe('createFromTemplate', () => {
  it("creates the repository with the saved token, in the account it belongs to", async () => {
    await expect(create()).resolves.toEqual({
      repositoryId: 77,
      fullName: 'octo/my-site',
      name: 'my-site',
      defaultBranch: 'main',
      isPrivate: true,
      updatedAt: '2026-12-25T00:00:00Z',
    });
    const [url, init] = fetchMock.mock.calls.find(([u]) => u.endsWith('/generate'))!;
    expect(url).toBe('https://api.github.com/repos/dreamer-templates/dreamer-starter-vue/generate');
    expect(JSON.parse(String(init!.body))).toEqual({ owner: 'octo', name: 'my-site', private: true, include_all_branches: false });
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer ghp_user');
  });

  it('asks for a token before touching GitHub', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ personalAccessToken: null });
    await expect(create()).rejects.toMatchObject({ code: 'GIT_TOKEN_REQUIRED' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, { message: 'Bad credentials' }, 'GIT_TOKEN_INVALID'],
    [403, { message: 'API rate limit exceeded' }, 'GITHUB_RATE_LIMITED'],
    [500, {}, 'GITHUB_REPO_CREATE_FAILED'],
  ])('creates nothing when GitHub answers %i to who the token is', async (status, body, code) => {
    me = () => json(status, body);
    await expect(create()).rejects.toMatchObject({ code });
    expect(fetchMock.mock.calls.some(([u]) => u.endsWith('/generate'))).toBe(false);
  });

  it('a template that is not published is not found', async () => {
    await expect(createFromTemplate('user-1', 'svelte', { name: 'my-site', isPrivate: true }, {})).rejects.toMatchObject({ code: 'TEMPLATE_NOT_FOUND' });
  });

  it.each([
    [401, { message: 'Bad credentials' }, 'GIT_TOKEN_INVALID'],
    [403, { message: 'Resource not accessible by personal access token' }, 'GITHUB_PERMISSION_REQUIRED'],
    [404, { message: 'Not Found' }, 'GITHUB_PERMISSION_REQUIRED'],
    [403, { message: 'You have exceeded a secondary rate limit' }, 'GITHUB_RATE_LIMITED'],
    [422, { message: 'Validation Failed', errors: ['Could not clone: Name already exists on this account'] }, 'GITHUB_REPO_NAME_TAKEN'],
    [422, { message: 'Validation Failed' }, 'GITHUB_REPO_CREATE_FAILED'],
  ])('maps GitHub %i %o to %s, without a blind retry', async (status, body, code) => {
    generate = () => json(status, body);
    await expect(create()).rejects.toMatchObject({ code });
    expect(fetchMock.mock.calls.filter(([u]) => u.endsWith('/generate'))).toHaveLength(1);
  });

  it('still reports the repository when a later step fails', async () => {
    prismaMock.auditLog.create.mockRejectedValue(new Error('db down'));
    await expect(create()).resolves.toMatchObject({ fullName: 'octo/my-site' });
  });
});
