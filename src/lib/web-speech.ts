// Composer dictation in a plain browser, through the browser's own speech recognition. It speaks the same contract as
// window.ogb's speech bridge. Chrome and Edge send the audio to their vendor's speech service (Chrome 139, Edge 139);
// Safari 18 recognises on the device where the language is installed.
import { t } from "./i18n";
import type { SpeechBridge } from "./fish-speech";

type Line = Parameters<Parameters<SpeechBridge["onSpeechTranscript"]>[0]>[0];
type End = Parameters<Parameters<SpeechBridge["onSpeechEnd"]>[0]>[0];

interface Alternative { transcript: string }
interface Result { isFinal: boolean; 0: Alternative }
interface ResultEvent { resultIndex: number; results: ArrayLike<Result> }
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: ResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  const page = globalThis.window as (Window & { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass }) | undefined;
  return page?.SpeechRecognition ?? page?.webkitSpeechRecognition;
}

/** Whether this page can dictate by itself: a browser with speech recognition, on a page allowed to use the microphone. */
export function webSpeechHere(): boolean {
  return Boolean(recognitionClass()) && globalThis.window?.isSecureContext !== false;
}

/** Chrome on Android gives each result as the whole phrase so far, not the part after the last one: a result that
 *  begins with everything before it replaces it. Elsewhere results are parts, and are joined. */
export function joinResults(parts: readonly string[], whole: boolean): string {
  let text = "";
  for (const part of parts) {
    const said = text.trim().toLowerCase();
    text = whole && said && part.trim().toLowerCase().startsWith(said) ? part : `${text}${part}`;
  }
  return text.replace(/\s+/g, " ").trim();
}

const REFUSED = new Set(["not-allowed", "service-not-allowed"]);

export function createWebSpeech(language: () => string): SpeechBridge {
  const transcriptListeners = new Set<(line: Line) => void>();
  const endListeners = new Set<(info: End) => void>();
  let current: Recognition | null = null;

  const end = (recognition: Recognition, info: End) => {
    if (current !== recognition) return;
    current = null;
    for (const listener of endListeners) listener(info);
  };

  return {
    async speechStart() {
      const Class = recognitionClass();
      if (!Class) throw new Error("speech recognition is not available");
      current?.abort();
      const recognition = new Class();
      current = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = language();
      let failure: End | null = null;
      recognition.onresult = (event) => {
        if (current !== recognition) return;
        // The whole list each time: resultIndex is only the first result that changed, and the ones before it still stand.
        const parts: string[] = [];
        let interim = false;
        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          parts.push(result[0].transcript);
          if (!result.isFinal) interim = true;
        }
        const text = joinResults(parts, /Android/i.test(globalThis.navigator?.userAgent ?? ""));
        if (text) for (const listener of transcriptListeners) listener({ partial: interim, text });
      };
      recognition.onerror = ({ error }) => {
        if (error === "no-speech" || error === "aborted") return;
        failure = REFUSED.has(error)
          ? { code: 1, reason: "microphone-refused", message: t("composer.dictation.browserMic") }
          : { code: 1, reason: error };
      };
      recognition.onend = () => end(recognition, failure ?? { code: 0 });
      recognition.start();
    },
    async speechStop() {
      const recognition = current;
      if (!recognition) return;
      recognition.abort();
      // Whoever stopped it, the box that was listening is told it has ended.
      end(recognition, { code: 0 });
    },
    async speechFinish() {
      current?.stop();
    },
    onSpeechTranscript(listener) {
      transcriptListeners.add(listener);
      return () => transcriptListeners.delete(listener);
    },
    onSpeechEnd(listener) {
      endListeners.add(listener);
      return () => endListeners.delete(listener);
    },
  };
}

export const webSpeech = createWebSpeech(() => globalThis.document?.documentElement.lang || globalThis.navigator?.language || "en-US");
