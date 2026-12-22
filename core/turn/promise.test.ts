// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { CARRY_ON_NUDGE, leavesBotToIt, announcesLaterWork, arrangesLaterWork, PROMISE_MAX_CHARS, PROMISE_NUDGE } from "./promise.ts";

describe("a reply that ends by promising later work", () => {
  it.each([
    "On it. I'll put the report together and send it over shortly.",
    "I'll look into the invoices and get back to you.",
    "Give me a few minutes and I'll come back with the list.",
    "Let me check the figures and report back.",
    "I will have the draft ready by tomorrow.",
    "Working on it now. I'll update you when it's done.",
    "Thanks! I’m going to compare the three quotes and let you know.",
    "Got it.\nI'll follow up once everything is ready",
    "I am going to pull the numbers and I will keep you posted…",
    "I'll have this for you in a few minutes!",
  ])("flags: %s", (reply) => {
    expect(announcesLaterWork(reply)).toBe(true);
  });

  it.each([
    ["the work is done", "Done. The report is attached."],
    ["no later moment", "I'll remember that."],
    ["no later moment, an answer", "I'll summarise: revenue rose 4% and costs fell."],
    ["it waits on the person", "I'll send it once you confirm the address."],
    ["it waits on the person", "I'll get back to you as soon as you share the file."],
    ["it is a question", "Shall I send it tomorrow?"],
    ["it ends on a question", "I'll get back to you. Which account should I use?"],
    ["it asks for a yes first", "I'll send it over shortly, okay?"],
    ["it is an offer", "Let me know and I'll follow up."],
    ["it is an offer", "If you want more detail, I'll put it together shortly."],
    ["it is a goodbye", "Glad that helped. I'll talk to you soon."],
    ["nobody promises", "The meeting is tomorrow."],
    ["the promise is not how it ends", "I'll get back to you shortly. Actually, here it is: 42."],
    ["a language this does not read", "Je reviens vers vous dans quelques minutes."],
    ["a language this does not read", "すぐに報告します。"],
    ["nothing was said", "   "],
  ])("does not flag when %s: %s", (_why, reply) => {
    expect(announcesLaterWork(reply)).toBe(false);
  });

  it.each([
    "Ich melde mich in Kürze mit dem Bericht.",
    "Alles klar. Ich werde die Rechnungen prüfen und gebe dir Bescheid.",
    "Ich schaue mir das gleich an.",
    "Gib mir ein paar Minuten, dann habe ich die Liste.",
    "Lass mich die Zahlen prüfen, ich komme darauf zurück.",
    "Ich schicke Ihnen den Entwurf bis Freitag.",
    "Ich halte dich auf dem Laufenden, ich werde es später fertig machen.",
    "Ich kümmere mich darum und melde mich, sobald alles fertig ist!",
  ])("flags in German: %s", (reply) => {
    expect(announcesLaterWork(reply)).toBe(true);
  });

  it.each([
    ["the work is done", "Erledigt. Der Bericht ist angehängt."],
    ["no later moment", "Ich merke mir das."],
    ["it waits on the person", "Ich schicke es, sobald du die Adresse bestätigst."],
    ["it is an offer", "Sag mir Bescheid, dann melde ich mich gleich."],
    ["it is a question", "Soll ich es morgen schicken?"],
    ["it is a goodbye", "Gern geschehen. Bis bald!"],
    ["nobody promises", "Das Treffen ist morgen."],
    ["it asks the person", "Könnten Sie mir die Datei später schicken, dann werde ich sie prüfen."],
  ])("does not flag in German when %s: %s", (_why, reply) => {
    expect(announcesLaterWork(reply)).toBe(false);
  });

  it.each([
    "Vou verificar as faturas e te aviso em alguns minutos.",
    "Pode deixar. Vou montar o relatório e envio mais tarde.",
    "Me dá um minuto que já volto com a lista.",
    "Deixa eu conferir os números e te retorno ainda hoje.",
    "Vou preparar o rascunho até sexta.",
    "Estou cuidando disso. Te aviso quando estiver pronto.",
    "Vou comparar os três orçamentos e dou retorno amanhã!",
  ])("flags in Portuguese: %s", (reply) => {
    expect(announcesLaterWork(reply)).toBe(true);
  });

  it.each([
    ["the work is done", "Pronto. O relatório está em anexo."],
    ["no later moment", "Vou lembrar disso."],
    ["it waits on the person", "Vou enviar assim que você confirmar o endereço."],
    ["it is an offer", "Se quiser mais detalhes, é só me avisar que eu preparo logo."],
    ["it is a question", "Posso enviar amanhã?"],
    ["it is a goodbye", "Que bom que ajudou. Até logo!"],
    ["nobody promises", "A reunião é amanhã."],
  ])("does not flag in Portuguese when %s: %s", (_why, reply) => {
    expect(announcesLaterWork(reply)).toBe(false);
  });

  it("never reads a long reply, whether the length is in this text or in all the turn said", () => {
    const promise = "I'll send the rest shortly.";
    expect(announcesLaterWork(`${"Here is what I found so far. ".repeat(20)}${promise}`)).toBe(false);
    expect(announcesLaterWork(promise, PROMISE_MAX_CHARS)).toBe(false);
    expect(announcesLaterWork(promise, PROMISE_MAX_CHARS - 1)).toBe(true);
  });

  it("gives the bot every way out in the nudge: do it, arrange it, or say there is nothing left", () => {
    for (const word of ["Do it now", "goal", "wait", "routine", "nothing is left"]) expect(PROMISE_NUDGE.toLowerCase()).toContain(word.toLowerCase());
    // The nudge itself is never read as a promise.
    expect(announcesLaterWork(PROMISE_NUDGE)).toBe(false);
  });
});

