import { describe, expect, it } from "vitest";

import { returnFor, setPhoneReturn, takePhoneReturn } from "./phone-return";

describe("where Back goes from a chat on a phone", () => {
  it("is the page the chat was opened from: a project or the calendar, and nowhere for any other change of page", () => {
    expect(returnFor("projects", "chat")).toBe("projects");
    expect(returnFor("routines", "chat")).toBe("calendar");
    expect(returnFor("chat", "chat")).toBeNull();
    expect(returnFor("projects", "routines")).toBeNull();
    expect(returnFor("team", "chat")).toBeNull();
  });

  it("is read once, so the Back after it is the ordinary one", () => {
    setPhoneReturn("inbox");
    expect(takePhoneReturn()).toBe("inbox");
    expect(takePhoneReturn()).toBeNull();
    setPhoneReturn("projects");
    setPhoneReturn(null);
    expect(takePhoneReturn()).toBeNull();
  });
});
