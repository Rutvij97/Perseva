// Copyright (c) 2026 the Perseva authors.

/**
 * The one place the harness reads a reply's words. Everything else is decided from typed facts; this is not, because
 * no engine says "I have promised something". So it is kept narrow: only a short reply, only its last sentence, only
 * a first-person promise of work at a later moment, and never one that waits on the person. It reads English, German
 * and Brazilian Portuguese, the languages this edition keeps whole; a reply in any other is never flagged. When it is
 * wrong it costs one extra step, and it never fires twice in a row. The person's own message is read for one thing
 * only: that they will not write again, or want one piece in each reply, so a reply with nothing arranged ends the work.
 */
export const PROMISE_MAX_CHARS = 400;

/** What the host says, once, to a bot whose turn ended on a promise with nothing arranged to keep it. */
export const PROMISE_NUDGE = "You said you would do more. Do it now, or arrange it with a goal, a wait or a routine. If nothing is left to do, say so in one short line.";

/** What the host says, once, to a bot whose reply ended with no goal after the person said they would not write again. */
export const CARRY_ON_NUDGE = "Nothing follows that reply by itself, and the person is not coming back to this conversation. If any of what they asked is not done, open a goal with one item for each piece left and carry on. If all of it is done, say so in one short line.";

const WILL = /\b(?:i['’]ll|i will|i['’]m going to|i am going to|let me|give me)\b/i;
const DONE_OR_READY = "(?:it|that|this|everything|i)(?:['’]s|['’]m|['’]ve| is| am| have)(?: all)? (?:done|ready|finished|complete)";
const LATER = new RegExp([
  "\\b(?:shortly|soon|later today|later this \\w+|a little later|tomorrow|tonight)\\b",
  "\\b(?:in|for) (?:a|a few|a couple of|just a|\\d+) (?:moment|minute|second|hour|bit|while)s?\\b",
  "\\ba (?:few )?(?:moment|minute|second)s?\\b",
  "\\bby (?:tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|end of (?:the )?(?:day|week)|eod|the end of (?:the )?(?:day|week))\\b",
  `\\b(?:when|once|as soon as) ${DONE_OR_READY}\\b`,
  "\\b(?:get|come) back to you\\b",
  "\\b(?:report|circle) back\\b",
  "\\bfollow up\\b",
  "\\bupdate you\\b",
  "\\bkeep you (?:posted|updated)\\b",
  "\\blet you know\\b",
].join("|"), "i");
/** The person leaves the bot to finish by itself: they will not write again, or want one piece in each reply. */
const LEFT_ALONE = new RegExp([
  "\\bi (?:will not|won['’]t|am not going to|shall not|can(?:not|['’]t)) (?:write|reply|respond|answer|check in|be (?:writing|here|around|back|available|online|at my desk))\\b",
  "\\b(?:carry on|keep going|continue|go on|finish(?: it| them| the rest)?) (?:by yourself|on your own|without me|alone)\\b",
  "\\b(?:do not|don['’]t) wait for (?:me|my (?:reply|answer|go-ahead))\\b",
  "\\b(?:one|a single)\\b[^.!?\\n]{0,40}\\b(?:(?:in|per) (?:each|every)|per) (?:reply|message|turn)\\b",
].join("|"), "i");
/** The promise waits on the person, or is an offer or a goodbye: nothing is owed until they say more. */
const WAITS_ON_PERSON = /\b(?:once|when|after|if|as soon as|until|unless) you\b|\blet me know\b|\b(?:could|can|would|will) you\b|\bplease (?:send|share|confirm|provide|tell|let)\b|\b(?:talk|speak|see|chat)(?: (?:to|with))? you\b/i;

