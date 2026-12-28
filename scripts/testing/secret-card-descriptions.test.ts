import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CREDENTIAL_TARGETS, type CredentialTargetId } from "../../shared/credential-request.ts";
import { DATA_DIR, loadConfig } from "../../server/config.ts";
import { createSecretCards } from "../../server/host/secret-cards.ts";
import { Store } from "../../server/store.ts";
import { VaultStore } from "../../server/vault-store.ts";
import { SecretRequestCard } from "../../src/components/SecretRequestCard";
import type { Message } from "../../src/state/store";

vi.mock("@/state/store", () => ({ api: vi.fn(), useStore: () => ({ dispatch: vi.fn() }) }));

beforeEach(() => vi.stubGlobal("window", {}));
afterEach(() => vi.unstubAllGlobals());

async function producedCard(target: CredentialTargetId, reason: string): Promise<Message> {
  const store = new Store(() => ({ instanceId: "fixture", model: "fixture-model" }));
  const bot = store.createBot({ name: "Scout" });
  const cards = createSecretCards({
    store,
    cfg: loadConfig(),
    botLogins: { credentialConfig: (config) => ({ ...config, onePassword: { connected: false } }), linkedSecret: async () => null },
    vaultStore: new VaultStore({ dataDir: DATA_DIR }),
    connectorThread: () => ({ bot, group: undefined }),
    answerCardNode: () => false,
    dataDir: DATA_DIR,
    providerKeysRefused: false,
    layerFolder: () => DATA_DIR,
    turnVm: () => undefined,
  });
  const response = await cards.requestCredential(bot, bot.threadId, { credentialId: target, reason });
  expect(response.status).toBe(201);
  return store.messagesFor(bot.threadId).find((message) => message.id === response.body.messageId)! as Message;
}

const render = (message: Message) => renderToStaticMarkup(createElement(SecretRequestCard, { botId: "bot-1", threadId: "thread-1", message }));
const escapedText = (text: string) => renderToStaticMarkup(createElement("span", null, text)).slice(6, -7);

const describedTargets = ["greenferenceApiKey", "modelgoApiKey", "geminiTtsKey"] as const;

describe("credential descriptions from the real producer to the renderer", () => {
  it.each(Object.keys(CREDENTIAL_TARGETS) as CredentialTargetId[])("preserves the complete description for %s", async (target) => {
    const reason = "For today's report <draft>.";
    const message = await producedCard(target, reason);
    const description = `${CREDENTIAL_TARGETS[target].description} ${reason} Scout can use it but never read it back.`;
    expect(message.secret!.description).toBe(description);
    const html = render(message);
    expect(html).toContain(escapedText(description));
    expect(html).toBe(render({ ...message, secret: { ...message.secret!, descriptionParts: undefined } }));
  });

  it.each(describedTargets)("shows what the server sent verbatim for %s", async (target) => {
    const message = await producedCard(target, "For the requested report.");
    message.secret!.description += " Additional server context.";
    message.secret!.label += " supplied label";
    message.secret!.placeholder += " supplied placeholder";
    const html = render(message);
    expect(html).toContain(escapedText(message.secret!.description));
    expect(html).toContain(`aria-label="${message.secret!.label}"`);
    expect(html).toContain(`placeholder="${message.secret!.placeholder}"`);
  });

  it.each(describedTargets)("keeps the raw description of an older %s card", async (target) => {
    const message = await producedCard(target, "For the requested report.");
    delete message.secret!.descriptionParts;
    expect(render(message)).toContain(escapedText(message.secret!.description));
  });
});
