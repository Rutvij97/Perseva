// The phone's You tab: the person, then everything that is not a daily place. Team, Apps, Usage, Settings and About
// were behind an avatar, a gear and an unlabelled grid; here each is one row with its name.
import { ChevronRight, Download, Gauge, Info, Puzzle, Settings, UsersRound, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import { profileForSession, readSessionState, type SessionState } from "@/lib/session";
import { useStore } from "@/state/store";

import { AboutDialog } from "./AboutDialog";
import { InitialsAvatar } from "./Avatar";
import { PhoneAppDialog } from "./lazy-screens";
import { PHONE_APP_OFFERED, profileInitials, profileLabel } from "./SidebarProfileMenu";

function Row({ id, icon: Icon, lead, label, detail, onClick }: { id: string; icon?: LucideIcon; lead?: ReactNode; label: string; detail?: string; onClick: () => void }) {
  return (
    <button type="button" data-phone-you-row={id} onClick={onClick}
      className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors hover:bg-raised/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60 not-first:border-t not-first:border-hairline/50">
      {lead ?? (Icon && <Icon size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ink-secondary" />)}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-medium leading-5 text-ink">{label}</span>
        {detail && <span className="truncate text-[13px] leading-[18px] text-ink-secondary">{detail}</span>}
      </span>
      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
    </button>
  );
}

const CARD = "overflow-hidden rounded-xl border border-hairline/50 bg-card";

/** `onLeave`: a row opened a page of the app that is no tab (the team), so this page and the bot list step aside. */
export function PhoneYou({ onLeave }: { onLeave: () => void }) {
  const { state, dispatch } = useStore();
  const [session, setSession] = useState<SessionState | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false), [phoneAppOpen, setPhoneAppOpen] = useState(false);
  useEffect(() => {
    let active = true;
    void readSessionState().then((read) => { if (active) setSession(read); });
    return () => { active = false; };
  }, []);
  const profile = profileForSession(state.config?.profile, session);
  const remote = window.ogb?.remoteClient?.active === true;
  const bots = state.bots.filter((bot) => !bot.hidden).length;
  /** A page that is no tab: the You page stays under it, so Back returns here. */
  const settings = (section?: "general" | "usage") => dispatch(section ? { type: "toggleAppSettings", open: true, section } : { type: "toggleAppSettings", open: true });
  return (
    <section aria-label={t("phone.tab.you")} data-phone-you className="absolute inset-0 z-40 flex flex-col overflow-y-auto bg-app md:hidden">
      <h1 className="flex h-16 shrink-0 items-center px-4 text-[22px] font-semibold tracking-tight text-ink">{t("phone.tab.you")}</h1>
      <div className="flex flex-col gap-3 px-4 pb-6">
        <div className={CARD}>
          <Row id="profile" lead={<InitialsAvatar initials={profileInitials(profile)} avatarUrl={profile?.avatarUrl} size={40} />}
            label={profileLabel(profile)} detail={t("phone.you.profile")} onClick={() => settings("general")} />
        </div>
        <div className={CARD}>
          <Row id="team" icon={UsersRound} label={t("sidebar.place.team")} detail={bots === 1 ? t("canvas.botCountOne") : t("canvas.botCount", { count: bots })}
            onClick={() => { onLeave(); dispatch({ type: "showTeamMap" }); }} />
          <Row id="apps" icon={Puzzle} label={t("sidebar.nav.apps")} detail={t("phone.you.apps")} onClick={() => dispatch({ type: "togglePlugins", open: true })} />
          {!remote && <Row id="usage" icon={Gauge} label={t("settings.section.usage")} detail={t("phone.you.usage")} onClick={() => settings("usage")} />}
        </div>
        <div className={CARD}>
          <Row id="settings" icon={Settings} label={t("sidebar.menu.settings")} detail={t("phone.you.settings")} onClick={() => settings()} />
          {PHONE_APP_OFFERED && <Row id="phone-app" icon={Download} label={t("sidebar.menu.getPhoneApp")} onClick={() => setPhoneAppOpen(true)} />}
          <Row id="about" icon={Info} label={t("sidebar.menu.about")} onClick={() => setAboutOpen(true)} />
        </div>
      </div>
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      {phoneAppOpen && <PhoneAppDialog open onClose={() => setPhoneAppOpen(false)} />}
    </section>
  );
}
