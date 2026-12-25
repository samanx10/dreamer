import { SITE_URL } from "./site";

/** GitHub's own rules, same as the API's lib/github-repo-name.ts. */
const OWNER = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const REPO = /^[\w.-]{1,100}$/;

/**
 * Reads the repository out of /new/clone?repo=. The value comes from a link on
 * someone else's page, so only "owner/repo" and "https://github.com/owner/repo"
 * (optionally with .git or a trailing slash) pass. Anything else is null: no
 * other hosts, credentials, ports, queries, encoded characters or extra path.
 */
export function parseGithubRepo(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 200) return null;
  const path = raw.replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, "");
  const parts = path.split("/");
  if (parts.length !== 2) return null;
  const [owner, name] = [parts[0], parts[1].replace(/\.git$/i, "")];
  if (!OWNER.test(owner) || !REPO.test(name) || name === "." || name === "..") return null;
  return `${owner}/${name}`;
}

/** Path of the confirmation page that deploys a repository. */
export function clonePath(repoFullName: string): string {
  return `/new/clone?repo=${encodeURIComponent(`https://github.com/${repoFullName}`)}`;
}

export const DEPLOY_BUTTON_SRC = "/deploy-button.svg";

/** The button for a README. */
export function deployButtonMarkdown(repoFullName: string): string {
  return `[![Deploy with Dreamer](${SITE_URL}${DEPLOY_BUTTON_SRC})](${SITE_URL}${clonePath(repoFullName)})`;
}
