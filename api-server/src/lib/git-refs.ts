import { z } from 'zod';

/**
 * Branch names reach build-engine's `git clone --branch <name>` (as an argv
 * entry, never a shell string — see local-engine/build-engine/clone-repo.js). A
 * value starting with `-` would still be parsed by git as an OPTION, so
 * every place a user or webhook supplies a branch is checked here first.
 * Mirrors local-engine/build-engine/git-refs.js (kept in sync by hand — plain-Node
 * app, no shared package), which re-checks the same rules as a last line
 * of defence.
 */

// ASCII control chars, space, and the characters git forbids in ref names.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_BRANCH_CHARS_RE = /[\x00-\x20\x7f~^:?*[\\]/;

/** `git check-ref-format --branch` rules, plus a leading `-` ban. */
export function isValidBranchName(name: string): boolean {
  if (name.length === 0 || name.length > 255) return false;
  if (name.startsWith('-') || name === '@') return false;
  if (FORBIDDEN_BRANCH_CHARS_RE.test(name)) return false;
  if (name.includes('..') || name.includes('@{') || name.includes('//')) return false;
  if (name.startsWith('/') || name.endsWith('/') || name.endsWith('.')) return false;
  return name.split('/').every((part) => !part.startsWith('.') && !part.endsWith('.lock'));
}

/** Drop-in for the old `z.string().min(1).max(255).trim()` branch fields. */
export const branchNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine(isValidBranchName, { message: 'Invalid git branch name' });
