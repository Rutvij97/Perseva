import { TabletSmartphone } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phonePairingSettingsAction } from "@/lib/phone-pairing";
import type { SidebarDensity } from "@/lib/sidebar-preferences";

export const phoneSettingsAction = phonePairingSettingsAction;

/** Opens Settings on pairing a phone or another computer. */
export function SidebarPhoneButton({ density, onOpen }: { density: SidebarDensity; onOpen: () => void }) {
  const label = t("sidebar.phone.pair");
  return (
    <button
      type="button"
      onClick={onOpen}
      title={label}
      aria-label={label}
      data-sidebar-density={density}
      className={cn(
        "relative flex size-[46px] shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-raised hover:text-ink",
        density === "icons" && "mx-auto",
      )}
    >
      <TabletSmartphone size={18} strokeWidth={1.8} />
    </button>
  );
}
