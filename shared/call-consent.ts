// Spoken answers to a permission card, shared by both call modes. Anything
// else is read as a reply to the bot, not as consent — an approval must
// never be granted by a sentence that merely contained the word "sure".
export const YES = /^(yes|yeah|yep|yup|sure|ok|okay|go ahead|do it|allow|approve|approved|fine|please do)\b/i;
export const NO = /^(no|nope|don'?t|do not|stop|deny|denied|cancel|never|skip it)\b/i;

const FILLER = /^(?:(?:um+|uh+|er+|so|well|hmm+)[\s,.!?-]+)+/i;
/** On a Live call these only hedge: "okay…" then a pause then "wait, what
 * does it delete?", a bystander's "okay", or the voice's own "Okay, I need
 * your permission" heard back through a phone's speaker. They are filler
 * there, never the answer; a clear yes or no after them still counts. */
const LIVE_HEDGES = /^(?:(?:um+|uh+|er+|so|well|hmm+|ok|okay|sure|fine)(?:[\s,.!?-]+|$))+/i;
// A Live approval grants the entire action on the card. Extra conditions,
// questions or corrections are not permission for that unchanged action.
const LIVE_YES = /^(?:yes|yeah|yep|yup|go ahead|do it|allow(?: it)?|approve(?: it)?|approved|please do)(?:[\s,]+(?:please|go ahead|do it))*[.!]*$/i;

// Take turns: a yes grants the action as the card shows it, so it has to be a yes from its first word to its last.
// "Okay stop" is a no; "okay, wait, what does it delete?" and "yes, if it only deletes the temp folder" are neither.
const SOFT_YES = /^(?:(?:ok|okay|sure|fine|well|yeah|yes)[\s,.!?-]+)+/i;
// It opens with a yes and only goes on agreeing: a lone "please" or "thanks" is politeness, not an answer.
const TURNS_YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|fine|go ahead|do it|allow(?: it)?|approve(?: it)?|approved|please do|of course|absolutely|definitely|sounds good|that(?:'s| is) (?:fine|ok|okay|good)|it(?:'s| is) (?:fine|ok|okay)|you (?:can|may))(?:[\s,.!-]+(?:yes|yeah|yep|yup|sure|ok|okay|fine|go ahead|do it|allow(?: it)?|approve(?: it)?|approved|please do|please|thanks|thank you|of course|absolutely|definitely|sounds good|that(?:'s| is) (?:fine|ok|okay|good)|it(?:'s| is) (?:fine|ok|okay)|you (?:can|may)))*[\s,.!-]*$/i;

/** "allow", "deny", or null when the words are not a clear decision. The
 * answer must open the utterance; filler before it ("uh, yes") is dropped.
 * `live`: a Live call, whose microphone stays open while the voice speaks
 * and which decides after a short quiet window — hedges never decide there.
 * `turns` (take turns): its microphone is closed while the bot talks, so a
 * lone "okay" is an answer there; a no after it still wins. */
export function spokenConsent(text: string, mode: "turns" | "live" = "turns"): "allow" | "deny" | null {
  const said = text.trim().replace(mode === "live" ? LIVE_HEDGES : FILLER, "");
  if (mode === "live") return LIVE_YES.test(said) ? "allow" : NO.test(said) ? "deny" : null;
  if (NO.test(said) || NO.test(said.replace(SOFT_YES, ""))) return "deny";
  return TURNS_YES.test(said) ? "allow" : null;
}
