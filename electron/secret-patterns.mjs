// One table of credential shapes for every place that masks them: the server and the app (shared/redact.ts) and the
// desktop's diagnostics. Plain ESM so the desktop's main process loads it without a build step.
// High precision on purpose: a generic "long hex/base64" heuristic would rewrite real code in a transcript, so only
// shapes that are unmistakably credentials are here.
import { earlierForms } from "./earlier-names.mjs";

const OWN = ["psv", ...earlierForms("psv")];

/** Regular-expression sources, to be compiled with the flags each caller needs. */
export const CREDENTIAL_TOKEN_SOURCES = [
  `\\b(?:${OWN.map((own) => `${own.slice(0, 2)}[dg]`).join("|")})_[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])`, // desktop device and model-only credentials
  String.raw`\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{16,}`, // anthropic / openai
  String.raw`\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}`, // stripe secret and restricted keys
  String.raw`\bxai-[A-Za-z0-9_-]{20,}`, // xai (grok)
  String.raw`\bgsk_[A-Za-z0-9]{40,}`, // groq
  String.raw`\bcsk-[A-Za-z0-9]{32,}`, // cerebras
  String.raw`\bLLM\|\d{6,}\|[A-Za-z0-9_-]{16,}`, // meta model api
  String.raw`\bhf_[A-Za-z0-9]{30,}`, // hugging face
  String.raw`\bpypi-AgE[A-Za-z0-9_-]{82,}`, // pypi and testpypi api tokens (macaroons)
  String.raw`\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}`, // github classic
  String.raw`\bgithub_pat_[A-Za-z0-9_]{20,}`, // github fine-grained
  String.raw`\bgl(?:pat|dt|rtr?)-[A-Za-z0-9_-]{20,}(?:\.[A-Za-z0-9_-]+)*`, // gitlab personal, deploy and runner tokens (routable ones carry .-parts)
  String.raw`\bxox[abposr]-[A-Za-z0-9-]{20,}`, // slack
  String.raw`\bxapp-\d-[A-Za-z0-9-]{20,}`, // slack app-level (socket mode) tokens
  String.raw`\b(?:AKIA|ASIA)[0-9A-Z]{16}\b`, // aws access key id, long-term (AKIA) or temporary STS (ASIA)
  String.raw`\bAIza[0-9A-Za-z_-]{30,}`, // google api key
  String.raw`\bnpm_[A-Za-z0-9]{20,}`, // npm
  String.raw`\bwhsec_[A-Za-z0-9_-]{20,}`, // webhook secrets, alone or in an automation's address
  String.raw`\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])`, // sendgrid api keys
  String.raw`\bbak_[A-Za-z0-9_-]{20,}`, // Bot API keys
  String.raw`\bak_[A-Za-z0-9_-]{16,}`, // composio api keys
  `\\b(?:${OWN.join("|")})_(?:sess|pair|tick|install|xd|ai|decide)_[A-Za-z0-9._-]{20,}`, // Perseva's own session, pairing, ticket, installation and service credentials
];
