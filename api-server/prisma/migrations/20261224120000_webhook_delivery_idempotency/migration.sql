-- Webhook idempotency: one WebhookDelivery row per (X-GitHub-Delivery, project).
--
-- Before this, GitHub redeliveries were recorded again, so existing data may
-- already hold duplicate pairs and the unique index below would fail to build.
-- Keep the earliest row of each pair as-is and clear the delivery id on the
-- later copies (the rows themselves stay, for the audit trail).
UPDATE "WebhookDelivery" AS dup
SET "githubDeliveryId" = NULL
WHERE dup."githubDeliveryId" IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM "WebhookDelivery" AS first
    WHERE first."githubDeliveryId" = dup."githubDeliveryId"
      AND first."projectId" = dup."projectId"
      AND (first."receivedAt", first."id") < (dup."receivedAt", dup."id")
  );

-- CreateIndex
CREATE UNIQUE INDEX "WebhookDelivery_githubDeliveryId_projectId_key" ON "WebhookDelivery"("githubDeliveryId", "projectId");
