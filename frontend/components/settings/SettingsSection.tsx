import { useEffect, useId, useRef, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

/**
 * One settings group: title and description on the left, fields on the
 * right (stacked on small screens), divided from its neighbours by a
 * hairline instead of a card. With `onSubmit` the fields become a form and
 * `footer` (the Save button) submits it.
 */
export function SettingsSection({
  id,
  title,
  description,
  children,
  footer,
  onSubmit,
  className,
}: {
  /** Link target: /settings#id. */
  id?: string;
  title: string;
  description: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  className?: string;
}) {
  const headingId = useId();
  const anchor = useRef<HTMLElement>(null);

  // The page renders after the project loads, too late for the browser's own hash scroll.
  useEffect(() => {
    if (id && window.location.hash === `#${id}`) anchor.current?.scrollIntoView({ block: "start" });
  }, [id]);

  const body = (
    <>
      {children}
      {footer && <div className="flex flex-wrap items-center justify-end gap-2">{footer}</div>}
    </>
  );

  return (
    <section
      id={id}
      ref={anchor}
      aria-labelledby={headingId}
      className={cn("grid scroll-mt-12 gap-4 border-t border-border py-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-8", className)}
    >
      <div className="flex flex-col gap-1">
        <h3 id={headingId} className="text-title-sm text-text">
          {title}
        </h3>
        <div className="max-w-sm text-body text-text-muted">{description}</div>
      </div>
      {onSubmit ? (
        <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-4">
          {body}
        </form>
      ) : (
        <div className="flex min-w-0 flex-col gap-4">{body}</div>
      )}
    </section>
  );
}

/** Discard and Save for a section form. Save stays disabled, with the reason, until something changes. */
export function SectionSaveBar({
  dirty,
  saving,
  onDiscard,
  label = "Save",
}: {
  dirty: boolean;
  saving: boolean;
  onDiscard: () => void;
  label?: string;
}) {
  return (
    <>
      {dirty && (
        <Button variant="ghost" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
      )}
      <Button type="submit" loading={saving} disabled={!dirty} disabledReason={dirty ? undefined : "No changes to save"}>
        {label}
      </Button>
    </>
  );
}
