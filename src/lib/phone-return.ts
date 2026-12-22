// Where a phone's Back goes from a chat. A chat opened from the Inbox, the Calendar or a project returns there, not to
// the bot list: the person is taken back to what they were reading.
export type PhoneReturn = "inbox" | "calendar" | "projects";

let from: PhoneReturn | null = null;

/** A chat was just opened from this place, or (null) the person went somewhere of their own choosing. */
export function setPhoneReturn(place: PhoneReturn | null): void { from = place; }

/** The place to return to, read once: the next Back after it is the ordinary one. */
export function takePhoneReturn(): PhoneReturn | null { const place = from; from = null; return place; }

/** The page a chat was opened from, by the pages the app was on before and is on now. */
export function returnFor(before: string, now: string): PhoneReturn | null {
  if (now !== "chat") return null;
  return before === "projects" ? "projects" : before === "routines" ? "calendar" : null;
}
