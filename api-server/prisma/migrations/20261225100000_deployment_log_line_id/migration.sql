-- One stored copy per build log line.
--
-- Every API process receives every line over Redis Pub/Sub and inserts it.
-- build-engine now gives each line an id, and this index lets the second
-- insert be skipped. Existing rows keep a NULL lineId; NULLs never conflict in
-- a unique index, so rows that are already duplicated are left as they are.
--
-- Deploy order: this migration first, then the API, then the build-engine image.
--
-- LARGE TABLES: CREATE INDEX blocks inserts into "DeploymentLog" while it
-- runs. Prisma runs this file in one transaction, where CONCURRENTLY is not
-- allowed, so on a big production table run these by hand first, one at a
-- time, outside a transaction (psql, direct connection, not the pooler):
--
--   SET lock_timeout = '5s';
--   ALTER TABLE "DeploymentLog" ADD COLUMN IF NOT EXISTS "lineId" VARCHAR(64);
--   CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "DeploymentLog_deploymentId_lineId_key"
--     ON "DeploymentLog"("deploymentId", "lineId");
--   SELECT indisvalid FROM pg_index
--     WHERE indexrelid = '"DeploymentLog_deploymentId_lineId_key"'::regclass;  -- must be t
--
-- If indisvalid is f: DROP INDEX CONCURRENTLY the index and create it again.
-- Applying this file afterwards changes nothing and only records it.

-- AlterTable
ALTER TABLE "DeploymentLog" ADD COLUMN IF NOT EXISTS "lineId" VARCHAR(64);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "DeploymentLog_deploymentId_lineId_key" ON "DeploymentLog"("deploymentId", "lineId");
