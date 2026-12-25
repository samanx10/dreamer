import { z } from 'zod';
import { repoNameSchema } from '../lib/github-repo-name';

export const createFromTemplateSchema = z.object({
  params: z.object({ templateId: z.string().regex(/^[a-z\d-]{1,40}$/) }),
  body: z.object({
    name: repoNameSchema,
    isPrivate: z.boolean().default(true),
  }),
});

export type CreateFromTemplateInput = z.infer<typeof createFromTemplateSchema>['body'];

export interface PublicTemplate {
  id: string;
  name: string;
  description: string;
  repoFullName: string;
  defaultBranch: string;
}

export interface CreatedRepository {
  repositoryId: number;
  fullName: string;
  name: string;
  defaultBranch: string;
  isPrivate: boolean;
  updatedAt: string;
}
