import { z } from 'zod';

/** GitHub's own rules: a login is 1-39 letters, digits or single hyphens; a repository name is 1-100 of [A-Za-z0-9._-]. */
const OWNER = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const REPO = /^[\w.-]{1,100}$/;

export function isRepoOwner(value: string): boolean {
  return OWNER.test(value);
}

export function isRepoName(value: string): boolean {
  return REPO.test(value) && value !== '.' && value !== '..' && !/\.git$/i.test(value);
}

/** Exactly "owner/repo". The value ends up in api.github.com paths, so nothing else may pass. */
export function isRepoFullName(value: string): boolean {
  const parts = value.split('/');
  return parts.length === 2 && isRepoOwner(parts[0]) && isRepoName(parts[1]);
}

export const repoFullNameSchema = z.string().max(140).refine(isRepoFullName, 'Must be a GitHub repository as owner/repo');
export const repoNameSchema = z
  .string()
  .trim()
  .max(100)
  .refine(isRepoName, 'Use letters, numbers, hyphens, underscores and dots');
