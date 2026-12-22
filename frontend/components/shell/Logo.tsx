import Image from "next/image";
import { cn } from "@/lib/utils";

/** Theme-switched mark: the light-ink file in light theme, the white one in dark. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex size-6 shrink-0", className)}>
      <Image src="/logo-dark.svg" alt="" width={24} height={24} className="size-6 light:hidden" priority />
      <Image src="/logo-light.svg" alt="" width={24} height={24} className="hidden size-6 light:block" />
    </span>
  );
}
