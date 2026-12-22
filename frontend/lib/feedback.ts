/** Unset means the Feedback item is hidden (no fake form). */
export const FEEDBACK_EMAIL = process.env.NEXT_PUBLIC_FEEDBACK_EMAIL || null;

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || null;
const SUBJECT = "Dreamer feedback";

/** mailto with the user's message first and context below (05-screen-specs "Feedback"). */
export function buildFeedbackMailto(context?: { url: string; userAgent: string }): string | null {
  if (!FEEDBACK_EMAIL) return null;
  const params = [`subject=${encodeURIComponent(SUBJECT)}`];
  if (context) {
    const lines = ["", "", "", "---", `Page: ${context.url}`];
    if (APP_VERSION) lines.push(`Version: ${APP_VERSION}`);
    lines.push(`Browser: ${context.userAgent}`);
    params.push(`body=${encodeURIComponent(lines.join("\n"))}`);
  }
  return `mailto:${FEEDBACK_EMAIL}?${params.join("&")}`;
}
