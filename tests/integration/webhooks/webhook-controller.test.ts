import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { buildFakePushPayload } from '../../fixtures/build-fake-webhook-payloads';

const WEBHOOK_SECRET = 'test-webhook-secret-value';

const findProjectsForPush = vi.fn();
const handlePushEvent = vi.fn();
const enqueueGithubWebhook = vi.fn();

vi.mock('@api/webhooks/github-webhook.service', async () => {
  const actual = await vi.importActual<typeof import('@api/webhooks/github-webhook.service')>(
    '@api/webhooks/github-webhook.service'
  );
  return {
    ...actual,
    findProjectsForPush,
    handlePushEvent,
  };
});
// Push deliveries are only enqueued by the controller now; the processing
// itself is covered by webhook-processor.test.ts.
vi.mock('@api/webhooks/webhook.queue', () => ({ enqueueGithubWebhook }));
vi.mock('@api/lib/prisma', () => ({ prisma: {} }));
vi.mock('@api/deployments/deployment.service', () => ({
  createWebhookDeployment: vi.fn(),
  hasActiveDeployment: vi.fn(),
}));

const { githubWebhookRouter } = await import('@api/webhooks/github-webhook.routes');
const { githubPushPayloadSchema } = await import('@api/webhooks/github-webhook.types');
const { errorHandlerMiddleware } = await import('@api/middleware/error-handler.middleware');
const { requestContextMiddleware } = await import('@api/middleware/request-context.middleware');

function buildTestApp() {
  const app = express();
  app.use(requestContextMiddleware);
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    })
  );
  app.use('/api/webhooks/github', githubWebhookRouter);
  app.use(errorHandlerMiddleware);
  return app;
}

function sign(body: string): string {
  return `sha256=${createHmac('sha256', WEBHOOK_SECRET).update(Buffer.from(body)).digest('hex')}`;
}

function postWebhook(app: express.Express, event: string, payload: unknown, opts: { signed?: boolean } = {}) {
  const body = JSON.stringify(payload);
  const signed = opts.signed ?? true;
  const req = request(app)
    .post('/api/webhooks/github')
    .set('Content-Type', 'application/json')
    .set('X-GitHub-Event', event)
    .set('X-GitHub-Delivery', 'test-delivery-id');
  if (signed) req.set('X-Hub-Signature-256', sign(body));
  return req.send(body);
}

beforeEach(() => {
  vi.clearAllMocks();
  enqueueGithubWebhook.mockResolvedValue(undefined);
});

describe('POST /api/webhooks/github — signature verification', () => {
  it('returns 401 for a delivery with an invalid signature', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/webhooks/github')
      .set('Content-Type', 'application/json')
      .set('X-GitHub-Event', 'ping')
      .set('X-Hub-Signature-256', 'sha256=' + '0'.repeat(64))
      .send(JSON.stringify({ zen: 'Anything not obviously wrong is right.' }));

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('WEBHOOK_UNAUTHORIZED');
  });

  it('returns 401 for a delivery with no signature header at all', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/webhooks/github')
      .set('Content-Type', 'application/json')
      .set('X-GitHub-Event', 'ping')
      .send(JSON.stringify({}));

    expect(res.status).toBe(401);
  });

  it('accepts a correctly-signed delivery', async () => {
    const app = buildTestApp();
    const res = await postWebhook(app, 'ping', { zen: 'Design for failure.' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ pong: true });
  });
});

describe('POST /api/webhooks/github — event routing', () => {
  it('ping: responds 200 { pong: true } without touching the service layer', async () => {
    const app = buildTestApp();
    const res = await postWebhook(app, 'ping', { zen: 'Non-blocking is better than blocking.' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ pong: true });
    expect(handlePushEvent).not.toHaveBeenCalled();
  });

  it('push: valid payload is enqueued with the delivery id and answered 202, with no DB work in the request', async () => {
    const app = buildTestApp();
    const payload = buildFakePushPayload();
    const res = await postWebhook(app, 'push', payload);

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ received: true, queued: true });
    expect(enqueueGithubWebhook).toHaveBeenCalledTimes(1);
    expect(enqueueGithubWebhook).toHaveBeenCalledWith({
      deliveryId: 'test-delivery-id',
      event: 'push',
      payload: githubPushPayloadSchema.parse(payload),
      receivedAt: expect.any(String),
    });
    expect(findProjectsForPush).not.toHaveBeenCalled();
    expect(handlePushEvent).not.toHaveBeenCalled();
  });

  it('push: only the parsed essentials are enqueued (unknown payload fields are stripped)', async () => {
    const app = buildTestApp();
    const payload = { ...buildFakePushPayload(), commits: [{ id: 'x', message: 'big' }], compare: 'https://example' };
    await postWebhook(app, 'push', payload);

    const job = enqueueGithubWebhook.mock.calls[0][0];
    expect(job.payload).not.toHaveProperty('commits');
    expect(job.payload).not.toHaveProperty('compare');
  });

  it('push: a queue failure answers 503 so the delivery shows as failed in GitHub (redeliverable)', async () => {
    enqueueGithubWebhook.mockRejectedValue(new Error('Redis down'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = buildTestApp();
    const res = await postWebhook(app, 'push', buildFakePushPayload());

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('WEBHOOK_ENQUEUE_FAILED');
    errorSpy.mockRestore();
  });

  it('push: malformed payload returns 400, never reaches the queue', async () => {
    const app = buildTestApp();
    const res = await postWebhook(app, 'push', { ref: 'refs/heads/main' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('WEBHOOK_BAD_PAYLOAD');
    expect(enqueueGithubWebhook).not.toHaveBeenCalled();
  });

  it('an unrecognized event type is acknowledged 200 (ignored)', async () => {
    const app = buildTestApp();
    const res = await postWebhook(app, 'star', { action: 'created' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({ received: true, ignored: true })
    );
    expect(res.body.reason).toContain('star');
  });
});
