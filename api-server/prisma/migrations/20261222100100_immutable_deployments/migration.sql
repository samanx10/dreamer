-- Immutable per-deployment STATIC outputs (mirrored from apps/api-server,
-- without the Lambda columns — local DYNAMIC apps are one container per
-- project, replaced in place).

-- AlterTable
ALTER TABLE "Deployment" ADD COLUMN     "isPinned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "outputDeletedAt" TIMESTAMPTZ,
ADD COLUMN     "promotedAt" TIMESTAMPTZ;

-- Before this, every successful deploy stayed RUNNING. Only
-- project.activeDeploymentId is current; the rest become READY with their
-- (overwritten) shared output marked deleted, so rolling back to them
-- rebuilds. local-engine has no status-transition trigger to update.
UPDATE "Deployment" d
SET status = 'READY', "outputDeletedAt" = now()
WHERE d.status = 'RUNNING'
  AND NOT EXISTS (SELECT 1 FROM "Project" p WHERE p."activeDeploymentId" = d.id);
