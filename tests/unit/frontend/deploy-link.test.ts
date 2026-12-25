import { describe, expect, it } from 'vitest';
import { clonePath, deployButtonMarkdown, parseGithubRepo } from '../../../frontend/lib/deploy-link';
import { loginUrlFor, safeRedirect } from '../../../frontend/lib/safe-redirect';
import { isRepoFullName } from '@api/lib/github-repo-name';

describe('parseGithubRepo', () => {
  it.each([
    ['octo/site', 'octo/site'],
    ['https://github.com/octo/site', 'octo/site'],
    ['https://GitHub.com/octo/site/', 'octo/site'],
    ['https://github.com/octo/site.git', 'octo/site'],
  ])('%s -> %s', (raw, expected) => {
    expect(parseGithubRepo(raw)).toBe(expected);
    expect(isRepoFullName(expected)).toBe(true); // the API accepts what this lets through
  });

  it.each([
    null, '', 'octo', 'http://github.com/octo/site', 'https://github.com.evil.example/octo/site', 'https://github.com@evil.example/o/r',
    'https://user:pw@github.com/octo/site', 'https://github.com:444/octo/site', 'https://evil.example/octo/site', '//github.com/octo/site',
    'https://github.com/octo/site/tree/main', 'https://github.com/octo/site?x=1', 'https://github.com/octo/site#x', 'octo/..', 'octo/%2e%2e',
    'octo/a b', 'octo/a\nb', 'javascript:alert(1)', '<script>/x', 'octo/site//', `octo/${'a'.repeat(101)}`, 'https://github.com/https://github.com/o/r',
  ])('refuses %j', (raw) => expect(parseGithubRepo(raw)).toBeNull());
});

describe('deploy button', () => {
  it('links to a page that parses back to the same repository, through sign-in too', () => {
    const path = clonePath('octo/site');
    const repoOf = (p: string) => parseGithubRepo(new URL(p, 'https://x.test').searchParams.get('repo'));
    expect(repoOf(path)).toBe('octo/site');
    const login = loginUrlFor(path);
    const back = safeRedirect(new URL(login, 'https://x.test').searchParams.get('redirect'));
    expect(back).toBe(path);
    expect(safeRedirect('https://evil.example')).toBe('/dashboard');
    expect(deployButtonMarkdown('octo/site')).toMatch(/^\[!\[Deploy with Dreamer\]\(https?:\/\/\S+\/deploy-button\.svg\)\]\(https?:\/\/\S+\/new\/clone\?repo=\S+\)$/);
  });
});
