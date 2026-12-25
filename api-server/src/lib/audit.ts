import { prisma } from './prisma';
import { getContextApiToken } from './logger';
import type { Prisma } from '../generated/prisma/client';

export interface AuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

interface AuditOptions {
  resourceType?: string;
  resourceId?: string;
  metadata?: Prisma.InputJsonValue;
}

/**
 * Shared AuditLog writer for everything outside auth/ (auth.service.ts keeps
 * its own private copy — same signature, same table).
 */
export async function audit(
  userId: string | null,
  action: string,
  meta: AuditMeta = {},
  options: AuditOptions = {}
): Promise<void> {
  // An action taken with an API token records which token it was.
  const apiTokenId = getContextApiToken();
  const metadata = apiTokenId ? { ...(options.metadata as Prisma.InputJsonObject | undefined), apiTokenId } : options.metadata;

  await prisma.auditLog.create({
    data: {
      userId,
      action,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      resourceType: options.resourceType,
      resourceId: options.resourceId,
      metadata,
    },
  });
}