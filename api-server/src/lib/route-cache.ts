import { redis } from './redis';
import { logger } from './logger';
import { prisma } from './prisma';
import { env } from './env';

// Must match reverse-proxy/deployment-lookup.js's full-hostname route-cache keys.
const ROUTE_CACHE_KEY_PREFIX = 'route:';

/**
 * The key the reverse-proxy caches a project's subdomain route under. It keys
 * by the request hostname as-is (Express `req.hostname`, port stripped).
 * Browsers always send a lowercase Host and slugs are lowercase, so the
 * lowercase form here is the one real traffic produces.
 */
export function subdomainRouteCacheKey(slug: string, baseDomain: string = env.BASE_DOMAIN): string {
  return `${ROUTE_CACHE_KEY_PREFIX}${slug}.${baseDomain}`.toLowerCase();
}

/**
 * Pub/Sub channel the reverse-proxy subscribes to (route-invalidation.js) so
 * it can drop its in-process L1 route cache for the listed hostnames right
 * away, instead of serving the old route for up to L1_TTL_MS after a pointer
 * switch. Payload: `{"hosts":["myapp.yourdomain.com","polyglot.com"]}`
 * (lowercase, no port). Fire-and-forget: a proxy that misses a message is
 * only stale until its own L1 TTL.
 */
export const ROUTE_INVALIDATE_CHANNEL = 'route-invalidate';

/**
 * Call the moment a project's activeDeploymentId changes (set OR cleared) —
 * otherwise the change is invisible to the reverse-proxy for up to
 * CACHE_TTL_SECONDS, including a cached "no deployment" 404 persisting long
 * after a deploy actually succeeds. Deletes the {slug}.BASE_DOMAIN entry AND
 * every VERIFIED custom domain pointed at the project (each is cached under
 * its own hostname key), then publishes the hosts on ROUTE_INVALIDATE_CHANNEL.
 *
 * Deliberately swallows its own errors (logged, never thrown): both callers
 * invoke this AFTER committing the real state change (activeDeploymentId /
 * deployment status) to Postgres. A redis failure here is a stale cache
 * that self-heals within CACHE_TTL_SECONDS; letting it throw would abort
 * status transitions mid-flight — much worse than staleness.
 */
export async function invalidateRouteCache(slug: string, projectId?: string): Promise<void> {
  const hosts = [`${slug}.${env.BASE_DOMAIN}`.toLowerCase()];
  try {
    // The bare `route:{slug}` key is what this used to (wrongly) delete; the
    // proxy never writes it, but deleting it too is free and clears any
    // leftover.
    const keys = [subdomainRouteCacheKey(slug), `${ROUTE_CACHE_KEY_PREFIX}${slug}`];

    // Optional only defensively — every current caller passes it.
    if (projectId) {
      const customDomains = await prisma.customDomain.findMany({
        where: { projectId, verified: true },
        select: { domain: true },
      });
      keys.push(...customDomains.map((d) => `${ROUTE_CACHE_KEY_PREFIX}${d.domain}`));
      hosts.push(...customDomains.map((d) => d.domain.toLowerCase()));
    }

    if (keys.length > 0) await redis.del(...keys);
  } catch (err) {
    logger.error('Failed to invalidate route cache', { slug, projectId, err });
  }

  // After the L2 delete, so a proxy that drops L1 and re-reads can't pick
  // the old route back up from Redis.
  try {
    await redis.publish(ROUTE_INVALIDATE_CHANNEL, JSON.stringify({ hosts }));
  } catch (err) {
    logger.error('Failed to publish route invalidation', { slug, projectId, err });
  }
}
