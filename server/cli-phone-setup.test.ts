import { describe, expect, it } from "vitest";

import type { CliOptions } from "./cli.ts";
import { normalizePhoneOrigin, phonePairingInstructions, runPhoneSetup } from "./cli-phone-setup.ts";
import type { SetupIo } from "./cli-prompts.ts";

const OPTIONS = { port: 8799 } as unknown as CliOptions;

/** Answers the prompts in order and keeps what was shown; a prompt with no answer left fails the test. */
function scripted(answers: Array<number | string | boolean>) {
  const lines: string[] = [], asked: string[] = [];
  const next = <T>(kind: string, question: string): T => {
    asked.push(question);
    if (!answers.length) throw new Error(`no answer left for the ${kind}: ${question}`);
    return answers.shift() as T;
  };
  const io: SetupIo = {
    log: (line) => void lines.push(line),
    ask: async (question) => next<string>("question", question),
    secret: async (question) => next<string>("secret", question),
    choose: async (question) => next<number>("choice", question),
    confirm: async (question) => next<boolean>("confirmation", question),
  };
  return { io, lines, asked, left: answers };
}

describe("an address a phone may be sent to", () => {
  it("is a plain https origin", () => {
    expect(normalizePhoneOrigin(" https://Perseva.Example.com/ ")).toBe("https://perseva.example.com");
    expect(normalizePhoneOrigin("https://perseva.example.com:8443")).toBe("https://perseva.example.com:8443");
  });

  it.each([
    "http://perseva.example.com", "perseva.example.com", "https://perseva.example.com/pair", "https://perseva.example.com/?code=abc",
    "https://perseva.example.com/#code=abc", "https://me:secret@perseva.example.com", "https://localhost", "https://app.localhost",
    "https://127.0.0.1", "https://0.0.0.0", "https://[::1]", "https://[::]", "https://perseva.example.com\\pair", "https://per seva.example.com",
  ])("never %s", (address) => {
    expect(normalizePhoneOrigin(address)).toBeNull();
  });
});

describe("choosing how a phone reaches this computer", () => {
  it("changes nothing when the person skips", async () => {
    const run = scripted([0]);
    expect(await runPhoneSetup(OPTIONS, run.io)).toEqual({ options: OPTIONS });
    expect(run.asked).toEqual(["Use Perseva on your phone?"]);
  });

  it("uses Tailscale that is already chosen, without asking for a route", async () => {
    const run = scripted([1]);
    const result = await runPhoneSetup({ ...OPTIONS, tailscale: true }, run.io);
    expect(result).toEqual({ options: { ...OPTIONS, tailscale: true, client: true, pair: true }, phone: "ios" });
    expect(run.asked).toHaveLength(1);
  });

  it("uses the HTTPS address already configured, as its origin", async () => {
    const run = scripted([2]);
    const result = await runPhoneSetup({ ...OPTIONS, publicUrl: "https://perseva.example.com/" }, run.io);
    expect(result).toEqual({ options: { ...OPTIONS, publicUrl: "https://perseva.example.com", client: true, pair: true }, phone: "android" });
  });

  it("serves the tailnet only after the person allows it", async () => {
    const refused = scripted([1, 0, false, 3]);
    expect(await runPhoneSetup(OPTIONS, refused.io)).toEqual({ options: OPTIONS });
    const allowed = scripted([1, 0, true]);
    expect(await runPhoneSetup({ ...OPTIONS, publicUrl: "http://192.168.1.20:8799" }, allowed.io)).toEqual({
      options: { ...OPTIONS, publicUrl: undefined, tailscale: true, client: true, pair: true }, phone: "ios",
    });
  });

  it("goes back to the route choice after an address that is not a usable origin, and saves only one that is", async () => {
    const run = scripted([2, 1, "https://localhost", 1, "https://perseva.example.com/pair#code=abc", 1, "https://perseva.example.com"]);
    const result = await runPhoneSetup(OPTIONS, run.io);
    expect(result).toEqual({ options: { ...OPTIONS, publicUrl: "https://perseva.example.com", tailscale: false, client: true, pair: true }, phone: "android" });
    expect(run.lines.filter((line) => line.includes("The address was not saved"))).toHaveLength(2);
    expect(run.left).toEqual([]);
  });

  it("goes back from the route to the phone choice", async () => {
    const run = scripted([1, 2, 0]);
    expect(await runPhoneSetup(OPTIONS, run.io)).toEqual({ options: OPTIONS });
    expect(run.asked.filter((question) => question === "Use Perseva on your phone?")).toHaveLength(2);
  });

  it("offers no managed address and no account sign-in", async () => {
    const run = scripted([1, 3]);
    let routes: readonly string[] = [];
    const io: SetupIo = { ...run.io, choose: async (question, options) => { if (question.startsWith("How should")) routes = options; return run.io.choose(question, options); } };
    await runPhoneSetup(OPTIONS, io);
    expect(routes).toEqual(["Existing Tailscale — only your tailnet", "Existing HTTPS address — advanced", "Back to phone choice", "Skip for now"]);
  });
});

describe("what the person is told after the code is shown", () => {
  it("shows no way in until the HTTPS connection is verified", () => {
    for (const input of [{ origin: "https://perseva.example.com", ready: false }, { origin: null, ready: true }, { origin: "http://192.168.1.20:8799", ready: true }]) {
      const lines = phonePairingInstructions("ios", input);
      expect(lines.join("\n")).toContain("Phone access is not ready yet");
      expect(lines.join("\n")).not.toContain("/pair");
    }
  });

  it("names the page to open and how long the code lasts, for each phone", () => {
    const ios = phonePairingInstructions("ios", { origin: "https://perseva.example.com/", ready: true }).join("\n");
    const android = phonePairingInstructions("android", { origin: "https://perseva.example.com", ready: true }).join("\n");
    expect(ios).toContain("scan the QR with Camera");
    expect(android).toContain("open the Perseva app and scan the QR");
    for (const text of [ios, android]) {
      expect(text).toContain("Or open https://perseva.example.com/pair on your phone and enter the code.");
      expect(text).toContain("expires after ten minutes");
    }
  });
});
