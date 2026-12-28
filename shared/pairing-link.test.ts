import { describe, expect, it } from "vitest";

import { phonePairingLink } from "./pairing-link";

const token = `psv_pair_${"a".repeat(43)}`;

describe("phonePairingLink", () => {
  it("carries the server's address, the one-time credential and its name", () => {
    const link = phonePairingLink({ address: "https://perseva.example.com", token, name: "Studio Mac" });
    expect(link).toBe(`perseva://pair?address=https%3A%2F%2Fperseva.example.com&token=${token}&name=Studio%20Mac`);
  });

  it("writes a space as %20, never +, so a phone shows the name it was given", () => {
    const link = phonePairingLink({ address: "https://perseva.example.com", token, name: "  Ada's Mac  " })!;
    expect(link).toContain("name=Ada's%20Mac");
    expect(link).not.toContain("+");
  });

  it("leaves a blank name out", () => {
    expect(phonePairingLink({ address: "http://192.168.1.20:8799", token, name: " " })).toBe(`perseva://pair?address=http%3A%2F%2F192.168.1.20%3A8799&token=${token}`);
  });

  it("refuses a credential of the wrong shape", () => {
    expect(phonePairingLink({ address: "https://perseva.example.com", token: "123456" })).toBeNull();
    expect(phonePairingLink({ address: "https://perseva.example.com", token: `${token}x` })).toBeNull();
  });

  it("refuses anything but a bare origin: no scheme, credentials, a path, a query or a fragment", () => {
    for (const address of ["perseva.example.com", "https://user:pw@perseva.example.com", "https://perseva.example.com/app", "https://perseva.example.com/?a=1", "https://perseva.example.com/#x", "ftp://perseva.example.com"]) {
      expect(phonePairingLink({ address, token }), address).toBeNull();
    }
  });
});
