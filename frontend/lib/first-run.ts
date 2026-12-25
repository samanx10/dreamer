import type { OnboardingStatus } from "./dashboard-types";

export type FirstRunStep = "token" | "project" | "live";

/** The step to do next. An imported public repository works without a token, so a project counts for more. */
export function nextFirstRunStep(status: OnboardingStatus): FirstRunStep {
  if (status.project) return "live";
  return status.gitTokenSet ? "project" : "token";
}

/** Only for people who never had anything live, so an existing user never sees it. */
export function showsFirstRun(status: OnboardingStatus): boolean {
  return !status.hasBeenLive;
}
