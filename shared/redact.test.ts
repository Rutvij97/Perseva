import { describe, expect, it } from "vitest";
import { holdsCredential, partialSecretStart, redactSecretsInText } from "./redact.ts";

describe("a secret-shaped name's value", () => {
  it("is hidden however long the name before the secret word is", () => {
    const long = `${"SERVICE_".repeat(12)}TOKEN`;
    expect(long.length).toBeGreaterThan(64);
    for (const name of ["TOKEN", "MY_API_KEY", "db-password", long, `${"A".repeat(200)}_SECRET`]) {
      const shown = redactSecretsInText(`${name}=abcdefgh12345678`);
      expect(shown, name).not.toContain("abcdefgh12345678");
      expect(shown.startsWith(`${name}=`), name).toBe(true);
    }
  });

  it("leaves a word that only contains a secret word, and prose after a colon", () => {
    expect(redactSecretsInText("mytokenizer=abcdefgh12345678")).toBe("mytokenizer=abcdefgh12345678");
    expect(redactSecretsInText("password: leave blank to keep it")).toBe("password: leave blank to keep it");
  });

  it("hides a value assigned to a name ending in key, and a password inside an address", () => {
    expect(redactSecretsInText("XAI_KEY=abc")).not.toContain("=abc");
    expect(redactSecretsInText("my-keys=abc123")).toMatch(/^my-keys=(?!abc123)/);
    expect(redactSecretsInText("SERVICE__KEY=abc123")).toMatch(/^SERVICE__KEY=(?!abc123)/);
    expect(redactSecretsInText("hotkey=ctrl+k keyboard=us")).toBe("hotkey=ctrl+k keyboard=us");
    const shown = redactSecretsInText("postgres://admin:hunter2secret@db.internal/app");
    expect(shown).not.toContain("hunter2secret");
    expect(shown).toContain("postgres://admin:");
    expect(shown).toContain("@db.internal/app");
  });

  it("masks a private key block and a signed token, and leaves an opening line with no closing one", () => {
    const pem = "before\n-----BEGIN RSA PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END RSA PRIVATE KEY-----\nafter";
    const shown = redactSecretsInText(pem);
    expect(shown).not.toContain("MIIEvQIBADANBgkqhkiG9w0BAQEFAASC");
    expect(shown).toMatch(/^before\n-----BEGIN RSA PRIVATE KEY-----\n«redacted \d+ chars»\n-----END RSA PRIVATE KEY-----\nafter$/);
    expect(redactSecretsInText("-----BEGIN PRIVATE KEY-----\nnot closed")).toBe("-----BEGIN PRIVATE KEY-----\nnot closed");
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
    for (const before of ["token is ", "id-", "name.", "x=", "eyJshort-"]) {
      expect(redactSecretsInText(`${before}${jwt}.`), before).not.toContain("dozjgNryP4J3");
      expect(holdsCredential(`${before}${jwt}`), before).toBe(true);
    }
    expect(redactSecretsInText("abceyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0.dozjgNryP4J3jVmN")).toContain("dozjgNryP4J3");
    expect(holdsCredential("version.number.three")).toBe(false);
  });

  it("answers at once for long runs of name, scheme or value characters with no secret in them", () => {
    for (const text of [`${"a-".repeat(200_000)}=x`, "a_".repeat(200_000), "a.".repeat(200_000), `${"token ".repeat(60_000)}`, `${"x".repeat(400_000)}`, `://${"a:".repeat(100_000)}`,
      "eyJabcdefgh-".repeat(40_000), "eyJabcdefgh.".repeat(40_000), "eyJ".repeat(130_000), "-----BEGIN PRIVATE KEY-----\n".repeat(20_000), "Bearer ".repeat(60_000), "_key".repeat(100_000)]) {
      const started = Date.now();
      redactSecretsInText(text);
      expect(Date.now() - started, text.slice(0, 12)).toBeLessThan(1_500);
    }
  });
});

describe("one table of credential shapes", () => {
  it("masks Perseva's own credentials and connected-app keys, under the short name now or an earlier one", async () => {
    const { earlierForms } = await import("./earlier-names.ts");
    const body = "A".repeat(43);
    for (const own of ["psv", ...earlierForms("psv")]) {
      for (const secret of [`${own}_sess_${body}`, `${own}_install_${"b".repeat(22)}.${body}`, `${own.slice(0, 2)}d_${body}`]) {
        expect(redactSecretsInText(`token ${secret} end`), secret).not.toContain(body);
      }
    }
    expect(redactSecretsInText("key ak_abcdefghijklmnop1234 end")).not.toContain("abcdefghijklmnop1234");
    expect(redactSecretsInText("const psv_sess_cookie = read();")).toBe("const psv_sess_cookie = read();");
  });
});

describe("a held value that has only partly arrived", () => {
  it("is found at the end of the text, by its longest beginning", () => {
    const forms = ["correct horse battery staple", "horse radish"];
    expect(partialSecretStart("it is correct horse batt", forms)).toBe("it is ".length);
    expect(partialSecretStart("a horse", forms)).toBe("a ".length);
    // One letter is already a beginning; the whole value is not a partial one; text with neither is left whole.
    expect(partialSecretStart("magic", forms)).toBe("magi".length);
    expect(partialSecretStart("say horse radish!", forms)).toBe("say horse radish!".length);
    expect(partialSecretStart("nothing held here.", forms)).toBe("nothing held here.".length);
    expect(partialSecretStart("", forms)).toBe(0);
  });
});
