import '../../setup/test-env';
import { describe, it, expect } from 'vitest';
import { branchNameSchema, isValidBranchName } from '@api/lib/git-refs';

describe('isValidBranchName (API boundary — mirrors build-engine/git-refs.js)', () => {
  it.each(['main', 'develop', 'feature/new-thing', 'release-1.2', 'user/fix_bug', 'v2.0.x'])('accepts %s', (name) => {
    expect(isValidBranchName(name)).toBe(true);
  });

  it.each([
    '-b',
    '--upload-pack=touch /tmp/pwned',
    '@',
    'a..b',
    'a b',
    'a~1',
    'a^',
    'a:b',
    'a?',
    'a*',
    'a[b',
    'a\\b',
    'a@{1}',
    '/main',
    'main/',
    'a//b',
    'main.',
    '.hidden',
    'a/.b',
    'x.lock',
    'a\nb',
    'a'.repeat(256),
  ])('rejects %j', (name) => {
    expect(isValidBranchName(name)).toBe(false);
  });
});

describe('branchNameSchema', () => {
  it('trims, then validates', () => {
    expect(branchNameSchema.parse('  main ')).toBe('main');
    expect(branchNameSchema.safeParse('--force').success).toBe(false);
    expect(branchNameSchema.safeParse('').success).toBe(false);
  });
});
