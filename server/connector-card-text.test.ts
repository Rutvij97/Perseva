import { describe, expect, it } from "vitest";

import { connectorCardDescription, connectorCardText, signInCardText } from "./connector-card-text.ts";

describe("connectorCardText", () => {
  it("names the app the bot is waiting on", () => {
    expect(connectorCardText("GitHub")).toBe("Connect GitHub to continue.");
  });

  it("names the account for a second-account card", () => {
    expect(connectorCardText("Gmail", "work")).toBe("Connect Gmail as “work” to continue.");
  });

  it("collapses stray whitespace and never prints an empty name", () => {
    expect(connectorCardText("  Google \n Calendar ", "  ")).toBe("Connect Google Calendar to continue.");
    expect(connectorCardText("   ")).toBe("Connect this app to continue.");
  });

  it("says what the bot waits for on a connect or sign-in card", () => {
    expect(connectorCardDescription("Notion", undefined, undefined)).toBe("Connect Notion so the bot can continue");
    expect(signInCardText("Biber", "github.com")).toBe("Biber needs you to sign in to github.com. Open this conversation in Perseva to sign in, then press Done.");
  });
});
