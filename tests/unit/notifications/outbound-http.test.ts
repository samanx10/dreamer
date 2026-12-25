import dns from 'node:dns';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '@api/lib/env';
import { guardedLookup, isPublicAddress, OutboundError, parseTarget, post, refusalFor } from '@api/notifications/outbound-http';

const allowPrivate = (value: boolean) => Object.assign(env as { NOTIFICATIONS_ALLOW_PRIVATE_TARGETS: boolean }, { NOTIFICATIONS_ALLOW_PRIVATE_TARGETS: value });

afterEach(() => {
  vi.restoreAllMocks();
  allowPrivate(false);
});

describe('isPublicAddress', () => {
  it.each([
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.0.0.1', '192.168.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '::ffff:7f00:1', '64:ff9b::7f00:1', 'fc00::1', 'fd00:ec2::254', 'fe80::1', 'fe80::1%en0', 'ff02::1',
    '2001:db8::1', '2001::1', '2002:7f00:1::', 'not-an-ip', '',
  ])('%s is not', (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(['1.1.1.1', '8.8.8.8', '172.32.0.1', '100.128.0.1', '169.253.1.1', '2606:4700:4700::1111', '2a00:1450:4001::1'])('%s is', (ip) =>
    expect(isPublicAddress(ip)).toBe(true)
  );
});

describe('parseTarget', () => {
  it.each(['http://example.com', 'ftp://example.com', 'https://a:b@example.com', 'https://2130706433/', 'https://0x7f.1/', 'https://[::1]/', 'nope'])(
    'refuses %s',
    (url) => expect(() => parseTarget(url)).toThrow(OutboundError)
  );

  it('keeps a normal URL and drops its fragment', () => {
    expect(parseTarget('https://example.com/a?b=1#c').href).toBe('https://example.com/a?b=1');
  });
});

describe('guardedLookup', () => {
  const resolveTo = (...addresses: string[]) =>
    vi.spyOn(dns, 'lookup').mockImplementation(((_h: string, _o: unknown, cb: (e: null, a: unknown) => void) =>
      cb(null, addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })))) as never);
  const lookup = (all = true) =>
    new Promise<unknown>((resolve) => guardedLookup('hook.example', { all }, ((err: unknown, value: unknown) => resolve(err ?? value)) as never));

  it('refuses a name when any of its addresses is private', async () => {
    resolveTo('8.8.8.8', '169.254.169.254');
    expect(await lookup()).toBeInstanceOf(OutboundError);
  });

  it('returns public addresses, in both callback shapes', async () => {
    resolveTo('8.8.8.8');
    expect(await lookup()).toEqual([{ address: '8.8.8.8', family: 4 }]);
    expect(await lookup(false)).toBe('8.8.8.8');
  });

  it('is what the request dials through: a name that turned private after saving never gets a connection', async () => {
    resolveTo('127.0.0.1');
    await expect(post('https://rebind.example/', '{}', {})).rejects.toMatchObject({ retryable: false });
  });

  it('refuses a metadata address even when private ones are allowed', async () => {
    allowPrivate(true);
    resolveTo('192.168.1.20');
    expect(await lookup(false)).toBe('192.168.1.20');
    resolveTo('192.168.1.20', '169.254.169.254');
    expect(await lookup()).toBeInstanceOf(OutboundError);
    await expect(post('http://metadata.example/', '{}', {})).rejects.toMatchObject({ retryable: false });
  });
});

describe('NOTIFICATIONS_ALLOW_PRIVATE_TARGETS', () => {
  const PRIVATE = ['http://192.168.1.20:9000/hook', 'https://10.0.0.5/', 'http://127.0.0.1/', 'http://[fd12::1]/'];
  const NEVER = ['169.254.169.254', '169.254.170.2', '::ffff:169.254.169.254', '::ffff:a9fe:a9fe', 'fe80::1', 'fe80::1%eth0', 'fd00:ec2::254', '64:ff9b::a9fe:a9fe', '2002:a9fe:a9fe::1'];

  it('is off by default', () => {
    for (const url of PRIVATE) expect(() => parseTarget(url), url).toThrow(OutboundError);
  });

  it('allows http and the local network when on', () => {
    allowPrivate(true);
    for (const url of PRIVATE) expect(() => parseTarget(url), url).not.toThrow();
  });

  it.each(NEVER)('never allows %s', (ip) => {
    allowPrivate(true);
    expect(refusalFor(ip)).toMatch(/never allowed/);
  });
});

describe('post', () => {
  let server: http.Server;
  let base: string;
  const paths: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      paths.push(req.url!);
      if (req.url === '/silent') return;
      if (req.url === '/stalls') return void res.writeHead(200).write('partial');
      if (req.url === '/redirect') return void res.writeHead(302, { location: '/target' }).end();
      if (req.url === '/big') return void res.write('x'.repeat(1_000_000));
      if (req.url === '/busy') return void res.writeHead(429, { 'retry-after': '7' }).end('a\u0000b\u001b[31m');
      res.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const send = (path: string, timeoutMs = 300) => {
    allowPrivate(true);
    return post(base + path, '{}', {}, timeoutMs);
  };

  it('gives up on a server that never answers', async () => {
    await expect(send('/silent')).rejects.toMatchObject({ retryable: true, message: expect.stringContaining('No answer') });
  });

  it('counts a status whose body stalls as an answer, so nothing is sent twice', async () => {
    expect(await send('/stalls')).toMatchObject({ status: 200, body: 'partial' });
  });

  it("doesn't follow redirects", async () => {
    expect((await send('/redirect')).status).toBe(302);
    expect(paths).not.toContain('/target');
  });

  it('reads only the start of a huge response', async () => {
    expect((await send('/big', 2_000)).body).toHaveLength(1_000);
  });

  it('strips control characters and reads Retry-After', async () => {
    expect(await send('/busy')).toEqual({ status: 429, body: 'ab[31m', retryAfterMs: 7_000 });
  });
});
