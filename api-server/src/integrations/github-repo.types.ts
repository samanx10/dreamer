import { z } from 'zod';
import { repoFullNameSchema } from '../lib/github-repo-name';

// One repository by exact name, for /new/clone?repo= links.
export const getRepoSchema = z.object({ query: z.object({ fullName: repoFullNameSchema }) });
export type GetRepoQuery = z.infer<typeof getRepoSchema>['query'];

export const searchPublicReposSchema = z.object({
  query: z.object({
    query: z.string().min(1).max(200).trim(),
  }),
});

export type SearchPublicReposQuery = z.infer<typeof searchPublicReposSchema>['query'];

export const listRepoDirectorySchema = z.object({
  query: z.object({
    repoFullName: repoFullNameSchema,
    branch: z.string().min(1).max(255).trim(),
    // Defaults to the repo root — matches the wizard's first call, before
    // the user has expanded any folder.
    path: z.string().max(1024).trim().default(''),
  }),
});

export type ListRepoDirectoryQuery = z.infer<typeof listRepoDirectorySchema>['query'];

export const listBranchesSchema = z.object({
  query: z.object({
    repoFullName: repoFullNameSchema,
    // The picker needs to know which branch to flag as "default" in the
    // returned list.
    defaultBranch: z.string().min(1).max(255).trim(),
  }),
});

export type ListBranchesQuery = z.infer<typeof listBranchesSchema>['query'];
