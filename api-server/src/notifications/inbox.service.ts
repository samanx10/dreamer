import type { Notification, NotificationEvent, Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { publishUserEvent } from '../realtime/user-events';
import type { MarkReadInput, NotificationPayload, PublicNotification } from './notification.types';

export function toPublicNotification(row: Notification & { event: NotificationEvent }): PublicNotification {
  // Written together with the row by dispatch.ts, which never makes one for a test.
  const payload = row.event.payload as unknown as NotificationPayload;
  const deployment = payload.deployment!;
  return {
    id: row.id,
    event: payload.event,
    project: { id: payload.project.id, name: payload.project.name },
    deployment: {
      id: deployment.id,
      slug: deployment.slug,
      branch: deployment.branch,
      commitMessage: deployment.commit?.message ?? null,
    },
    summary: deployment.failure?.summary ?? null,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}

/** A deleted project's entries would only link to a 404. */
function visibleTo(userId: string): Prisma.NotificationWhereInput {
  return { userId, event: { project: { deletedAt: null } } };
}

export async function listNotifications(
  userId: string,
  { cursor, limit }: { cursor?: string; limit: number }
): Promise<{ notifications: PublicNotification[]; nextCursor: string | null; unreadCount: number }> {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: visibleTo(userId),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: { event: true },
    }),
    prisma.notification.count({ where: { ...visibleTo(userId), readAt: null } }),
  ]);
  const page = rows.slice(0, limit);
  return {
    notifications: page.map(toPublicNotification),
    nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
    unreadCount,
  };
}

/** Marks the user's own entries read and tells their other tabs. Ids that aren't theirs simply match nothing. */
export async function markRead(userId: string, input: MarkReadInput): Promise<{ unreadCount: number }> {
  const readAt = new Date();
  const which: Prisma.NotificationWhereInput =
    'ids' in input ? { id: { in: input.ids } } : 'deploymentId' in input ? { event: { deploymentId: input.deploymentId } } : {};
  const { count } = await prisma.notification.updateMany({ where: { userId, readAt: null, ...which }, data: { readAt } });
  if (count > 0) publishUserEvent(userId, 'notification', { kind: 'read', readAt, ...input });
  return { unreadCount: await prisma.notification.count({ where: { ...visibleTo(userId), readAt: null } }) };
}