/** One of `alternatives` as whole words. JavaScript's own word boundary knows only unaccented Latin letters. */
const words = (alternatives: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}])`, "iu");

interface PromiseWords { will: RegExp; later: RegExp; waitsOnPerson: RegExp; leftAlone: RegExp }

const GERMAN: PromiseWords = {
  will: words([
    "ich werde", "ich melde mich", "ich (?:schaue|sehe|prüfe|kümmere|mache|erledige|schicke|sende|suche|vergleiche|stelle|bereite|hole|gebe|komme|habe)", "lass(?:en sie)? mich", "gib mir", "geben sie mir",
  ]),
  later: words([
    "gleich", "bald", "in kürze", "später", "nachher", "morgen", "heute abend", "heute noch",
    "in (?:ein paar|einigen|wenigen|einer|einem|\\d+) (?:minuten?|sekunden?|stunden?|augenblick|moment)",
    "(?:einen|kurzen?) (?:moment|augenblick)", "ein paar minuten",
    "bis (?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|ende der woche|ende des tages|feierabend)",
    "(?:sobald|wenn) (?:es|das|alles|ich) (?:fertig|erledigt|bereit|so weit) (?:ist|bin)",
    "melde mich", "(?:dir|ihnen|euch) bescheid", "auf dem laufenden", "komme (?:darauf |auf (?:dich|sie) )?zurück",
  ]),
  waitsOnPerson: words([
    "(?:sobald|wenn|falls|nachdem|bis) (?:du|sie|ihr)", "(?:sag|sagen sie|gib|geben sie) (?:mir )?(?:einfach )?bescheid", "(?:kannst|könntest|würdest|willst|magst) du",
    "(?:können|könnten|würden|möchten) sie", "bitte (?:schick|send|teil|bestätig|gib|sag|nenn)\\p{L}*", "bis (?:bald|dann|später|gleich)",
  ]),
  leftAlone: words([
    "ich (?:schreibe|antworte|melde mich) (?:nicht mehr|nicht wieder|nicht noch einmal)", "ich werde (?:nicht mehr|nicht wieder) (?:schreiben|antworten)", "ich bin (?:nicht mehr|nicht) (?:da|erreichbar)",
    "(?:mach|mache|machen sie|arbeite|arbeiten sie) (?:bitte )?(?:allein|alleine|selbst|selbstständig|ohne mich) weiter", "(?:warte|warten sie) nicht auf mich", "(?:pro|je|in jeder) antwort (?:eine|einen|eins|ein)",
    "(?:eine|einen|eins|ein)\\P{L}[^.!?\\n]{0,40}(?:pro|je|in jeder) antwort",
  ]),
};

const PORTUGUESE: PromiseWords = {
  will: words(["vou", "irei", "deixa(?: eu)?", "deixe-me", "me d[áê]", "já (?:volto|retorno)", "te (?:aviso|retorno|atualizo)", "volto a"]),
  later: words([
    "logo", "em breve", "daqui a pouco", "mais tarde", "depois", "amanhã", "hoje à noite", "ainda hoje", "já já",
    "(?:em|daqui a|por) (?:um|uns|alguns|poucos|\\d+) (?:momento|minuto|segundo|hora|instante)s?", "um (?:momento|minuto|instante)", "alguns minutos",
    "até (?:segunda|terça|quarta|quinta|sexta|sábado|domingo|o fim do dia|o fim da semana)",
    "(?:quando|assim que|logo que) (?:estiver|ficar|tudo estiver|eu terminar|terminar)(?: (?:pronto|concluído|feito))?",
    "te (?:aviso|retorno|atualizo)", "volto a (?:falar|te)", "te mantenho (?:informad[oa]|atualizad[oa])", "dou (?:um )?retorno", "já (?:volto|retorno)",
  ]),
  waitsOnPerson: words([
    "(?:quando|assim que|depois que|se|caso|até) (?:você|vc|tu|vocês)", "me (?:avis[ae]|diga|fal[ae]|conte|mande|envie|confirme)", "(?:você )?(?:pode|poderia|consegue) me",
    "por favor,? (?:envie|mande|confirme|compartilhe|diga|me)", "até (?:logo|mais|breve|já)", "é só (?:me )?(?:avisar|falar|pedir)",
  ]),
  leftAlone: words([
    "não vou (?:mais )?(?:escrever|responder|estar|voltar)", "não (?:escreverei|responderei|estarei)", "(?:continue|siga|prossiga|termine) (?:sozinh[oa]|por conta própria|sem mim)",
    "não (?:me )?(?:espere|aguarde)(?: por mim)?", "(?:um|uma)\\P{L}[^.!?\\n]{0,40}(?:em|por|a) cada resposta",
  ]),
};

const ENGLISH: PromiseWords = { will: WILL, later: LATER, waitsOnPerson: WAITS_ON_PERSON, leftAlone: LEFT_ALONE };
const LANGUAGES = [ENGLISH, GERMAN, PORTUGUESE];

/** The last sentence of a reply, without what closes it. */
function lastSentence(reply: string): string {
  const text = reply.trim().replace(/[\s.!…]+$/u, "");
  const from = Math.max(text.lastIndexOf(". "), text.lastIndexOf("! "), text.lastIndexOf("? "), text.lastIndexOf("\n"), text.lastIndexOf("… "));
  return from < 0 ? text : text.slice(from + 1).trim();
}

/** Whether a reply ends by promising work at a later moment. `saidChars` is all the turn said, when that is more than this text. */
export function announcesLaterWork(reply: string, saidChars = reply.length): boolean {
  const text = reply.trim();
  if (!text || saidChars >= PROMISE_MAX_CHARS || text.length >= PROMISE_MAX_CHARS) return false;
  if (/\?\s*$/.test(text)) return false;
  const sentence = lastSentence(text);
  if (LANGUAGES.some((language) => language.waitsOnPerson.test(sentence))) return false;
  return LANGUAGES.some((language) => language.will.test(sentence) && language.later.test(sentence));
}

/** Whether the person's message leaves the bot to finish by itself, so that a reply with nothing arranged ends the work. */
export function leavesBotToIt(message: string): boolean {
  return LANGUAGES.some((language) => language.leftAlone.test(message));
}

/** Tools that arrange later work by themselves: a wait, a routine, a goal, work handed to a teammate or to another
 * conversation. The names are the kit's and the engines' own; a tool named otherwise arranges nothing as far as this goes. */
const ARRANGING = new Set([
  "wait_until", "trigger", "coordinate_bots", "burst", "start_thread", "post_to_room", "goal_open", "goal_items",
  "croncreate", "schedulewakeup", "run_command",
]);

/** Whether a tool the turn called arranges later work by itself. The name may carry its tool server's prefix. */
export function arrangesLaterWork(toolName: string): boolean {
  return ARRANGING.has((toolName.split("__").at(-1) ?? "").toLowerCase());
}
