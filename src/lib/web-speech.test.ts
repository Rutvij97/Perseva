import { afterEach, describe, expect, it, vi } from "vitest";
import { cacheDesktopCapabilities, initialDesktopCapabilities } from "./desktop";
import { dictatesHere, dictationBridge } from "./speech";
import { createWebSpeech, joinResults, webSpeech, webSpeechHere } from "./web-speech";

class FakeRecognition {
  static last: FakeRecognition;
  continuous = false;
  interimResults = false;
  lang = "";
  onresult: ((event: { resultIndex: number; results: unknown[] }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn(() => this.onend?.());
  constructor() { FakeRecognition.last = this; }
  hear(...parts: Array<[string, boolean]>) {
    this.onresult?.({ resultIndex: 0, results: parts.map(([transcript, isFinal]) => ({ isFinal, 0: { transcript } })) });
  }
}

const browser = (extra: object = {}) => vi.stubGlobal("window", { webkitSpeechRecognition: FakeRecognition, isSecureContext: true, ...extra });

afterEach(() => {
  vi.unstubAllGlobals();
  cacheDesktopCapabilities(initialDesktopCapabilities());
});

describe("browser dictation", () => {
  it("is offered in a browser that recognises speech, on a secure page only", () => {
    browser();
    expect(webSpeechHere()).toBe(true);
    expect(dictatesHere(initialDesktopCapabilities(), null)).toBe(true);
    expect(dictationBridge()).toBe(webSpeech);
    browser({ isSecureContext: false });
    expect(dictatesHere(initialDesktopCapabilities(), null)).toBe(false);
    vi.stubGlobal("window", {});
    expect(dictatesHere(initialDesktopCapabilities(), null)).toBe(false);
  });

  it("leaves the desktop app on its own helper", () => {
    const ogb = { platform: "darwin", speechStart: vi.fn() };
    browser({ ogb });
    cacheDesktopCapabilities(initialDesktopCapabilities());
    expect(dictationBridge()).toBe(ogb);
  });

  it("sends the whole text heard so far, settled words first", async () => {
    browser();
    const speech = createWebSpeech(() => "en-GB");
    const heard: Array<{ partial?: boolean; text?: string }> = [];
    speech.onSpeechTranscript((line) => heard.push(line));
    await speech.speechStart();
    const recognition = FakeRecognition.last;
    expect(recognition).toMatchObject({ continuous: true, interimResults: true, lang: "en-GB" });
    recognition.hear(["book the", false]);
    recognition.hear(["Book the ", true], ["room for", false]);
    expect(heard).toEqual([{ partial: true, text: "book the" }, { partial: true, text: "Book the room for" }]);
  });

  it("takes a result that repeats everything before it as the phrase so far, where the browser sends those", () => {
    expect(joinResults(["hello", "hello how", "Hello how are you"], true)).toBe("Hello how are you");
    expect(joinResults(["hello ", "how are you"], true)).toBe("hello how are you");
    expect(joinResults(["yes ", "yes please"], false)).toBe("yes yes please");
    expect(joinResults([], true)).toBe("");
  });

  it("ends cleanly when stopped and says why when the microphone is refused", async () => {
    browser();
    const speech = createWebSpeech(() => "en-US");
    const ends: Array<{ code: number | null; reason?: string }> = [];
    speech.onSpeechEnd((info) => ends.push(info));
    await speech.speechStart();
    await speech.speechFinish();
    await speech.speechStart();
    FakeRecognition.last.onerror?.({ error: "not-allowed" });
    FakeRecognition.last.onend?.();
    expect(ends.map((info) => [info.code, info.reason])).toEqual([[0, undefined], [1, "microphone-refused"]]);
  });

  it("tells the box once that it ended when it is cancelled, and hears nothing after", async () => {
    browser();
    const speech = createWebSpeech(() => "en-US");
    const ends: unknown[] = [], lines: unknown[] = [];
    speech.onSpeechEnd((info) => ends.push(info));
    speech.onSpeechTranscript((line) => lines.push(line));
    await speech.speechStart();
    const recognition = FakeRecognition.last;
    await speech.speechStop();
    expect(recognition.abort).toHaveBeenCalled();
    recognition.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "late words" } }] });
    recognition.onend?.();
    expect(ends).toEqual([{ code: 0 }]);
    expect(lines).toEqual([]);
  });

  it("keeps the words before the first changed result", async () => {
    browser();
    const speech = createWebSpeech(() => "en-US");
    const lines: { text?: string }[] = [];
    speech.onSpeechTranscript((line) => lines.push(line));
    await speech.speechStart();
    FakeRecognition.last.onresult?.({ resultIndex: 1, results: [{ isFinal: false, 0: { transcript: "book a table " } }, { isFinal: false, 0: { transcript: "for two" } }] });
    expect(lines.at(-1)?.text).toBe("book a table for two");
  });
});
