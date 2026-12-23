/**
 * Where a deployment's build output lives in MinIO. Pure functions, no I/O.
 * Mirrored from apps/api-server (there the column is `s3Prefix`; here it is
 * `outputPrefix`) and from build-engine's output-layout.js.
 *
 * Layout in the outputs bucket:
 *
 *   __outputs/{projectSlug}/{deploymentId}/...   one immutable folder per deployment (current)
 *   __outputs/{projectSlug}/...                  legacy shared folder, overwritten by every
 *                                                deploy before per-deployment outputs existed
 *
 * local-engine/reverse-proxy must serve `${BASE_PATH}/${outputPrefix minus "__outputs/"}`
 * (see docs/playbook/proxy-spec-p2.md), so a legacy row (`__outputs/{slug}/`)
 * and a new row resolve the same way.
 */

export const OUTPUTS_ROOT = '__outputs/';

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The project's root folder. Also the whole legacy output of a pre-P2 deployment. */
export function legacyOutputPrefix(projectSlug: string): string {
  return `${OUTPUTS_ROOT}${projectSlug}/`;
}

/** The immutable folder one deployment's static output is uploaded to. */
export function deploymentOutputPrefix(projectSlug: string, deploymentId: string): string {
  return `${OUTPUTS_ROOT}${projectSlug}/${deploymentId}/`;
}

/** True for the shared pre-P2 prefix (`__outputs/{slug}/`), which other rows may still serve from. */
export function isLegacyOutputPrefix(s3Prefix: string | null | undefined, projectSlug: string): boolean {
  return !s3Prefix || s3Prefix === legacyOutputPrefix(projectSlug);
}

/**
 * For deleting a legacy output without touching per-deployment folders that
 * live inside the same `__outputs/{slug}/` root: a key belongs to a
 * per-deployment folder when its first segment under the root is a UUID.
 * (A static site that ships a top-level folder named like a UUID would be
 * misread as a deployment folder and survive the legacy delete — harmless.)
 */
export function isPerDeploymentKey(key: string, projectSlug: string): boolean {
  const root = legacyOutputPrefix(projectSlug);
  if (!key.startsWith(root)) return false;
  const firstSegment = key.slice(root.length).split('/')[0] ?? '';
  return key.slice(root.length).includes('/') && UUID_SEGMENT.test(firstSegment);
}
