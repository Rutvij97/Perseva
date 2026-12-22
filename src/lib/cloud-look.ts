import type { CloudColor } from "../../electron/cloud-buy.mjs";

/** A place's colour names, as main saves them (environments.cjs ENTRY_COLORS); each skin tunes its own tone of each. */
const CLOUD_COLORS = ["blue", "teal", "purple", "orange", "red", "yellow"] as const satisfies readonly CloudColor[];

export function cloudColor(value: unknown): CloudColor | null {
  return CLOUD_COLORS.includes(value as CloudColor) ? value as CloudColor : null;
}

/** The skin's tone for a saved colour; the fallback for none is the app's quiet control tone. */
export function cloudColorFill(value: unknown): string {
  const color = cloudColor(value);
  return color ? `var(--identity-${color})` : "var(--color-control)";
}
