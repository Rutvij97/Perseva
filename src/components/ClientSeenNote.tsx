// Copyright (c) 2026 the Perseva authors.
import { useEffect, useState } from "react";
import { Eye } from "lucide-react";

import { seenBy, type SeenBy } from "@/lib/client-seen";
import { clientsApi } from "@/lib/clients";
import { intlLocale, t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";

export const CLIENT_SEEN_EVERY_MS = 60_000;
const NAMED_MAX = 3;

const when = (at: number) => new Date(at).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" });

/** One line, for the owner and admins, on a conversation that is shared with a client: who it is shared with and when
 * each last read it. Nothing at all on a conversation nobody shares, and nothing for anyone else. */
export function ClientSeenNote({ threadId }: { threadId: string }) {
  const admin = useOwnerOrAdmin();
  const [seen, setSeen] = useState<SeenBy[]>([]);
  useEffect(() => {
    setSeen([]);
    if (admin !== true) return;
    let over = false;
    // A server with no clients, or one that will not say, shows no line: this is a note, never an error.
    const read = () => { clientsApi.people().then((people) => { if (!over && Array.isArray(people)) setSeen(seenBy(people, threadId)); }).catch(() => undefined); };
    read();
    // Read again while the window is looked at, never in the background: a client's reading changes while the owner is elsewhere.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") read(); }, CLIENT_SEEN_EVERY_MS);
    window.addEventListener("focus", read);
    return () => { over = true; window.clearInterval(timer); window.removeEventListener("focus", read); };
  }, [admin, threadId]);
  if (!seen.length) return null;
  const named = seen.slice(0, NAMED_MAX);
  return (
    <div data-client-seen role="note" className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 bg-app px-8 py-1 text-[11px] text-ink-tertiary">
      <Eye size={12} aria-hidden className="shrink-0" />
      <span>{t("chat.clientSeen.shared")}</span>
      {named.map((one, index) => (
        <span key={one.who}>
          {one.seenAt ? t("chat.clientSeen.read", { who: one.who, when: when(one.seenAt) }) : t("chat.clientSeen.unread", { who: one.who })}{index < named.length - 1 || seen.length > named.length ? ";" : ""}
        </span>
      ))}
      {seen.length > named.length && <span>{t("chat.clientSeen.more", { count: seen.length - named.length })}</span>}
    </div>
  );
}
