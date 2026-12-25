import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { discordMessage, slackMessage } from '@api/notifications/messages';
import type { NotificationPayload } from '@api/notifications/notification.types';
import { generateSigningSecret, signBody } from '@api/notifications/signature';

const payload = (over: Partial<NonNullable<NotificationPayload['deployment']>> = {}): NotificationPayload => ({
  id: 'e1',
  event: over.failure === null ? 'deployment.succeeded' : 'deployment.failed',
  createdAt: '2026-12-25T00:00:00.000Z',
  project: { id: 'p1', name: 'Shop', slug: 'shop', url: 'https://d.example/project/p1' },
  deployment: {
    id: 'd1',
    slug: 'amber-fox',
    environment: 'production',
    triggeredBy: 'webhook',
    branch: 'main',
    commit: { hash: 'a1b2c3d4e5', message: '<!channel> @everyone *hi* [x](https://evil.example)', author: 'Ada' },
    url: null,
    logsUrl: 'https://d.example/project/p1/deployments/d1',
    buildDurationMs: 65_000,
    failure: { code: 'BUILD_FAILED', step: 'build', summary: 'The build command failed.' },
    ...over,
  },
});

describe('messages', () => {
  it('Slack: escapes commit text, links to the logs', () => {
    const text = JSON.stringify(slackMessage(payload()));
    expect(text).toContain('&lt;!channel&gt;');
    expect(text).not.toContain('<!channel>');
    expect(text).toContain('View logs');
    expect(text).toContain('built in 1m 05s');
  });

  it('Discord: pings nobody and a commit message cannot add a link', () => {
    const message = discordMessage(payload()) as { allowed_mentions: unknown; embeds: { description: string }[] };
    expect(message.allowed_mentions).toEqual({ parse: [] });
    expect(message.embeds[0]!.description).not.toContain('[x](');
    expect(message.embeds[0]!.description).toContain('[View logs](https://d.example/project/p1/deployments/d1)');
  });

  it('a success offers the site and the deployment', () => {
    const text = JSON.stringify(slackMessage(payload({ failure: null, url: 'https://shop.example' })));
    expect(text).toContain('Shop is live');
    expect(text).toContain('Open site');
  });
});

describe('signature', () => {
  it('is HMAC-SHA256 over "{t}.{body}" with the whole secret as the key', () => {
    const secret = generateSigningSecret();
    const expected = crypto.createHmac('sha256', secret).update('1700000000.{"a":1}').digest('hex');
    expect(signBody(secret, '{"a":1}', 1_700_000_000)).toBe(`t=1700000000,v1=${expected}`);
    expect(generateSigningSecret()).not.toBe(secret);
  });
});
