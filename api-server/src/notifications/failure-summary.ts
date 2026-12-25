/**
 * One plain sentence for why a deployment failed, for messages that leave the
 * dashboard.
 *
 * MIRRORS the titles in frontend/lib/failure-diagnosis.ts (there is no
 * shared package), same rules in the same order, so Slack and the deployment
 * page say the same thing. tests/unit/notifications/failure-summary.test.ts
 * runs both on the same inputs: change one, change the other.
 *
 * Only these sentences are ever sent. The log line that matched, and the
 * engine's raw error, can hold secrets and stay in the dashboard. A sentence
 * may quote a name from the log (a folder, a package), so quoted values are
 * bounded and known env values are blanked.
 */

export interface FailureInput {
  errorCode: string | null;
  errorStep: string | null;
  errorMessage: string | null;
}

interface Rule {
  pattern: RegExp;
  title: (match: RegExpMatchArray) => string;
}

function missingEnv(name: string | undefined): string {
  return name ? `The environment variable ${name.toUpperCase()} is missing or invalid.` : 'An environment variable is missing or invalid.';
}

/** Most specific first: the first rule that matches any line wins. */
const RULES: Rule[] = [
  { pattern: /expected output directory "([^"]+)" was not found/, title: ([, dir]) => `The build finished, but it didn't create a "${dir}" folder.` },
  {
    pattern: /Root directory "([^"]*)" (?:does not exist|is not a directory)|Invalid root directory "([^"]*)"/,
    title: ([, missing, invalid]) => `The root directory "${missing ?? invalid}" isn't in this branch.`,
  },
  { pattern: /Remote branch (\S+) not found/, title: ([, branch]) => `The branch "${branch}" doesn't exist in the repository.` },
  { pattern: /Missing script: "?([\w:.-]+)"?/i, title: ([, script]) => `package.json has no "${script}" script.` },
  { pattern: /ENOENT.*package\.json|Could not read package\.json/i, title: () => 'There is no package.json where the build ran.' },
  {
    pattern: /package\.json and (?:package-lock|npm-shrinkwrap)\.json.* in sync|ERR_PNPM_OUTDATED_LOCKFILE|lockfile needs to be updated|can only install with an existing package-lock\.json/i,
    title: () => "The lockfile is missing or doesn't match package.json.",
  },
  {
    pattern: /npm (?:ERR!|error) code EBADENGINE|The engine "node" is incompatible|ERR_PNPM_UNSUPPORTED_ENGINE|(?:requires|required).{0,40}Node(?:\.js)? (?:version )?[v^~>=\d]|Node\.js version .{0,20} is required/i,
    title: () => 'A package needs a different Node.js version.',
  },
  { pattern: /\bERESOLVE\b/, title: () => 'Two packages need versions of a dependency that conflict.' },
  {
    pattern: /(?:missing|required|invalid|undefined).{0,30}(?:env\b|environment variables?)(?:.{0,20}?\b([A-Z][A-Z0-9_]{2,})\b)?/i,
    title: ([, name]) => missingEnv(name),
  },
  {
    pattern: /\b([A-Z][A-Z0-9]*_[A-Z0-9_]+)\b (?:is not defined|is not set|is required|is missing|must be set|environment variable)/,
    title: ([, name]) => missingEnv(name),
  },
  { pattern: /heap out of memory|exited with code 137/i, title: () => 'The build ran out of memory.' },
  { pattern: /Treating warnings as errors because process\.env\.CI = true/, title: () => 'Lint warnings stopped the build.' },
  {
    pattern: /(?:Cannot find module|Can't resolve|Could not resolve|Failed to resolve import) ['"]([^'"]+)['"]/,
    title: ([, name]) =>
      /^[./@~]\/|^\.\.?\//.test(name ?? '') ? `The build can't find the file "${name}".` : `The package "${name}" isn't installed.`,
  },
  { pattern: /error TS\d+:|^\s*Type error:/m, title: () => 'TypeScript found an error.' },
  {
    pattern: /sh: (?:(?:line )?\d+: )?([\w.@/-]+): (?:command )?not found/,
    title: ([, command]) => `The command "${command}" isn't available in the build.`,
  },
];

const BY_CODE: Record<string, string> = {
  CLONE_FAILED: "Dreamer couldn't clone the repository.",
  S3_UPLOAD_FAILED: "The build worked, but its files couldn't be uploaded to MinIO.",
  CONTAINER_DEPLOY_FAILED: "The image was built, but the app's container didn't start.",
  ENGINE_LAUNCH_FAILED: "The build container couldn't start.",
  QUEUE_ENQUEUE_FAILED: "The build couldn't be queued.",
  IMAGE_BUILD_FAILED: "The Docker image couldn't be built.",
  INSTALL_FAILED: 'Installing dependencies failed.',
};

/** What the deployment page shows when nothing more specific is known. */
export const GENERIC_FAILURE = 'The deployment failed.';

/** How many of the last log lines are searched. Same number as the frontend. */
export const SUMMARY_LOG_LINES = 400;
const MAX_SUMMARY = 200;
/** Shorter env values ("true", "3000") appear everywhere and aren't secrets worth blanking. */
const MIN_REDACTED_LENGTH = 6;

function findTitle(failure: FailureInput, logMessages: string[]): string {
  const texts = [failure.errorMessage ?? '', ...logMessages.slice(-SUMMARY_LOG_LINES)];
  for (const rule of RULES) {
    for (const text of texts) {
      for (const line of text.split('\n')) {
        const match = line.match(rule.pattern);
        if (match) return rule.title(match);
      }
    }
  }
  if (failure.errorCode && BY_CODE[failure.errorCode]) return BY_CODE[failure.errorCode]!;
  if (failure.errorStep === 'install') return BY_CODE.INSTALL_FAILED!;
  if (failure.errorStep === 'build') return 'The build command failed.';
  return GENERIC_FAILURE;
}

/** Blanks known secret values and URL credentials. Longest first, so one value inside another can't leave a tail. */
export function redact(text: string, secrets: string[]): string {
  let out = text.replace(/:\/\/[^\s/@]+@/g, '://[hidden]@');
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    if (secret.length >= MIN_REDACTED_LENGTH) out = out.split(secret).join('[hidden]');
  }
  return out;
}

export function summarizeFailure(failure: FailureInput, logMessages: string[], secrets: string[] = []): string {
  // Redact before cutting: a secret cut in half would no longer match.
  const title = redact(findTitle(failure, logMessages), secrets);
  return title.length > MAX_SUMMARY ? `${title.slice(0, MAX_SUMMARY - 1)}…` : title;
}
