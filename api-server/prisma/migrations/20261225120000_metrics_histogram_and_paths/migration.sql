-- Latency histograms and top paths. Additive: older API servers and
-- proxies keep working, and existing rows keep an empty histogram.

-- AlterTable
ALTER TABLE "ProjectMetricInterval" ADD COLUMN     "latencyHistogram" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- CreateTable
CREATE TABLE "ProjectPathMetric" (
    "projectId" UUID NOT NULL,
    "intervalStart" TIMESTAMPTZ NOT NULL,
    "path" VARCHAR(160) NOT NULL,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "status4xx" INTEGER NOT NULL DEFAULT 0,
    "status5xx" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProjectPathMetric_pkey" PRIMARY KEY ("projectId","intervalStart","path")
);

-- CreateIndex
CREATE INDEX "ProjectPathMetric_intervalStart_idx" ON "ProjectPathMetric"("intervalStart");

-- AddForeignKey
ALTER TABLE "ProjectPathMetric" ADD CONSTRAINT "ProjectPathMetric_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
