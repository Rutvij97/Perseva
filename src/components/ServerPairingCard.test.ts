import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { codeUntil, lastSeen } from "../lib/pairing-time";
import { canPairDevices, pairingBlockedReason, ServerPairingCard } from "./ServerPairingCard";

describe("pairing devices from a hosted server's settings", () => {
  it("is offered to the owner on the box and to admin sessions, never to chat-only sessions", () => {
    expect(canPairDevices({ kind: "loopback" })).toBe(true);
    expect(canPairDevices({ kind: "loopback", trust: "service" })).toBe(false);
    expect(canPairDevices({ kind: "session", id: "s", label: "Her iPad", scopes: ["admin", "client"], expiresAt: 1 })).toBe(true);
    expect(canPairDevices({ kind: "session", id: "s", label: "Staff phone", scopes: ["client"], expiresAt: 1 })).toBe(false);
    expect(canPairDevices({ kind: "unauthenticated", error: "pair" })).toBe(false);
    expect(canPairDevices(null)).toBe(false);
  });

  it("says until when a code works as a clock time, and when a device was last seen", () => {
    expect(codeUntil(new Date(2026, 10, 7, 11, 14).getTime())).toBe("Works once, until 11:14 AM");
    expect(lastSeen(1_000, 30_000)).toBe("just now");
    expect(lastSeen(0, 3 * 60_000)).toBe("3 min ago");
    expect(lastSeen(0, 5 * 3_600_000)).toBe("5 h ago");
    expect(lastSeen(0, 3 * 86_400_000)).toBe("3 d ago");
  });

  it("renders nothing until it knows who is asking", () => {
    expect(renderToStaticMarkup(createElement(ServerPairingCard))).toBe("");
  });

  it("offers every member of a Team Cloud a code for their own phone, never the admins' pairing", () => {
    const member = { kind: "session" as const, id: "s", label: "Desktop", scopes: ["client"], expiresAt: 1, team: { id: "team-acme-1", name: "Acme", role: "member" } };
    const html = renderToStaticMarkup(createElement(ServerPairingCard, { initialSession: member, team: "Acme" }));
    expect(html).toContain("Open on your phone");
    expect(html).toContain("Your phone opens Acme as you");
    expect(html).toContain("data-phone-pairing-action");
    expect(html).not.toContain("data-server-pairing-chat-only");
    expect(html).not.toContain("server-pairing-scope");
    const admin = renderToStaticMarkup(createElement(ServerPairingCard, { initialSession: { ...member, scopes: ["admin", "client"], team: { ...member.team, role: "admin" } }, team: "Acme" }));
    expect(admin).toContain("Open on your phone");
    expect(admin).not.toContain("Pair a phone or another computer");
  });

  it("explains a chat-only connection instead of showing nothing", () => {
    const chatOnly = { kind: "session" as const, id: "s", label: "Mac Studio", scopes: ["client"], expiresAt: 1 };
    expect(pairingBlockedReason(chatOnly)).toBe("chat-only");
    expect(pairingBlockedReason({ kind: "loopback" })).toBeNull();
    expect(pairingBlockedReason({ kind: "unauthenticated", error: "pair" })).toBeNull();
    const html = renderToStaticMarkup(createElement(ServerPairingCard, { initialSession: chatOnly }));
    expect(html).toContain("data-server-pairing-chat-only");
    expect(html).toContain("perseva pair");
    expect(html).not.toContain("Create pairing code");
    const admin = renderToStaticMarkup(createElement(ServerPairingCard, { initialSession: { ...chatOnly, scopes: ["admin", "client"] } }));
    expect(admin).toContain("Create pairing code");
    expect(admin).not.toContain("data-server-pairing-chat-only");
    expect(admin).toMatch(/<button[^>]*data-phone-pairing-action[^>]*>Create pairing code<\/button>/);
    expect(admin.match(/data-phone-pairing-action/g)?.length).toBe(1);
    expect(admin).toContain('data-phone-pairing="server"');
    expect(html).toContain('data-phone-pairing="server"');
    expect(html).not.toContain("data-phone-pairing-action");
  });

  it("offers no pairing code on a hosted workspace, where people sign in through the portal", () => {
    const admin = { kind: "session" as const, id: "s", label: "Hosted workspace", scopes: ["admin", "client"], expiresAt: 1 };
    const html = renderToStaticMarkup(createElement(ServerPairingCard, { initialSession: admin, initialPairingCodes: false }));
    expect(html).toContain("data-server-pairing-portal");
    expect(html).toContain("organization&#x27;s Admin");
    expect(html).not.toContain("Create pairing code");
    expect(html).not.toMatch(/pairing code from|perseva pair/);
    expect(html).toContain("Signed-in devices");
    expect(html).not.toContain("data-phone-pairing-action");
    const member = renderToStaticMarkup(createElement(ServerPairingCard, { initialSession: { ...admin, scopes: ["client"] }, initialPairingCodes: false }));
    expect(member).toContain("data-server-pairing-chat-only");
    expect(member).not.toContain("perseva pair");
  });

  it("offers an admin the chat-only choice beside the full one", () => {
    const admin = { kind: "session" as const, id: "s", label: "Mac", scopes: ["admin", "client"], expiresAt: 1 };
    const html = renderToStaticMarkup(createElement(ServerPairingCard, { initialSession: admin }));
    expect(html).toContain("Create pairing code");
    expect(html).toContain("Chat and approvals only");
  });
});
