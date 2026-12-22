import { useEffect, useRef, useState } from "react";
import { ClipboardPaste, Copy, Hand, Keyboard, Loader2, Minimize2, RefreshCw, Send } from "lucide-react";
import { cn } from "@/lib/cn";
import { pasteOnDesktop, sendShortcut } from "@/lib/desktop-clipboard";
import { connectDesktop, pressOnDesktop, typeOnDesktop, type DesktopClient } from "@/lib/desktop-connection";
import { t } from "@/lib/i18n";
import { INPUT_SENTINEL, resetSoftInput, typedDelta, withoutSentinel } from "@/lib/soft-keyboard";
import { useCaptionChrome, useDesktopCapabilities } from "./DesktopCapabilities";

type Connection = "connecting" | "connected" | "disconnected";

/** A phone or tablet: its keyboard comes up only for a field, never for a picture of a desktop. */
const touchFirst = () => typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

/** The computer the person took control of, live and drivable where they were watching it. */
export function LiveDesktop({ target, threadId, name, poster, expanded, onExpandedChange, onHandBack, handingBack, onUnreachable }: {
  target: string;
  threadId: string;
  name: string;
  /** The last watched frame, shown until the first live one arrives. */
  poster: string | null;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onHandBack: () => void;
  handingBack: boolean;
  /** The desktop never came up, so the person cannot drive it. */
  onUnreachable: () => void;
}) {
  const screen = useRef<HTMLDivElement>(null);
  const rfb = useRef<DesktopClient | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");
  const live = useRef(false);
  // On a touch device a hidden field stands in for the desktop's keyboard: the keyboard key puts the caret there, the
  // phone's keyboard comes up, and what it types goes to the desktop key by key.
  const [touch] = useState(touchFirst);
  const keys = useRef<HTMLTextAreaElement>(null);
  const keySent = useRef(false);
  /** What of the field's text has reached the desktop, while a word is still being composed. */
  const sent = useRef("");
  const [typing, setTyping] = useState(false);
  // Where the phone will not hand its clipboard to a page, a field the person can paste into by hand.
  const [pasteField, setPasteField] = useState(false);
  const paste = async () => {
    const text = await navigator.clipboard?.readText?.().catch(() => "") ?? "";
    if (text) typed((client) => pasteOnDesktop(client, text));
    else setPasteField(true);
  };
  const typed = (send: (client: DesktopClient) => void) => { if (rfb.current && connection === "connected") send(rfb.current); };
  /** Brings the desktop to what the field holds now, and empties the field once the keyboard is done with the word. */
  const follow = (field: HTMLTextAreaElement, now: string, done: boolean) => {
    const { back, text: more } = typedDelta(sent.current, now);
    typed((client) => {
      for (let n = 0; n < back; n++) pressOnDesktop(client, "Backspace");
      if (more) typeOnDesktop(client, more);
    });
    sent.current = done ? "" : now;
    if (done) resetSoftInput(field);
  };
  const { dragProps, noDragStyle } = useCaptionChrome();
  const macInset = useDesktopCapabilities().capabilities.windowChrome === "mac-inset";
  const unreachable = useRef(onUnreachable);
  unreachable.current = onUnreachable;

  useEffect(() => {
    const controller = new AbortController();
    let client: DesktopClient | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const lost = () => {
      setConnection("disconnected");
      if (!live.current) unreachable.current();
      else if (attempt === 0) retry = setTimeout(() => setAttempt(1), 1_000);
    };
    setConnection("connecting");
    void connectDesktop(screen.current!, target, {
      threadId,
      signal: controller.signal,
      events: {
        connected: () => {
          live.current = true;
          setConnection("connected");
        },
        disconnected: lost,
      },
    }).then((connected) => {
      if (controller.signal.aborted) return connected.disconnect();
      client = connected;
      rfb.current = connected;
      // Otherwise every tap would move the caret to the picture and the phone's keyboard would close.
      if (touch) connected.focusOnClick = false;
    }, () => { if (!controller.signal.aborted) lost(); });
    return () => {
      controller.abort();
      clearTimeout(retry);
      client?.disconnect();
      if (rfb.current === client) rfb.current = null;
    };
  }, [target, threadId, attempt, touch]);

  useEffect(() => {
    if (connection === "connected" && !touch) rfb.current?.focus({ preventScroll: true });
  }, [expanded, connection, touch]);

  const label = t("computer.viewerTitle", { name });
  const pill = (
    <span className="pointer-events-none flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white shadow-sm">
      <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
      {t("computer.inControl")}
    </span>
  );
  const iconButton = cn("flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50", touch && "min-h-11 min-w-11");
  const key = "min-h-11 min-w-11 rounded-lg bg-black/70 px-2.5 text-[12px] font-medium text-white shadow-sm";
  // The keys a phone's keyboard lacks, or the way to raise it. Held with the pointer so pressing one does not take the
  // caret, which would close the keyboard. Over the picture's corner in the panel; in the header in full screen, where
  // it covers nothing of the desktop.
  const keybar = touch && connection === "connected" ? (
    <div data-desktop-keybar style={noDragStyle} className={cn("flex max-w-full flex-wrap items-center gap-1.5", expanded ? "ml-auto" : "absolute left-2 top-2 z-10")} onPointerDown={(event) => event.preventDefault()}>
      {typing ? (["Tab", "Escape"] as const).map((name) => (
        <button key={name} type="button" onClick={() => typed((client) => pressOnDesktop(client, name))} className={key}>
          {t(name === "Tab" ? "desktopViewer.keyTab" : "desktopViewer.keyEscape")}
        </button>
      )) : (
        <button type="button" onClick={() => keys.current?.focus({ preventScroll: true })} title={t("desktopViewer.keyboard")} aria-label={t("desktopViewer.keyboard")} className={cn(key, "flex items-center justify-center")}>
          <Keyboard size={16} aria-hidden="true" />
        </button>
      )}
      <button type="button" data-desktop-copy onClick={() => typed((client) => { client.copied(); sendShortcut(client, "c", "KeyC"); })} title={t("common.copy")} aria-label={t("common.copy")} className={cn(key, "flex items-center justify-center")}>
        <Copy size={16} aria-hidden="true" />
      </button>
      <button type="button" data-desktop-paste onClick={() => void paste()} title={t("desktopViewer.keyPaste")} aria-label={t("desktopViewer.keyPaste")} className={cn(key, "flex items-center justify-center")}>
        <ClipboardPaste size={16} aria-hidden="true" />
      </button>
      {pasteField && (
        <input
          autoFocus data-desktop-paste-field placeholder={t("desktopViewer.pasteHere")} aria-label={t("desktopViewer.pasteHere")} value="" onChange={() => {}}
          className="min-h-11 w-56 max-w-full rounded-lg border border-hairline bg-panel px-2.5 text-base text-ink outline-none focus:border-focus"
          // The bar keeps the caret where it is for its keys; this field has to take it.
          onPointerDown={(event) => event.stopPropagation()}
          onBlur={() => setPasteField(false)}
          onPaste={(event) => {
            event.preventDefault();
            const text = event.clipboardData.getData("text/plain");
            typed((client) => pasteOnDesktop(client, text));
            setPasteField(false);
          }}
        />
      )}
    </div>
  ) : null;

  return (
    <div
      data-live-desktop
      data-state={connection}
      data-expanded={expanded ? "true" : undefined}
      // Full screen is a surface of its own over the app: Escape, and a phone's Back, leave it and nothing under it.
      role={expanded ? "dialog" : undefined}
      aria-modal={expanded || undefined}
      aria-label={expanded ? label : undefined}
      className={cn(expanded ? "fixed inset-0 z-[65] flex flex-col bg-app" : "relative h-full w-full")}
      onKeyDown={(event) => {
        if (!expanded || event.key !== "Escape" || event.target instanceof HTMLCanvasElement) return;
        event.preventDefault();
        event.stopPropagation();
        onExpandedChange(false);
      }}
    >
      {expanded && (
        <header {...dragProps} className={cn("flex shrink-0 flex-wrap items-center gap-2 border-b border-hairline/40 bg-panel px-3 py-2", macInset && "pl-[86px]")}>
          <span className="min-w-0 truncate text-[13px] font-medium text-ink">{label}</span>
          {pill}
          {keybar}
          {!touch && <form
            style={noDragStyle}
            className="ml-auto flex min-w-0 items-center gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              if (!rfb.current || connection !== "connected" || !text) return;
              typeOnDesktop(rfb.current, text);
              setText("");
            }}
          >
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={4096}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder={t("desktopViewer.text")}
              aria-label={t("desktopViewer.text")}
              className="w-44 min-w-0 rounded-lg border border-hairline bg-inset px-2.5 py-1.5 text-[12px] text-ink outline-none focus:border-focus max-sm:w-28"
            />
            <button type="submit" disabled={connection !== "connected" || !text} title={t("desktopViewer.send")} aria-label={t("desktopViewer.send")} className={cn(iconButton, "bg-control text-ink hover:bg-raised-hover")}>
              <Send size={14} aria-hidden="true" />
            </button>
          </form>}
          <button type="button" style={noDragStyle} onClick={() => onExpandedChange(false)} className={cn(iconButton, "bg-control text-ink hover:bg-raised-hover")}>
            <Minimize2 size={14} aria-hidden="true" />
            <span className="max-sm:hidden">{t("desktopViewer.exitFullscreen")}</span>
          </button>
          <button type="button" style={noDragStyle} onClick={onHandBack} disabled={handingBack} className={cn(iconButton, "bg-accent font-medium text-accent-ink hover:brightness-110")}>
            {handingBack ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Hand size={14} aria-hidden="true" />}
            {t("computer.handBack")}
          </button>
        </header>
      )}
      <div className={cn("relative overflow-hidden bg-inset", expanded ? "min-h-0 flex-1" : "h-full w-full")}>
        {poster && connection !== "connected" && (
          <img src={poster} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-contain opacity-50" />
        )}
        {/* A tap here is a click on the desktop and nothing else: the keyboard comes up from its own key, or every
            tap would raise it over half the picture and move the picture under the finger. */}
        <div ref={screen} role="application" aria-label={label} className="absolute inset-0" />
        {touch && (
          <>
            {/* 16px keeps iOS from zooming the app when the field takes the caret; pinned so focusing it never scrolls. */}
            <textarea
              ref={keys}
              data-desktop-keys
              aria-label={t("desktopViewer.text")}
              autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false}
              disabled={connection !== "connected"}
              defaultValue={INPUT_SENTINEL}
              className="sr-only left-0 top-0 text-base"
              onFocus={(event) => { resetSoftInput(event.currentTarget); setTyping(true); }}
              onBlur={() => setTyping(false)}
              onKeyDown={(event) => {
                keySent.current = false;
                // A phone's keyboard sends its text as edits to the field, handled below.
                if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key === "Process" || event.key === "Unidentified") return;
                // The phone's Back reaches the page as an Escape a script sent: it leaves full screen, it is not typed.
                if (event.key === "Escape" && !event.nativeEvent.isTrusted) return;
                typed((client) => {
                  if (!pressOnDesktop(client, event.key)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  // Some keyboards edit the field even when the key was taken here.
                  keySent.current = true;
                });
              }}
              onInput={(event) => {
                const field = event.currentTarget, native = event.nativeEvent;
                const composing = native instanceof InputEvent && native.isComposing;
                if (keySent.current) {
                  keySent.current = false;
                  if (!composing) { sent.current = ""; resetSoftInput(field); }
                  return;
                }
                // Backspace with nothing typed here takes the sentinel: it was meant for the desktop.
                if (!field.value.includes(INPUT_SENTINEL) && !sent.current && !withoutSentinel(field.value)) {
                  typed((client) => pressOnDesktop(client, native instanceof InputEvent && native.inputType === "deleteContentForward" ? "Delete" : "Backspace"));
                  resetSoftInput(field);
                } else follow(field, withoutSentinel(field.value), !composing);
              }}
              // The field holds the finished word; the event's own copy of it is not there in every web view.
              onCompositionEnd={(event) => follow(event.currentTarget, withoutSentinel(event.currentTarget.value), true)}
              // Copying the field would put its sentinel on this device's clipboard.
              onCopy={(event) => event.preventDefault()}
              onCut={(event) => event.preventDefault()}
              onPaste={(event) => {
                event.preventDefault();
                const pasted = event.clipboardData.getData("text/plain");
                if (pasted) typed((client) => typeOnDesktop(client, pasted));
              }}
            />
            {!expanded && keybar}
          </>
        )}
        {connection === "connecting" && (
          <div role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[12px] text-ink-secondary">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            {t("desktopViewer.connecting")}
          </div>
        )}
        {connection === "disconnected" && (
          <div role="alert" className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 bg-card/95 p-3 text-center text-[12px] text-ink-secondary">
            <span>{t("desktopViewer.disconnected")}</span>
            <button type="button" onClick={() => setAttempt((value) => value + 1)} className="flex items-center gap-1.5 rounded-md bg-control px-3 py-1.5 text-ink hover:bg-raised-hover">
              <RefreshCw size={13} aria-hidden="true" />
              {t("desktopViewer.reconnect")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
