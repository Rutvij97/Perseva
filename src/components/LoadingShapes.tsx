import { cn } from "@/lib/cn";

const BUBBLES = ["w-2/5 self-end", "w-3/5", "w-1/2", "w-1/3 self-end", "w-3/5"];

/** Grey bubbles where the messages will be, while the app connects. */
export function LoadingBubbles() {
  return (
    <div aria-hidden="true" data-loading-bubbles className="flex w-full max-w-[720px] animate-pulse flex-col gap-4 px-5 motion-reduce:animate-none">
      {BUBBLES.map((shape, index) => <div key={index} className={cn("h-10 rounded-bubble bg-ink/[0.06]", shape)} />)}
    </div>
  );
}

/** Grey rows where the bots will be, while the app connects. */
export function LoadingRows() {
  return (
    <div aria-hidden="true" data-loading-rows className="flex animate-pulse flex-col gap-1 px-2 motion-reduce:animate-none">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="flex h-11 items-center gap-2.5 px-2">
          <div className="size-7 shrink-0 rounded-full bg-ink/[0.06]" />
          <div className="h-3 w-1/2 rounded-sm bg-ink/[0.06]" />
        </div>
      ))}
    </div>
  );
}
