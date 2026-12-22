// `browserEngine` in config.json.
import { z } from "zod";

import { browserEgressConfigSchema, type BrowserEgressConfig } from "./egress/policy.ts";

const CDP_PORT = /^[0-9]{1,5}$/;
const CDP_URL = /^(https?|wss?):\/\/\S+$/i;

/** agent-browser's `--cdp` takes a bare port or an http(s)/ws(s) DevTools URL. */
export function isValidCdpTarget(value: unknown): value is string {
  if (typeof value !== "string" || value === "") return false;
  if (CDP_PORT.test(value)) {
    const port = Number(value);
    return port >= 1 && port <= 65535;
  }
  return CDP_URL.test(value);
}

export type BrowserEngineKind = "agent-browser" | "chrome";

/** `attachCdpUrl`: a running Chrome that My Chrome profiles attach to. Config only, never env: the ambient environment must not redirect a bot's browser. */
export const browserEngineConfigSchema = z.object({
  attachCdpUrl: z.string().trim().max(2048).refine((value) => value === "" || isValidCdpTarget(value),
    { message: "browserEngine.attachCdpUrl must be a CDP port (1-65535) or an http(s)/ws(s) URL" }).optional(),
  idleTimeoutMinutes: z.number().int().min(1).max(60).optional(), // an unused browser closes after this; 10 when unset, 3 on Perseva Cloud
  egress: browserEgressConfigSchema.optional(),
  /** "chrome" runs the bots' browsers on Perseva's own Chrome driver, "agent-browser" on the third party's tool.
   * Unset, it is our driver wherever a Chrome can be had for it, and the other engine elsewhere. */
  engine: z.enum(["agent-browser", "chrome"]).optional(),
});

export interface BrowserEngineConfig {
  attachCdpUrl?: string;
  idleTimeoutMinutes?: number;
  egress?: BrowserEgressConfig;
  engine?: BrowserEngineKind;
}

/** The engine that runs the bots' browsers. A choice made in Settings is kept as made. With none, it is this project's
 * own driver (since 2026-11-13: it answered seven kinds of work in fewer calls than the other), unless no Chrome can be found or fetched for it here (`ownCanRun` false): then the other engine, which
 * brings its own browser, so that a bot is never left without one. */
export function browserEngineKind(cfg: { browserEngine?: BrowserEngineConfig }, ownCanRun = true): BrowserEngineKind {
  return cfg.browserEngine?.engine ?? (ownCanRun ? "chrome" : "agent-browser");
}
