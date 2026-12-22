/**
 * cmdk filter that scores only an item's keywords (label, slug), never its
 * internal value. Typing the first letters of a project name ranks it first,
 * which keeps the two-keystroke rule (05-screen-specs "Command palette").
 */
export function paletteFilter(_value: string, search: string, keywords?: string[]): number {
  const query = search.trim().toLowerCase();
  if (!query) return 1;
  let best = 0;
  for (const raw of keywords ?? []) {
    const text = raw.toLowerCase();
    if (text.startsWith(query)) best = Math.max(best, 1);
    else if (text.split(/[\s/_.-]+/).some((word) => word.startsWith(query))) best = Math.max(best, 0.8);
    else if (text.includes(query)) best = Math.max(best, 0.6);
    else if (isSubsequence(query, text)) best = Math.max(best, 0.3);
  }
  return best;
}

function isSubsequence(query: string, text: string): boolean {
  let i = 0;
  for (const char of text) {
    if (char === query[i]) i++;
    if (i === query.length) return true;
  }
  return false;
}
