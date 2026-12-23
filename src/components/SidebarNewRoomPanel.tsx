import { useState } from "react";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import { BotPickerList } from "./BotPickerList";
import { DialogScrim } from "@/components/DialogScrim";

/** Sidebar → New channel: name it, optionally file it under a context, pick its bots. */
export function NewRoomPanel({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState("");
  const [section, setSection] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const bots = state.bots.filter((b) => !b.hidden);
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const create = () => {
    if (!picked.size) return;
    dispatch({
      type: "createGroup",
      memberIds: [...picked],
      name: name.trim() || undefined,
      section: section.trim() || undefined,
    });
    onClose();
  };
  return (
    <DialogScrim
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* The form closes on Escape wherever the focus is in it: a tap on a bot's row leaves no field focused. */}
      <div role="dialog" aria-modal="true" aria-label={t("sidebar.newChannel.title")} tabIndex={-1} onKeyDown={(e) => { if (e.key === "Escape" && !imeComposing(e.nativeEvent)) onClose(); }}
        className="ui-modal w-full max-w-[420px] p-4 outline-none">
        <div className="mb-3 text-[15px] font-semibold text-ink">{t("sidebar.newChannel.title")}</div>
        <input
          autoFocus
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (imeComposing(e.nativeEvent)) { e.stopPropagation(); return; }
            if (e.key === "Enter") create();
          }}
          aria-label={t("sidebar.newChannel.nameLabel")}
          placeholder={t("sidebar.newChannel.name")}
          className="ui-field mb-3"
        />
        <input
          value={section}
          maxLength={60}
          onChange={(e) => setSection(e.target.value)}
          onKeyDown={(e) => {
            if (imeComposing(e.nativeEvent)) { e.stopPropagation(); return; }
            if (e.key === "Enter") create();
          }}
          placeholder={t("sidebar.newChannel.context")}
          aria-label={t("sidebar.newChannel.contextAria")}
          className="ui-field mb-3"
        />
        <BotPickerList
          bots={bots}
          picked={picked}
          onToggle={toggle}
          emptyHint={t("sidebar.newChannel.emptyHint")}
        />
        <button
          onClick={create}
          disabled={!picked.size}
          className="ui-button ui-button-primary mt-3 w-full"
        >
          {picked.size === 0
            ? t("sidebar.newChannel.create")
            : picked.size === 1
              ? t("sidebar.newChannel.createOne")
              : t("sidebar.newChannel.createMany", { count: picked.size })}
        </button>
      </div>
    </DialogScrim>
  );
}
