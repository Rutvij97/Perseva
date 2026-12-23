// Copyright (c) 2026 the Perseva authors.
import type { ModelCatalog } from "../contracts.ts";

type Option = ModelCatalog["options"][number];

/** Models an endpoint lists beside its chat ones, which cannot answer a bot's turn. */
const NOT_CHAT = /(?:^|[-_/])(?:image|imagine|video|tts|speech|voice|audio|music|embed(?:ding)?s?|whisper|guard|moderation|rerank)(?:$|[-_/.\d])/i;

/**
 * The chat models an OpenAI-shaped endpoint lists for this key, so a model the provider released after this build shows
 * up without a new version. Rows this build knows keep their name and size; the endpoint's order stands. Null when the
 * list cannot be read or names nothing usable, and then the caller keeps the list it had.
 */
export async function listedChatModels(input: {
  url: string;
  apiKey: string;
  known: readonly Option[];
  /** Set on every row: a custom-access engine's picker lists only those. */
  custom?: boolean;
  fetch?: typeof fetch;
}): Promise<Option[] | null> {
  if (!input.apiKey) return null;
  try {
    const response = await (input.fetch ?? fetch)(`${input.url}/models`, {
      headers: { authorization: `Bearer ${input.apiKey}` }, redirect: "error", signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const rows = Reflect.get(Object(await response.json()), "data");
    if (!Array.isArray(rows)) return null;
    const known = new Map(input.known.map((option) => [option.id, option]));
    const options = new Map<string, Option>();
    for (const row of rows) {
      const id = typeof row?.id === "string" ? row.id.trim() : "";
      if (!id || id.length > 200 || NOT_CHAT.test(id) || options.has(id)) continue;
      options.set(id, known.get(id) ?? { id, label: id, ...(input.custom ? { custom: true } : {}) });
    }
    return options.size ? [...options.values()] : null;
  } catch {
    return null;
  }
}

/** The listed models as a catalog, on the wanted default when the endpoint still offers it. */
export function listedCatalog(options: Option[], wanted: string): ModelCatalog {
  return { default: options.some((option) => option.id === wanted) ? wanted : options[0]!.id, options };
}
