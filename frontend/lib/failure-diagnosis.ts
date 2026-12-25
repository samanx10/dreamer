import type { LogLine } from "./dashboard-types";

export interface FailureInput {
  errorCode: string | null;
  errorStep: string | null;
  errorMessage: string | null;
}

export interface FailureDiagnosis {
  /** What went wrong, in one plain sentence. */
  title: string;
  /** What to change. */
  fix: string;
  /** The log line that led here. */
  evidence?: string;
  /** Project page where the fix is made. */
  action?: { label: string; section: "env" | "settings#build" | "settings#git" };
}

const ENV = { label: "Open environment variables", section: "env" } as const;
const SETTINGS = { label: "Open build settings", section: "settings#build" } as const;
const GIT = { label: "Open Git settings", section: "settings#git" } as const;

interface Rule {
  pattern: RegExp;
  diagnose: (match: RegExpMatchArray) => Omit<FailureDiagnosis, "evidence">;
}

/** Most specific first: the first rule that matches any line wins. */
const RULES: Rule[] = [
  {
    pattern: /expected output directory "([^"]+)" was not found/,
    diagnose: ([, dir]) => ({
      title: `The build finished, but it didn't create a "${dir}" folder.`,
      fix: "Set Output directory to the folder your build writes. Common ones: dist (Vite), build (Create React App), out (Next.js static export).",
      action: SETTINGS,
    }),
  },
  {
    pattern: /Root directory "([^"]*)" (?:does not exist|is not a directory)|Invalid root directory "([^"]*)"/,
    diagnose: ([, missing, invalid]) => ({
      title: `The root directory "${missing ?? invalid}" isn't in this branch.`,
      fix: "Set Root directory to the folder that holds your package.json, or clear it to use the repository root.",
      action: SETTINGS,
    }),
  },
  {
    pattern: /Remote branch (\S+) not found/,
    diagnose: ([, branch]) => ({
      title: `The branch "${branch}" doesn't exist in the repository.`,
      fix: "Push the branch, or pick another production branch in Settings.",
      action: GIT,
    }),
  },
  {
    pattern: /Missing script: "?([\w:.-]+)"?/i,
    diagnose: ([, script]) => ({
      title: `package.json has no "${script}" script.`,
      fix: `Add a "${script}" script, or change the build command to one that exists.`,
      action: SETTINGS,
    }),
  },
  {
    pattern: /ENOENT.*package\.json|Could not read package\.json/i,
    diagnose: () => ({
      title: "There is no package.json where the build ran.",
      fix: "If your app lives in a subfolder, set Root directory to that folder.",
      action: SETTINGS,
    }),
  },
  {
    pattern: /package\.json and (?:package-lock|npm-shrinkwrap)\.json.* in sync|ERR_PNPM_OUTDATED_LOCKFILE|lockfile needs to be updated|can only install with an existing package-lock\.json/i,
    diagnose: () => ({
      title: "The lockfile is missing or doesn't match package.json.",
      fix: "Run your package manager's install locally, commit the updated lockfile and deploy again.",
    }),
  },
  {
    // npm and yarn name the version they want on these lines.
    pattern: /npm (?:ERR!|error) notsup Required:.*"node":\s*"([^"]+)"|The engine "node" is incompatible.*Expected version "([^"]+)"/,
    diagnose: ([, npm, yarn]) => nodeVersion(npm ?? yarn),
  },
  {
    // npm only warns about engines unless engine-strict is on, so the warning alone isn't the cause.
    pattern: /npm (?:ERR!|error) code EBADENGINE|The engine "node" is incompatible|ERR_PNPM_UNSUPPORTED_ENGINE|(?:requires|required).{0,40}Node(?:\.js)? (?:version )?[v^~>=\d]|Node\.js version .{0,20} is required/i,
    diagnose: () => nodeVersion(undefined),
  },
  {
    pattern: /\bERESOLVE\b/,
    diagnose: () => ({
      title: "Two packages need versions of a dependency that conflict.",
      fix: "Align the versions named in the log, or add --legacy-peer-deps to the install command.",
      action: SETTINGS,
    }),
  },
  {
    pattern: /(?:missing|required|invalid|undefined).{0,30}(?:env\b|environment variables?)(?:.{0,20}?\b([A-Z][A-Z0-9_]{2,})\b)?/i,
    diagnose: ([, name]) => missingEnv(name),
  },
  {
    pattern: /\b([A-Z][A-Z0-9]*_[A-Z0-9_]+)\b (?:is not defined|is not set|is required|is missing|must be set|environment variable)/,
    diagnose: ([, name]) => missingEnv(name),
  },
  {
    pattern: /heap out of memory|exited with code 137/i,
    diagnose: () => ({
      title: "The build ran out of memory.",
      fix: "Turn off production source maps, or split large bundles, then deploy again.",
    }),
  },
  {
    pattern: /Treating warnings as errors because process\.env\.CI = true/,
    diagnose: () => ({
      title: "Lint warnings stopped the build.",
      fix: "Fix the warnings listed in the log, or put CI=false before the build command.",
      action: SETTINGS,
    }),
  },
  {
    pattern: /(?:Cannot find module|Can't resolve|Could not resolve|Failed to resolve import) ['"]([^'"]+)['"]/,
    diagnose: ([, name]) =>
      /^[./@~]\/|^\.\.?\//.test(name)
        ? {
            title: `The build can't find the file "${name}".`,
            fix: "Check that it is committed and that upper and lower case match exactly. Builds run on Linux, where Button.tsx and button.tsx are different files.",
          }
        : {
            title: `The package "${packageName(name)}" isn't installed.`,
            fix: "Add it to dependencies in package.json, commit the lockfile and deploy again.",
          },
  },
  {
    pattern: /error TS\d+:|^\s*Type error:/m,
    diagnose: () => ({
      title: "TypeScript found an error.",
      fix: "Run the build locally, fix the type error shown below and push again.",
    }),
  },
  {
    pattern: /sh: (?:(?:line )?\d+: )?([\w.@/-]+): (?:command )?not found/,
    diagnose: ([, command]) => ({
      title: `The command "${command}" isn't available in the build.`,
      fix: `Add the package that provides "${command}" to package.json, or fix the build command.`,
      action: SETTINGS,
    }),
  },
];

