import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Share } from "lucide-react";

import { cn } from "@/lib/cn";
import { useMenuMotion } from "./MenuMotion";
import { t } from "@/lib/i18n";
import {
  copyTranscriptToClipboard,
  downloadMarkdownTranscript,
  formatTranscriptMarkdown,
  slugifyTranscriptFilename,
} from "@/lib/export-transcript";
import { wholeTranscript } from "@/lib/whole-transcript";
import type { Message } from "@/state/store";
import { MENU_HEADING, MENU_SHEET } from "./menu-recipe";

export interface ExportTranscriptMenuProps {
  title: string;
  messages: readonly Message[];
  /** The conversation the messages are of, so the export reaches back past what is loaded. */
  threadId?: string;
  hasMore?: boolean;
  botName?: string;
  isGroup?: boolean;
  className?: string;
}

export function ExportTranscriptMenu({
  title,
  messages,
  threadId,
  hasMore,
  botName,
  isGroup = false,
  className,
}: ExportTranscriptMenuProps) {
  const whole = () => (threadId ? wholeTranscript({ threadId, messages, hasMore }) : Promise.resolve([...messages]));
  const [open, setOpen] = useState(false);
  const motion = useMenuMotion(open);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
  }, []);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const hasMessages = messages && messages.length > 0;

  // One export at a time: a second tap while the conversation is still being fetched would fetch it all again.
  const working = useRef(false);
  const once = async (work: () => Promise<void>) => { if (working.current) return; working.current = true; try { await work(); } finally { working.current = false; } };
  const handleCopy = () => once(async () => {
    if (!hasMessages) return;
    const all = await whole().catch(() => null);
    setLoadFailed(!all);
    if (!all) { setCopyFailed(false); return; }
    const success = await copyTranscriptToClipboard(formatTranscriptMarkdown({ title, messages: all, botName, isGroup }));
    setCopyFailed(!success);
    if (success) {
      setCopied(true);
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setCopied(false), 2_000);
    }
  });

  const handleDownload = () => once(async () => {
    if (!hasMessages) return;
    const all = await whole().catch(() => null);
    setLoadFailed(!all);
    if (!all) return;
    downloadMarkdownTranscript(slugifyTranscriptFilename(title), formatTranscriptMarkdown({ title, messages: all, botName, isGroup }));
    setOpen(false);
  });

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={t("chat.export.label")}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "flex size-8 items-center justify-center rounded-full transition-colors hover:bg-ink/[0.06]",
          open ? "text-accent" : "text-ink-secondary hover:text-ink",
          className,
        )}
        title={t("chat.export.title")}
      >
        <Share size={18} />
      </button>

      {motion.shown && (
        <div
          role="menu"
          aria-label={t("chat.export.options")}
          className={cn("absolute right-0 top-full z-40 mt-1 w-[220px] overflow-hidden", MENU_SHEET, motion.className)} {...motion.exitProps}
        >
          <div className={MENU_HEADING}>
            {t("chat.export.menuTitle")}
          </div>

          {!hasMessages ? (
            <div className="px-2 py-1.5 text-[12px] text-ink-secondary">
              {t("chat.export.empty")}
            </div>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleCopy()}
                className="ui-menu-row text-ink"
              >
                {copied ? (
                  <Check size={16} className="shrink-0 text-success" />
                ) : (
                  <Copy size={16} className="shrink-0 text-ink-secondary" />
                )}
                <span className="flex-1 truncate">
                  {t(copied ? "chat.export.copiedToClipboard" : "chat.export.copy")}
                </span>
              </button>

              {(copyFailed || loadFailed) && (
                <div role="status" className="px-2 py-1.5 text-[12px] text-ink-secondary">
                  {t(loadFailed ? "chat.export.loadFailed" : "chat.export.clipboardUnavailable")}
                </div>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={handleDownload}
                className="ui-menu-row text-ink"
              >
                <Download size={16} className="shrink-0 text-ink-secondary" />
                <span className="flex-1 truncate">{t("chat.export.download")}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
