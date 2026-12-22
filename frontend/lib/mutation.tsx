import { toast } from "sonner";
import { describeApiError, getErrorRequestId } from "./api-error";

/**
 * One place that reports every mutation (design/05-screen-specs.md "Toast
 * policy"): a success toast with an optional action, or an error toast with
 * the API message and requestId. Pages never render an inline banner for the
 * same failure; they only reset their own pending state.
 *
 * The error is re-thrown (callers still need to stop a flow), but it is
 * marked as reported so nothing upstream reports it twice.
 */

export interface MutationToastAction {
  label: string;
  /** In-app path, opened with the router registered by the app shell. */
  href?: string;
  onClick?: () => void;
}

type MessageOf<T> = string | ((result: T) => string);

export interface MutationOptions {
  /** Suppress toasts (batch flows report one summary toast themselves). */
  silent?: boolean;
}

export interface RunMutationOptions<T> extends MutationOptions {
  action: () => Promise<T>;
  /** Past-tense success message. Pass null for flows that navigate away instead. */
  success: MessageOf<T> | null;
  successDescription?: MessageOf<T>;
  successAction?: (result: T) => MutationToastAction | undefined;
  /** Title of the error toast, e.g. "Couldn't start deployment". */
  error: string;
  onSuccess?: (result: T) => void;
}

type Navigate = (href: string) => void;

const defaultNavigate: Navigate = (href) => window.location.assign(href);
let navigate: Navigate = defaultNavigate;

/** The app shell registers router.push so toast actions are soft navigations. */
export function setMutationNavigator(next: Navigate): () => void {
  navigate = next;
  return () => {
    if (navigate === next) navigate = defaultNavigate;
  };
}

const reported = new WeakSet<object>();

/** True when runMutation already showed a toast for this error. */
export function isReportedError(err: unknown): boolean {
  return typeof err === "object" && err !== null && reported.has(err);
}

function resolve<T>(message: MessageOf<T>, result: T): string {
  return typeof message === "function" ? message(result) : message;
}

function ErrorDescription({ message, requestId }: { message: string; requestId?: string }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span>{message}</span>
      {requestId && <span className="font-mono text-micro text-text-subtle">Request ID {requestId}</span>}
    </span>
  );
}

export function reportError(title: string, err: unknown, fallback = "The request failed. Try again.") {
  if (isReportedError(err)) return;
  toast.error(title, {
    description: <ErrorDescription message={describeApiError(err, fallback)} requestId={getErrorRequestId(err)} />,
  });
  if (typeof err === "object" && err !== null) reported.add(err);
}

export async function runMutation<T>({
  action,
  success,
  successDescription,
  successAction,
  error,
  onSuccess,
  silent = false,
}: RunMutationOptions<T>): Promise<T> {
  let result: T;
  try {
    result = await action();
  } catch (err) {
    if (!silent) reportError(error, err);
    throw err;
  }

  onSuccess?.(result);

  if (!silent && success !== null) {
    const toastAction = successAction?.(result);
    toast.success(resolve(success, result), {
      description: successDescription ? resolve(successDescription, result) : undefined,
      action: toastAction
        ? {
            label: toastAction.label,
            onClick: () => {
              if (toastAction.onClick) toastAction.onClick();
              else if (toastAction.href) navigate(toastAction.href);
            },
          }
        : undefined,
    });
  }

  return result;
}
