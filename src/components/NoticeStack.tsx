import type { ReactNode } from "react";
import { createPortal } from "react-dom";

function stack(): HTMLElement {
  const existing = document.querySelector<HTMLElement>("body > [data-notice-stack]");
  if (existing) return existing;
  const created = document.createElement("div");
  created.dataset.noticeStack = "";
  document.body.append(created);
  return created;
}

/** Every notice stands in one stack at the bottom left, newest lowest, so none covers another. */
export function InNoticeStack({ children }: { children: ReactNode }) {
  return typeof document === "undefined" ? children : createPortal(children, stack());
}
