import { describe, expect, it } from "vitest";

import { allowedScopes, createEmailSignIn, parseAllowList, signInEnabled } from "./account-signin.ts";

describe("the sign-in allow-list", () => {
  it("splits on commas, spaces and newlines and ignores case", () => {
    expect(parseAllowList(" Her@Example.test, @Agentada.test\nstaff@example.test ")).toEqual(["her@example.test", "@agentada.test", "staff@example.test"]);
    expect(parseAllowList(undefined)).toEqual([]);
  });

  it("maps addresses and @domains to scopes, and never matches a look-alike domain", () => {
    const list = { admins: ["her@example.test", "@agentada.test"], members: ["staff@example.test", "@partner.test"] };
    expect(allowedScopes("HER@example.test", list)).toEqual(["admin", "client"]);
    expect(allowedScopes("anyone@agentada.test", list)).toEqual(["admin", "client"]);
    expect(allowedScopes("staff@example.test", list)).toEqual(["client"]);
    expect(allowedScopes("x@partner.test", list)).toEqual(["client"]);
    expect(allowedScopes("x@evilagentada.test", list)).toBeNull();
    expect(allowedScopes("x@agentada.test.evil", list)).toBeNull();
    expect(allowedScopes("@agentada.test", list)).toBeNull();
    expect(allowedScopes("stranger@example.test", list)).toBeNull();
    expect(signInEnabled(list)).toBe(true);
    expect(signInEnabled({ admins: [], members: [] })).toBe(false);
  });
});

describe("a server with no mail server of its own", () => {
  it("is off with an empty allow-list, and with one says what to set instead of sending anything", async () => {
    expect(createEmailSignIn({ allow: () => ({ admins: [], members: [] }) }).enabled()).toBe(false);
    const signIn = createEmailSignIn({ allow: { admins: ["a@b.test"], members: [] }, env: {} });
    expect(signIn.enabled()).toBe(true);
    expect(await signIn.start("not an email")).toMatchObject({ ok: false, status: 400 });
    expect(await signIn.start("nobody@b.test")).toMatchObject({ ok: false, status: 403 });
    const refused = await signIn.start("a@b.test");
    expect(refused).toMatchObject({ ok: false, status: 502 });
    expect(refused.ok ? "" : refused.error).toContain("PSV_SIGNIN_SMTP_URL");
    expect(await signIn.verify("a@b.test", "12345678")).toMatchObject({ ok: false, status: 403 });
  });
});
