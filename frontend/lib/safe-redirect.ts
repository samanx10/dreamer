/** Where a signed-in user lands when nothing else was asked for. */
export const DEFAULT_SIGNED_IN_PATH = "/dashboard";

/**
 * Never a post-sign-in destination: sign in and setup are guest-only, and
 * "/" only redirects onward.
 */
export const GUEST_ONLY_PATHS = ["/", "/login", "/setup"];

/**
 * Returns `target` only if it is a path on this site, else the dashboard.
 * Blocks open redirects through ?redirect= (https://evil.example,
 * //evil.example, /\evil.example) and loops back into guest-only pages.
 */
export function safeRedirect(target: string | null | undefined): string {
  if (!target || !target.startsWith("/") || target.startsWith("//") || target.startsWith("/\\")) {
    return DEFAULT_SIGNED_IN_PATH;
  }
  try {
    const url = new URL(target, "http://local.invalid");
    if (url.origin !== "http://local.invalid") return DEFAULT_SIGNED_IN_PATH;
    if (GUEST_ONLY_PATHS.includes(url.pathname)) return DEFAULT_SIGNED_IN_PATH;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_SIGNED_IN_PATH;
  }
}

/** /login?redirect=<path> for the page someone was trying to open. */
export function loginUrlFor(path: string): string {
  const target = safeRedirect(path);
  return target === DEFAULT_SIGNED_IN_PATH ? "/login" : `/login?redirect=${encodeURIComponent(target)}`;
}
