-- READY: built successfully, output still exists, not the current deployment.
-- Mirrored from apps/api-server. Its own migration because Postgres won't use
-- a new enum value in the transaction that added it, and the next migration
-- backfills rows to READY.

-- AlterEnum
ALTER TYPE "DeploymentStatus" ADD VALUE 'READY';