describe("a tool that arranges later work by itself", () => {
  it.each(["wait_until", "mcp__agents__wait_until", "trigger", "mcp__agents__trigger", "mcp__agents__coordinate_bots", "burst", "start_thread", "post_to_room", "goal_open", "mcp__agents__goal_items", "CronCreate", "ScheduleWakeup"])("%s arranges it", (name) => {
    expect(arrangesLaterWork(name)).toBe(true);
  });
  it.each(["Read", "Write", "Bash", "Grep", "WebSearch", "note", "soul_revise", "thing_keep", "mcp__ogb__post", "tool", "", "cancel_wait", "list_waits", "delete_trigger", "trigger_info", "assignment_status", "mcp__agents__list_bots", "goal_finish"])("%s does not", (name) => {
    expect(arrangesLaterWork(name)).toBe(false);
  });
});

describe("a message that leaves the bot to finish by itself", () => {
  it.each([
    "Do one number in each reply. I will not write again, so carry on by yourself until all six are done.",
    "I won't be here this afternoon; finish the rest on your own.",
    "Take a single file per reply and end the reply there.",
    "Don't wait for me, just keep going until the list is empty.",
    "Ich schreibe nicht mehr, mach bitte allein weiter.",
    "Pro Antwort eine Datei, und warte nicht auf mich.",
    "Não vou responder de novo; continue sozinho até terminar.",
    "Faça um arquivo em cada resposta.",
  ])("is read as one: %s", (message) => {
    expect(leavesBotToIt(message)).toBe(true);
  });

  it.each([
    "Create the six files and read each one back.",
    "I will write again tomorrow with the numbers.",
    "Can you carry on with the report?",
    "Reply in one message, please.",
    "Wait for me before you send anything.",
    "Schreib mir bitte eine Antwort pro Kunde auf.",
    "",
  ])("is not read into: %s", (message) => {
    expect(leavesBotToIt(message)).toBe(false);
  });

  it("tells the bot to open a goal for what is left, or to say that nothing is", () => {
    expect(CARRY_ON_NUDGE).toMatch(/open a goal with one item for each piece left/);
    expect(CARRY_ON_NUDGE).toMatch(/say so in one short line/);
    expect(leavesBotToIt(CARRY_ON_NUDGE), "the follow-up is never read as the person leaving").toBe(false);
  });
});
