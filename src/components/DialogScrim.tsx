import { useImperativeHandle, useRef, type ComponentProps } from "react";

import { cn } from "@/lib/cn";
import { useExitMotion, useSheetDrag } from "./dialog-motion";

/**
 * The dim behind every dialog, with the motion in and out. Its child wears `ui-modal`. On a phone that child is a sheet
 * from the bottom, unless `question`: a yes-or-no or a short notice stays a centred card.
 */
export function DialogScrim({ question = false, className, ref, ...props }: ComponentProps<"div"> & { question?: boolean }) {
  const own = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => own.current!, []);
  useExitMotion(own);
  useSheetDrag(own, !question);
  return (
    <div
      {...props}
      ref={own}
      data-dialog={question ? "question" : "sheet"}
      className={cn("ui-scrim fixed inset-0 z-50 flex items-center justify-center p-6 max-md:p-4", className)}
    />
  );
}
