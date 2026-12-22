// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { clientInviteMailto } from "./client-invite-mail";

const LINK = "https://desk.example.test/hooks/portal#t=abc_DEF-123";
const words = { subject: "A page for you & your team", body: `Hello,\n\nOpen this link once: ${LINK}\n\nIt works for seven days.` };

describe("the email draft for a client's invitation", () => {
  it("is addressed to the one client and carries the link whole, with line breaks a mail app reads", () => {
    const url = clientInviteMailto(" ana+march@client.test ", words)!;
    expect(url.startsWith("mailto:ana%2Bmarch@client.test?subject=")).toBe(true);
    const parsed = new URL(url);
    expect(decodeURIComponent(parsed.pathname)).toBe("ana+march@client.test");
    expect(parsed.searchParams.get("subject")).toBe(words.subject);
    expect(parsed.searchParams.get("body")).toBe(words.body.replace(/\n/g, "\r\n"));
    expect([...parsed.searchParams.keys()]).toEqual(["subject", "body"]);
    expect(url).not.toContain("+");
    // What the desktop app requires of a draft before it opens one: one address, and only a subject and a body.
    expect(decodeURIComponent(parsed.pathname)).toMatch(/^[^\s@,;]+@[^\s@,;]+$/);
  });

  it("is not made for anything but one plain address", () => {
    for (const wrong of ["", "ana", "ana@client.test, eve@else.test", "ana@client.test?cc=eve@else.test", "Ana <ana@client.test>", "ana@client.test\ncc: eve@else.test", "a b@client.test"]) {
      expect(clientInviteMailto(wrong, words), wrong).toBeNull();
    }
  });

  it("cannot be turned into a second recipient or a field by what the words say", () => {
    const url = clientInviteMailto("ana@client.test", { subject: "Hi&cc=eve@else.test", body: "x&bcc=eve@else.test\r\nattach=/etc/passwd" })!;
    expect([...new URL(url).searchParams.keys()]).toEqual(["subject", "body"]);
  });
});
