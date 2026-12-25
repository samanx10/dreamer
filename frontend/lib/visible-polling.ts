/**
 * Runs `load` now and then every `intervalMs`, but only while the tab is
 * visible. A tab that comes back after missing a turn loads right away.
 * The next turn is counted from the end of the last one, so slow answers
 * never pile up. Returns a function that stops it.
 */
export function startVisiblePolling(load: () => Promise<unknown>, intervalMs: number): () => void {
  let timer: number | undefined;
  let stopped = false;
  let running = false;
  let due = false;

  async function turn() {
    if (stopped || running) return;
    if (document.visibilityState !== "visible") {
      due = true;
      return;
    }
    due = false;
    running = true;
    await load().catch(() => undefined);
    running = false;
    if (!stopped) timer = window.setTimeout(turn, intervalMs);
  }

  function onVisibility() {
    if (due) void turn();
  }

  document.addEventListener("visibilitychange", onVisibility);
  void turn();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
