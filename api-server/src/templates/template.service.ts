import { audit, type AuditMeta } from '../lib/audit';
import { env } from '../lib/env';
import { BadRequestError, ConflictError, NotFoundError, TooManyRequestsError } from '../lib/errors';
import { getGitAccessToken } from '../lib/git-credentials';
import { logger } from '../lib/logger';
import { githubFetch } from '../integrations/github-repo.service';
import { TEMPLATES, templateRepoName, type Template } from './template-catalog';
import type { CreateFromTemplateInput, CreatedRepository, PublicTemplate } from './template.types';

interface GithubRepo {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  updated_at: string;
  is_template?: boolean;
}

const FOUND_TTL_MS = 10 * 60 * 1000;
const MISSING_TTL_MS = 60 * 1000;
/** GitHub copies a template's files after it has answered; small templates take a second or two. */
const READY_TIMEOUT_MS = 15_000;
const READY_POLL_MS = 750;

const availability = new Map<string, { template: PublicTemplate | null; checkedAt: number }>();

export function resetTemplateCache() {
  availability.clear();
}

/** The template's repository, or null while it isn't published as a public template repository. */
async function findPublished(template: Template, userToken: string | undefined): Promise<PublicTemplate | null> {
  if (!env.TEMPLATE_REPO_OWNER) return null;
  const fullName = `${env.TEMPLATE_REPO_OWNER}/${templateRepoName(template.id)}`;
  const cached = availability.get(fullName);
  if (cached && Date.now() - cached.checkedAt < (cached.template ? FOUND_TTL_MS : MISSING_TTL_MS)) return cached.template;

  try {
    const res = await githubFetch(`/repos/${fullName}`, userToken);
    if (!res.ok && res.status !== 404) throw new Error(`GitHub answered ${res.status}`);
    const repo = res.ok ? ((await res.json()) as GithubRepo) : null;
    const published: PublicTemplate | null =
      repo && repo.is_template && !repo.private
        ? {
            id: template.id,
            name: template.name,
            description: template.description,
            repoFullName: repo.full_name,
            defaultBranch: repo.default_branch,
          }
        : null;
    availability.set(fullName, { template: published, checkedAt: Date.now() });
    return published;
  } catch (err) {
    // Rate limited or unreachable: the last answer is better than hiding every template.
    logger.warn('Could not check a template repository', { fullName, err });
    return cached?.template ?? null;
  }
}

/** Templates that are configured and really published. Empty when TEMPLATE_REPO_OWNER isn't set. */
export async function listTemplates(userId: string): Promise<PublicTemplate[]> {
  if (!env.TEMPLATE_REPO_OWNER) return [];
  const token = await getGitAccessToken(userId);
  const found = await Promise.all(TEMPLATES.map((template) => findPublished(template, token)));
  return found.filter((template) => template !== null);
}

/** Turns GitHub's refusal into something the user can act on. */
async function generateError(res: Response, target?: { owner: string; name: string }): Promise<Error> {
  const body = (await res.json().catch(() => null)) as { message?: string; errors?: unknown[] } | null;
  const detail = `${body?.message ?? ''} ${JSON.stringify(body?.errors ?? '')}`;

  if (res.status === 401) {
    return new BadRequestError('GitHub rejected the saved token. Save a new one on the account page and try again.', 'GIT_TOKEN_INVALID');
  }
  if (res.status === 429 || (res.status === 403 && /rate limit/i.test(detail))) {
    return new TooManyRequestsError('GitHub is limiting requests right now. Try again in a few minutes.', 'GITHUB_RATE_LIMITED');
  }
  if (target && res.status === 422 && /already exists/i.test(detail)) {
    return new ConflictError(`${target.owner} already has a repository named ${target.name}. Pick another name.`, 'GITHUB_REPO_NAME_TAKEN');
  }
  if (target && (res.status === 403 || res.status === 404)) {
    // GitHub answers 404 instead of 403 when it won't confirm that something exists.
    return new BadRequestError(
      `The saved token isn't allowed to create repositories for ${target.owner}. A classic token needs the repo scope; a fine-grained one needs access to all repositories, with write access to Administration and Contents.`,
      'GITHUB_PERMISSION_REQUIRED'
    );
  }
  logger.warn('GitHub refused to create a repository from a template', { status: res.status, message: body?.message });
  return new BadRequestError('GitHub could not create the repository. Try another name, or try again later.', 'GITHUB_REPO_CREATE_FAILED');
}

/** Best effort: the client sees a repository without files as "no framework found" and offers to try again. */
async function waitForFiles(fullName: string, token: string): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const res = await githubFetch(`/repos/${fullName}/contents/package.json`, token);
      if (res.ok) return;
    } catch {
      // Keep waiting; the repository exists either way.
    }
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS));
  }
}

/** The account a token belongs to. The new repository is created there. */
async function getTokenOwner(token: string): Promise<string> {
  const res = await githubFetch('/user', token);
  if (!res.ok) throw await generateError(res);
  return ((await res.json()) as { login: string }).login;
}

/**
 * Creates a repository in the GitHub account the saved token belongs to, from
 * one of our template repositories.
 *
 * GitHub enforces what the token may do. Once GitHub has said "created" this
 * never throws: the caller must learn the repository's name even if a later
 * step fails, or a retry would run into "name taken".
 */
export async function createFromTemplate(
  userId: string,
  templateId: string,
  input: CreateFromTemplateInput,
  meta: AuditMeta
): Promise<CreatedRepository> {
  const token = await getGitAccessToken(userId);
  if (!token) {
    throw new BadRequestError('Save a GitHub token on the account page first.', 'GIT_TOKEN_REQUIRED');
  }

  const template = TEMPLATES.find((candidate) => candidate.id === templateId);
  const published = template ? await findPublished(template, token) : null;
  if (!published) throw new NotFoundError('This template is not available', 'TEMPLATE_NOT_FOUND');

  const owner = await getTokenOwner(token);
  const res = await githubFetch(`/repos/${published.repoFullName}/generate`, token, {
    method: 'POST',
    body: { owner, name: input.name, private: input.isPrivate, include_all_branches: false },
  });
  if (!res.ok) throw await generateError(res, { owner, name: input.name });
  const repo = (await res.json()) as GithubRepo;

  await audit(userId, 'github.repo_create', meta, {
    resourceType: 'github_repository',
    resourceId: String(repo.id),
    metadata: { fullName: repo.full_name, template: templateId },
  }).catch((err: unknown) => logger.error('Failed to audit a created repository', { fullName: repo.full_name, err }));

  await waitForFiles(repo.full_name, token);

  return {
    repositoryId: repo.id,
    fullName: repo.full_name,
    name: repo.name,
    defaultBranch: repo.default_branch,
    isPrivate: repo.private,
    updatedAt: repo.updated_at,
  };
}