function nodeVersion(wanted: string | undefined): Omit<FailureDiagnosis, "evidence"> {
  return {
    title: wanted ? `The project or one of its packages needs Node.js ${wanted}.` : "A package needs a different Node.js version.",
    fix: "Builds run on Node.js 22. Use a version of the package that supports it, or change engines.node in package.json to allow 22.",
  };
}

/** "lodash/debounce" -> "lodash", "@scope/ui/button" -> "@scope/ui": what goes in package.json. */
function packageName(specifier: string): string {
  return specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
}

function missingEnv(name: string | undefined): Omit<FailureDiagnosis, "evidence"> {
  return {
    title: name ? `The environment variable ${name.toUpperCase()} is missing or invalid.` : "An environment variable is missing or invalid.",
    fix: "Add it to this project for the Production environment, then redeploy.",
    action: ENV,
  };
}

/** Not the user's code: what to look at on the server. */
function serverSide(check: string): string {
  return `This is a problem on this server, not in your code. ${check} Then redeploy.`;
}

const BY_CODE: Record<string, Omit<FailureDiagnosis, "evidence">> = {
  CLONE_FAILED: {
    title: "Dreamer couldn't clone the repository.",
    fix: "Check that the repository and branch still exist. A private repository also needs a saved GitHub token that can read it (Account, Git).",
    action: GIT,
  },
  S3_UPLOAD_FAILED: {
    title: "The build worked, but its files couldn't be uploaded to MinIO.",
    fix: serverSide("Check that the minio container is running and that the disk isn't full."),
  },
  CONTAINER_DEPLOY_FAILED: {
    title: "The image was built, but the app's container didn't start.",
    fix: "Check that the app listens on the port in the PORT variable and doesn't exit on start. If its code is fine, the api-server container's log says what Docker answered.",
    action: ENV,
  },
  ENGINE_LAUNCH_FAILED: {
    title: "The build container couldn't start.",
    fix: serverSide("Check that Docker is running and that the build-engine image exists; the build-worker container's log has the details."),
  },
  QUEUE_ENQUEUE_FAILED: {
    title: "The build couldn't be queued.",
    fix: serverSide("Check that the redis container is running."),
  },
  IMAGE_BUILD_FAILED: {
    title: "The Docker image couldn't be built.",
    fix: "Your install and build commands run while the image is built. The last lines of the Build step show which one stopped it.",
    action: SETTINGS,
  },
  INSTALL_FAILED: {
    title: "Installing dependencies failed.",
    fix: "Run the install command locally from a clean checkout. The last lines of the Install step show what stopped it.",
    action: SETTINGS,
  },
};

const LAST_LINES = 400;

/** Maps a failed deployment to a cause and a fix, or null when nothing specific is known. */
export function diagnoseFailure(failure: FailureInput, logs: LogLine[]): FailureDiagnosis | null {
  // The engine's own message is the most precise source; then the log, where the cause is near the end.
  const texts = [failure.errorMessage ?? "", ...logs.slice(-LAST_LINES).map((l) => l.message)];
  for (const rule of RULES) {
    for (const text of texts) {
      // A chunk can hold several lines: match and quote one at a time.
      for (const line of text.split("\n")) {
        const match = line.match(rule.pattern);
        if (match) return { ...rule.diagnose(match), evidence: line.trim().slice(0, 300) };
      }
    }
  }
  if (failure.errorCode && BY_CODE[failure.errorCode]) return BY_CODE[failure.errorCode];
  if (failure.errorStep === "install") return BY_CODE.INSTALL_FAILED;
  if (failure.errorStep === "build") {
    return {
      title: "The build command failed.",
      fix: "Run it locally from a clean checkout. The last lines of the Build step show what stopped it.",
      action: SETTINGS,
    };
  }
  return null;
}
