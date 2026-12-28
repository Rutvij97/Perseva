// The brief is a widget the server writes, so its words come from here in the language set in Settings, not from the app's packs.

type Count = (count: number) => string;
type Name = (name: string) => string;
type Pair = (first: string, second: string) => string;

export interface BriefWords {
  title: string;
  intro: string;
  needsYou: string;
  nothingNeedsYou: string;
  yourDay: string;
  noMoreMeetings: string;
  importantEmails: string;
  routines: string;
  open: string;
  join: string;
  openInGmail: string;
  draftReply: Name;
  dismiss: Name;
  waitingOnReply: string;
  important: string;
  noSender: string;
  noSubject: string;
  more: Count;
  waitingMany: string;
  waitingCount: Count;
  summary: { needs: Count; meetings: Count; emails: Count; routines: Count; ideas: Count; nothing: string };
  finished: string;
  failed: Name;
  missed: Name;
  didNotFinish: string;
  signedOut: Name;
  signInAgain: string;
  usageLimit: string;
  outOfCredit: string;
  ownAccount: string;
  reconnecting: Name;
  unreachable: string;
  chooseAnother: string;
  asked: Name;
  aBot: string;
  overlap: Pair;
  both: Pair;
  couldNotRead: Name;
  reconnect: Name;
  tryAgainSoon: string;
  unsorted: string;
  unsortedNote: Name;
  unpreparedMeetings: string;
  unpreparedNote: Name;
  isAsking: Name;
  ideas: string;
  noticedAcross: Count;
}

const en: BriefWords = {
  title: "Your brief",
  intro: "I keep an eye on your calendar and email and put what needs you here, once a day and when you come back. Tell me to stop, or what to watch for.",
  needsYou: "Needs you",
  nothingNeedsYou: "Nothing needs you right now.",
  yourDay: "Your day",
  noMoreMeetings: "No more meetings today.",
  importantEmails: "Important emails",
  routines: "Routines",
  open: "Open",
  join: "Join",
  openInGmail: "Open in Gmail",
  draftReply: (who) => `Draft a reply to ${who}`,
  dismiss: (who) => `Dismiss ${who}'s email`,
  waitingOnReply: "Waiting on your reply",
  important: "Important",
  noSender: "(no sender)",
  noSubject: "(no subject)",
  more: (n) => `and ${n} more`,
  waitingMany: "More new emails than one check reads; I'll sort the rest next.",
  waitingCount: (n) => `${n} more new email${n === 1 ? "" : "s"} since you were away; I'll sort them next.`,
  summary: {
    needs: (n) => `${n} ${n === 1 ? "needs" : "need"} you`,
    meetings: (n) => `${n} meeting${n === 1 ? "" : "s"}`,
    emails: (n) => `${n} important email${n === 1 ? "" : "s"}`,
    routines: (n) => `${n} routine result${n === 1 ? "" : "s"}`,
    ideas: (n) => `${n} idea${n === 1 ? "" : "s"}`,
    nothing: "nothing needs you right now",
  },
  finished: "Finished",
  failed: (name) => `${name} failed`,
  missed: (name) => `${name} was missed`,
  didNotFinish: "It did not finish",
  signedOut: (engine) => `${engine} is signed out`,
  signInAgain: "Sign in again in Settings, Model providers.",
  usageLimit: "An AI reached its usage limit",
  outOfCredit: "The trial credit can't run this",
  ownAccount: "Sign in with your own AI account, or add a key.",
  reconnecting: (app) => `${app} needs reconnecting`,
  unreachable: "A bot couldn't reach its computer",
  chooseAnother: "Open it to choose another place.",
  asked: (bot) => `${bot} asked you`,
  aBot: "A bot",
  overlap: (a, b) => `${a} and ${b} overlap`,
  both: (a, b) => `${a} and ${b}`,
  couldNotRead: (app) => `Couldn't read ${app}`,
  reconnect: (app) => `Reconnect ${app} in Connected apps.`,
  tryAgainSoon: "I'll try again soon.",
  unsorted: "I didn't sort email or prepare meetings",
  unsortedNote: (name) => `That needs a Claude model as ${name}'s AI. Your day, reminders and clashes still show here.`,
  unpreparedMeetings: "I didn't prepare meetings",
  unpreparedNote: (name) => `That needs a Claude model as ${name}'s AI. Your email is still sorted, and your day, reminders and clashes show here.`,
  isAsking: (bot) => `${bot} is asking you`,
  ideas: "Ideas",
  noticedAcross: (n) => `Noticed across ${n} chats`,
};

export const ENGLISH_BRIEF: BriefWords = en;
/** `_language` is the reader's language tag, which callers still pass. */
export const briefWords = (_language: string | undefined): BriefWords => en;
