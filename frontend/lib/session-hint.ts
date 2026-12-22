/**
 * A non-secret "this browser had a session" flag in localStorage.
 *
 * The refresh cookie is httpOnly and scoped to the API's host, so the
 * frontend can't see whether someone is signed in until the boot refresh
 * call returns. This flag lets guest-only pages (sign in, setup)
 * hold back their content for that one request instead of flashing a
 * sign-in form at someone who is already signed in.
 *
 * It grants nothing: the API still decides. Set on every successful sign-in
 * or refresh, cleared on sign-out or when the API rejects the session.
 */
const KEY = "dreamer-session";
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function hasSessionHint(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setSessionHint(): void {
  try {
    if (window.localStorage.getItem(KEY) === "1") return;
    // No same-tab notify: whoever set it already holds the session. Other
    // tabs still hear about it through the storage event.
    window.localStorage.setItem(KEY, "1");
  } catch {
    // Storage disabled (private mode, policy): pages just won't hold back.
  }
}

export function clearSessionHint(): void {
  try {
    if (window.localStorage.getItem(KEY) === null) return;
    window.localStorage.removeItem(KEY);
    notify();
  } catch {
    // See setSessionHint.
  }
}

/** For useSyncExternalStore: same-tab changes plus other tabs via the storage event. */
export function subscribeSessionHint(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Inline, before first paint (app/layout.tsx): on a guest-only page in a
 * browser that had a session, mark <html> so CSS hides the page until
 * <GuestOnly> decides. Keeps signed-in users from seeing a sign-in
 * form flash. globals.css reveals it anyway after 4s in case scripts never
 * run.
 */
export const SESSION_HINT_SCRIPT = `(function(){try{var p=location.pathname;if((p==="/login"||p==="/setup")&&localStorage.getItem(${JSON.stringify(KEY)})==="1")document.documentElement.setAttribute("data-auth-pending","")}catch(e){}})();`;
