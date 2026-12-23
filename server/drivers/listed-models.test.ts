import { describe, expect, it, vi } from "vitest";

import { listedCatalog, listedChatModels } from "./listed-models.ts";

const known = [{ id: "grok-4.7", label: "Grok 4.7", contextWindow: 500_000 }, { id: "grok-4", label: "Grok 4" }];
const answering = (body: unknown, ok = true) =>
  vi.fn(async () => ({ ok, json: async () => body }) as Response) as unknown as typeof fetch;

describe("the models a provider lists for a key", () => {
  it("shows a model released after this build, keeps what is known about the rest, and leaves out non-chat models", async () => {
    const fetchMock = answering({ data: [
      { id: "grok-5" }, { id: "grok-4.7" }, { id: "grok-imagine-2" }, { id: "grok-2-image-1212" }, { id: "grok-5" },
      { id: "text-embedding-4" }, { id: "" }, { name: "no id" }, null,
    ] });
    const options = await listedChatModels({ url: "https://api.example/v1", apiKey: "k", known, fetch: fetchMock });
    expect(options).toEqual([{ id: "grok-5", label: "grok-5" }, known[0]]);
    expect(fetchMock).toHaveBeenCalledWith("https://api.example/v1/models", expect.objectContaining({ headers: { authorization: "Bearer k" }, redirect: "error" }));
  });

  it("flags every new row for an engine whose picker lists only custom models", async () => {
    const options = await listedChatModels({ url: "https://api.example/v1", apiKey: "k", known: [], custom: true, fetch: answering({ data: [{ id: "MiniMax-M4" }] }) });
    expect(options).toEqual([{ id: "MiniMax-M4", label: "MiniMax-M4", custom: true }]);
  });

  it("gives nothing, so the caller keeps its list, without a key or when the list cannot be read", async () => {
    const never = answering({ data: [{ id: "x" }] });
    expect(await listedChatModels({ url: "https://api.example/v1", apiKey: "", known, fetch: never })).toBeNull();
    expect(never).not.toHaveBeenCalled();
    expect(await listedChatModels({ url: "u", apiKey: "k", known, fetch: answering({}, false) })).toBeNull();
    expect(await listedChatModels({ url: "u", apiKey: "k", known, fetch: answering({ data: "no" }) })).toBeNull();
    expect(await listedChatModels({ url: "u", apiKey: "k", known, fetch: answering({ data: [{ id: "tts-1" }] }) })).toBeNull();
    expect(await listedChatModels({ url: "u", apiKey: "k", known, fetch: vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch })).toBeNull();
  });

  it("keeps the wanted default while the endpoint offers it", () => {
    expect(listedCatalog(known, "grok-4").default).toBe("grok-4");
    expect(listedCatalog(known, "gone").default).toBe("grok-4.7");
  });
});
