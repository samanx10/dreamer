import { ButtonLink } from "@/components/ui/Button";
import { Mascot } from "@/components/mascot/Mascot";
import { Badge } from "@/components/ui/Badge";
import { Callout } from "@/components/ui/Callout";
import type { Deployment, LogLine } from "@/lib/dashboard-types";
import { diagnoseFailure } from "@/lib/failure-diagnosis";

/** Why a deployment failed and what to change, above the raw error it was read from. */
export function FailureCallout({ deployment, logs }: { deployment: Deployment; logs: LogLine[] }) {
  const diagnosis = diagnoseFailure(deployment, logs);
  const raw = diagnosis?.evidence ?? deployment.errorMessage;

  return (
    <Callout
      tone="danger"
      art={<Mascot frozen expression="triste" size={48} paper="transparent" className="-my-1" />}
      title={diagnosis?.title ?? "The deployment failed."}
      action={
        diagnosis?.action && (
          <ButtonLink href={`/project/${deployment.projectId}/${diagnosis.action.section}`} variant="secondary" size="sm">
            {diagnosis.action.label}
          </ButtonLink>
        )
      }
    >
      <div className="flex flex-col gap-2">
        <p className="text-text">
          {diagnosis?.fix ??
            (logs.length > 0
              ? "Dreamer doesn't recognize this error. The last lines of the build logs are the best lead."
              : "No error was recorded. Redeploy; if it fails again, the build-worker container's log is the next place to look.")}
        </p>
        {raw && <p className="font-mono text-caption break-words whitespace-pre-wrap">{raw}</p>}
        {(deployment.errorCode || deployment.errorStep) && (
          <p className="flex flex-wrap items-center gap-2">
            {deployment.errorCode && (
              <Badge tone="danger" mono>
                {deployment.errorCode}
              </Badge>
            )}
            {deployment.errorStep && (
              <Badge mono outline>
                step: {deployment.errorStep}
              </Badge>
            )}
          </p>
        )}
      </div>
    </Callout>
  );
}
