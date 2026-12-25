import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net, { type LookupFunction } from 'node:net';
import { env } from '../lib/env';

/**
 * The only way a notification reaches a URL a user typed. This server can see
 * things the internet can't (the database, Redis, the cloud metadata service),
 * so a user-supplied URL must never be able to point it at them:
 *
 *   - https only, no credentials in the URL
 *   - every address the name resolves to must be public
 *     (NOTIFICATIONS_ALLOW_PRIVATE_TARGETS lifts these two for your own network,
 *     but never for link-local addresses, where cloud metadata services live)
 *   - the check runs inside the connection's own DNS lookup, so the address
 *     that was checked is the address that is dialled (a name that answers
 *     differently the second time, DNS rebinding, gains nothing)
 *   - redirects are never followed
 *   - one deadline for the whole exchange, and only the start of the response is read
 */

export const REQUEST_TIMEOUT_MS = 10_000;
/** Bytes read from a response before hanging up. */
const MAX_RESPONSE_BYTES = 4_096;
const MAX_STORED_CHARS = 1_000;

export class OutboundError extends Error {
  constructor(
    message: string,
    /** false when trying again can't help (the address is not allowed). */
    public readonly retryable: boolean
  ) {
    super(message);
    this.name = 'OutboundError';
  }
}

const PRIVATE_ADDRESS_MESSAGE =
  'The address is private or reserved. Use a public URL, or set NOTIFICATIONS_ALLOW_PRIVATE_TARGETS=true on the API server to allow your own network.';
const METADATA_ADDRESS_MESSAGE = 'Link-local and cloud metadata addresses are never allowed.';

const blockedV4 = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT, also used inside clouds
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, including 169.254.169.254 (metadata)
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16],
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
] as const) {
  blockedV4.addSubnet(address, prefix, 'ipv4');
}

/** IPv6 is an allowlist: only global unicast is public. These are the parts of it that aren't. */
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new net.BlockList();
for (const [address, prefix] of [
  ['2001::', 23], // IETF special use, including Teredo (carries an IPv4 address)
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4 (carries an IPv4 address)
  ['3fff::', 20], // documentation
] as const) {
  blockedV6.addSubnet(address, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const ip = address.split('%')[0]!; // drop an IPv6 zone
  const family = net.isIP(ip);
  if (family === 4) return !blockedV4.check(ip, 'ipv4');
  // IPv4-mapped (::ffff:127.0.0.1) and NAT64 fall outside 2000::/3, so they are refused too.
  if (family === 6) return globalV6.check(ip, 'ipv6') && !blockedV6.check(ip, 'ipv6');
  return false;
}

/** Refused whatever the settings say. A mapped address (::ffff:169.254.169.254) matches the IPv4 rule. */
const alwaysBlocked = new net.BlockList();
alwaysBlocked.addSubnet('169.254.0.0', 16, 'ipv4');
alwaysBlocked.addSubnet('fe80::', 10, 'ipv6');
alwaysBlocked.addAddress('fd00:ec2::254', 'ipv6'); // EC2 metadata over IPv6
alwaysBlocked.addSubnet('64:ff9b::a9fe:0', 112, 'ipv6'); // 169.254.0.0/16 through NAT64
alwaysBlocked.addSubnet('2002:a9fe::', 32, 'ipv6'); // and through 6to4

/** Why this server won't connect to the address, or null if it may. */
export function refusalFor(address: string): string | null {
  const ip = address.split('%')[0]!;
  const family = net.isIP(ip);
  if (family !== 0 && alwaysBlocked.check(ip, family === 4 ? 'ipv4' : 'ipv6')) return METADATA_ADDRESS_MESSAGE;
  if (env.NOTIFICATIONS_ALLOW_PRIVATE_TARGETS || isPublicAddress(ip)) return null;
  return PRIVATE_ADDRESS_MESSAGE;
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, '');
}

