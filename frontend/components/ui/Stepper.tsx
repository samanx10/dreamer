import { Check } from "lucide-react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";

export interface StepperProps {
  steps: string[];
  /** Zero-based index of the current step. Earlier steps show as complete. */
  current: number;
  /** Accessible name for the list. */
  label?: string;
  className?: string;
}

/** Numbered progress for a multi-step flow. The current step gets aria-current="step". */
export function Stepper({ steps, current, label = "Progress", className }: StepperProps) {
  return (
    <ol aria-label={label} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", className)}>
      {steps.map((step, index) => {
        const state = index < current ? "complete" : index === current ? "current" : "upcoming";
        return (
          <Fragment key={step}>
            <li aria-current={state === "current" ? "step" : undefined} className="flex items-center gap-2 text-body">
              <span
                aria-hidden
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border-2 text-caption tabular-nums transition-colors duration-fast",
                  state === "complete" && "border-primary bg-primary text-on-primary",
                  state === "current" && "border-text text-text",
                  state === "upcoming" && "border-border-input text-text-subtle",
                )}
              >
                {state === "complete" ? <Check width={12} height={12} strokeWidth={2.5} /> : index + 1}
              </span>
              <span className={cn(state === "upcoming" ? "text-text-subtle" : "text-text", state === "current" && "text-body-strong")}>
                {step}
                {state === "complete" && <span className="sr-only"> (done)</span>}
              </span>
            </li>
            {index < steps.length - 1 && <li aria-hidden className="h-0.5 w-6 rounded-full bg-border sm:w-10" />}
          </Fragment>
        );
      })}
    </ol>
  );
}
