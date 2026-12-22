// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { savedKeyGoesTo } from "./credential-env.ts";

describe("where a key saved for a provider may go", () => {
  const PROVIDER = "https://api.mistral.ai/v1";

  it("goes to the provider's own address and to this computer itself", () => {
    expect(savedKeyGoesTo(PROVIDER, PROVIDER)).toBe(true);
    for (const own of ["http://127.0.0.1:8080/v1", "http://localhost:11434/v1", "http://[::1]:9000/v1"]) expect(savedKeyGoesTo(own, PROVIDER), own).toBe(true);
  });

  it("goes to no other address, however like the provider's it looks", () => {
    for (const other of ["https://api.mistral.ai.example.com/v1", "https://proxy.example.com/v1", "http://192.168.1.20:8080/v1", "https://api.mistral.ai/v2", "not an address", ""]) {
      expect(savedKeyGoesTo(other, PROVIDER), other).toBe(false);
    }
  });
});
