import { prisma } from '../lib/prisma';

export interface OnboardingStatus {
  /** A GitHub token is saved. Without one only public repositories can be deployed. */
  gitTokenSet: boolean;
  /** Newest project that isn't deleted. */
  project: { id: string; name: string } | null;
  /** That project's newest deployment. */
  deployment: { id: string; status: string } | null;
  /** Something of theirs has been live at least once, deleted projects included. */
  hasBeenLive: boolean;
}

/** Everything the first-run checklist shows, read from what the user has actually done. Nothing is stored for it. */
export async function getOnboardingStatus(userId: string): Promise<OnboardingStatus> {
  const [user, project, live] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { personalAccessToken: true } }),
    prisma.project.findFirst({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        deployments: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true } },
      },
    }),
    prisma.deployment.findFirst({ where: { project: { userId }, deployedAt: { not: null } }, select: { id: true } }),
  ]);

  return {
    gitTokenSet: Boolean(user?.personalAccessToken),
    project: project ? { id: project.id, name: project.name } : null,
    deployment: project?.deployments[0] ?? null,
    hasBeenLive: live !== null,
  };
}
