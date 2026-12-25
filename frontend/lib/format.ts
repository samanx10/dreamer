/** Compact age of a span: "16m", "3h", "5d", "2 mo", "1 yr". Under a minute reads "<1m". */
export function formatElapsed(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months} mo`;
  return `${Math.floor(days / 365.25)} yr`;
}

/** "3h ago", "just now", "2 mo ago", etc. */
export function formatRelativeTime(date: string | Date): string {
  const then = new Date(date).getTime();
  const diffSeconds = Math.round((Date.now() - then) / 1000);

  if (diffSeconds < 5) return "just now";
  if (diffSeconds < 60) return `${diffSeconds}s ago`;

  const diffMinutes = Math.round(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;

  // "2 mo ago", "1 yr ago": no locale-ambiguous numeric dates (RelativeTime's tooltip has the exact time).
  return `${formatElapsed(Date.now() - then)} ago`;
}

/** "2m 34s", "45s", "1h 02m" — for buildDurationMs and the state timeline. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

/** "owner/repo" -> "repo" — used to auto-suggest a project name from a pasted GitHub URL. */
export function repoNameFromUrl(repoUrl: string): string {
  const match = repoUrl.match(/\/([^/]+?)(\.git)?\/?$/);
  return match?.[1] ?? "";
}

/**
 * Mirrors `slugifyProjectName` in the API's src/projects/project.service.ts
 * — same lowercase / collapse-non-alphanumeric / trim-hyphens rules — purely
 * so the new-project form can preview what the real slug will look like
 * before submitting. This is a PREVIEW ONLY: it can't know about collisions
 * (no DB access from the browser), so if the exact slug is already taken,
 * the actual created project gets `{preview}-{randomSuffix}` instead — the
 * form's helper text next to this says as much, deliberately, rather than
 * implying the preview is guaranteed.
 */
export function slugPreview(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "project";
}
/** "1.2 KB", "3.4 MB", "512 B" — for metrics bandwidth totals. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

/** "1.2K", "3.4M" — for compact metric totals (request/visitor counts). */
export function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** "1 deployment", "3 deployments". Thousands separators included. */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : plural}`;
}

/** Local absolute time for tooltips, e.g. "21 Dec 2026, 14:03:12". */
export function formatAbsoluteTime(date: string | Date): string {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(date));
}
