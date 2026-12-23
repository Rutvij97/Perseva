import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";

/** A menu that hangs from its button on a wide window and is a sheet over the whole app on a phone, where it has to
 * leave the transforms and layers around its button. */
export function OnPhoneBody({ children }: { children: ReactNode }) {
  return useMediaQuery(PHONE_LAYOUT) ? createPortal(<div data-phone-sheet className="contents">{children}</div>, document.body) : children;
}