/** Everything that can be decided from the URL alone. Throws OutboundError with a message fit for the user. */
export function parseTarget(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new OutboundError('Enter a full URL, for example https://example.com/hooks/dreamer.', false);
  }
  if (url.protocol !== 'https:' && !(env.NOTIFICATIONS_ALLOW_PRIVATE_TARGETS && url.protocol === 'http:')) {
    throw new OutboundError('The URL must start with https://.', false);
  }
  if (url.username || url.password) {
    throw new OutboundError("The URL can't contain a user name or password. Check the signature instead.", false);
  }
  // new URL() already turned 2130706433, 0x7f.1 and friends into 127.0.0.1.
  const host = hostOf(url);
  const refusal = net.isIP(host) ? refusalFor(host) : null;
  if (refusal) throw new OutboundError(refusal, false);
  url.hash = '';
  return url;
}

/** dns.lookup that fails when ANY answer isn't allowed. Exported for tests. */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const refusal = addresses.length === 0 ? PRIVATE_ADDRESS_MESSAGE : addresses.map((a) => refusalFor(a.address)).find(Boolean);
    if (refusal) return callback(new OutboundError(refusal, false) as NodeJS.ErrnoException, '', 0);
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

/** Early feedback when a URL is saved. The check that counts is guardedLookup, at connect time. */
export async function assertResolvesToAllowed(url: URL): Promise<void> {
  if (net.isIP(hostOf(url))) return; // parseTarget decided
  await new Promise<void>((resolve, reject) => {
    guardedLookup(hostOf(url), { all: true }, (err) => {
      if (err instanceof OutboundError) reject(err);
      else resolve(); // a name that doesn't resolve yet may do so later
    });
  });
}

export interface OutboundResponse {
  status: number;
  /** Start of the body, control characters removed. */
  body: string;
  retryAfterMs: number | null;
}

/** Postgres refuses NUL, and nobody wants terminal escapes in a log view. */
function cleanBody(chunks: Buffer[]): string {
  return (
    Buffer.concat(chunks)
      .toString('utf8')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
      .trim()
      .slice(0, MAX_STORED_CHARS)
  );
}

function parseRetryAfter(header: string | undefined): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

function describe(err: NodeJS.ErrnoException): OutboundError {
  if (err instanceof OutboundError) return err;
  switch (err.code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return new OutboundError("The host name couldn't be resolved.", true);
    case 'ECONNREFUSED':
      return new OutboundError('The server refused the connection.', true);
    case 'ECONNRESET':
    case 'EPIPE':
      return new OutboundError('The server closed the connection before answering.', true);
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
    case 'ETIMEDOUT':
      return new OutboundError("The server couldn't be reached.", true);
  }
  if (err.code?.startsWith('ERR_TLS') || /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_/.test(err.code ?? '')) {
    return new OutboundError(`The TLS certificate wasn't accepted (${err.code}).`, true);
  }
  return new OutboundError(`The request failed${err.code ? ` (${err.code})` : ''}.`, true);
}

/** POSTs a body. Resolves for any HTTP answer; rejects with OutboundError when there was none. */
export function post(
  target: string,
  body: string,
  headers: Record<string, string>,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<OutboundResponse> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = parseTarget(target);
    } catch (err) {
      return reject(err);
    }

    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST',
      headers: { 'User-Agent': 'Dreamer-Notifications/1.0', ...headers, 'Content-Length': String(Buffer.byteLength(body)) },
      agent: false, // a fresh, checked connection every time
      lookup: guardedLookup,
    });

    // Set once a status is in. From then on the answer is known: a body that
    // stalls or breaks off doesn't change it, and must not cause a second send.
    let answered: (() => void) | null = null;
    const timer = setTimeout(() => {
      if (answered) answered();
      else request.destroy(new OutboundError(`No answer within ${Math.round(timeoutMs / 1000)} seconds.`, true));
    }, timeoutMs);

    request.on('error', (err) => {
      if (answered) return answered();
      clearTimeout(timer);
      reject(describe(err));
    });
    request.on('response', (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const finish = () => {
        clearTimeout(timer);
        resolve({
          status: response.statusCode ?? 0,
          body: cleanBody(chunks),
          retryAfterMs: parseRetryAfter(response.headers['retry-after']),
        });
        request.destroy();
      };
      answered = finish;
      response.on('data', (chunk: Buffer) => {
        chunks.push(chunk.subarray(0, MAX_RESPONSE_BYTES - size));
        size += chunk.length;
        if (size >= MAX_RESPONSE_BYTES) finish();
      });
      response.on('end', finish);
      response.on('error', finish);
      response.on('close', finish);
    });
    request.end(body);
  });
}
