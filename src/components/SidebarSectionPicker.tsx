import { useEffect, useRef, useState } from "react";
import { Check, FolderMinus } from "lucide-react";
import { useStore } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useKeepOnScreen } from "@/lib/keep-on-screen";
import { useHeldMenuMotion } from "./MenuMotion";
import { MENU_HEADING, MENU_ITEM, MENU_ITEM_SEPARATOR, MENU_SHEET } from "./menu-recipe";
import { departmentNames } from "./bot-sections";

/** "Move to context": the sidebar sections in use, a field for a new one, and "remove from context". */
export function SectionPicker({
  current,
  anchor,
  onClose,
  onAssign,
}: {
  current: string | undefined;
  anchor: { x: number; y: number } | null;
  onClose: () => void;
  onAssign: (section: string) => void;
}) {
  const { state } = useStore();
  const [name, setName] = useState("");
  const motion = useHeldMenuMotion(anchor);
  const shown = motion.value;
  const pickerRef = useRef<HTMLDivElement>(null);
  useKeepOnScreen(pickerRef, shown);
  const heldCurrent = useRef(current);
  if (anchor) heldCurrent.current = current;
  const trimmed = name.trim();

  useEffect(() => {
    if (!anchor) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-section-picker]")) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onClose);
    };
  }, [anchor, onClose]);

  const sections = departmentNames(state);

  const assign = (section: string) => {
    onAssign(section);
    onClose();
  };

  if (!motion.shown || !shown) return null;
  const sectionCurrent = heldCurrent.current;

  return (
    <div
      ref={pickerRef}
      data-section-picker
      className={cn("fixed z-40 max-h-[calc(100dvh-16px)] w-[236px] overflow-hidden", MENU_SHEET, motion.className)} {...motion.exitProps}
    >
      <div className={MENU_HEADING}>
        {t("sidebar.section.moveToContext")}
      </div>
      {sections.length > 0 && (
        <div className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain">
          {sections.map((section) => (
            <button
              key={section}
              onClick={() => assign(section)}
              className={cn(
                MENU_ITEM, "justify-between",
                section === sectionCurrent ? "bg-menu-active text-ink" : "text-ink hover:bg-menu-hover",
              )}
            >
              <span className="truncate">{section}</span>
              {section === sectionCurrent && <Check size={14} className="shrink-0 text-accent" />}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex items-center gap-1.5 p-0.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!trimmed || trimmed.length > 60) return;
          assign(trimmed);
        }}
      >
        <input
          autoFocus
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("sidebar.section.newContext")}
          aria-label={t("sidebar.section.newContextAria")}
          className="ui-field"
        />
        <button
          type="submit"
          disabled={!trimmed || trimmed.length > 60}
          className="ui-button ui-button-md ui-button-primary shrink-0"
        >
          {t("common.add")}
        </button>
      </form>
      {sectionCurrent && (
        <>
          <div role="separator" className={MENU_ITEM_SEPARATOR} />
          <button
            onClick={() => assign("")}
            className={cn(MENU_ITEM, "text-danger hover:bg-menu-hover")}
          >
            <FolderMinus size={16} />
            {t("sidebar.section.removeFromContext")}
          </button>
        </>
      )}
    </div>
  );
}
