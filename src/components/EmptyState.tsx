import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/** Nothing here yet: a quiet picture, what this place is, and what fills it. */
export function EmptyState({ art, title, hint, className }: { art?: ReactNode; title?: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn("mx-auto flex max-w-[360px] flex-col items-center px-4 py-10 text-center", className)}>
      {art}
      {title && <div className={cn("text-[14px] font-medium leading-5 text-ink", art && "mt-3")}>{title}</div>}
      {hint && <div className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{hint}</div>}
    </div>
  );
}
