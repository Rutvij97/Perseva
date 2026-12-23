import { hostname } from "node:os";

const plain = (value: string) => value.replace(/[\s"]+/gu, " ").trim().slice(0, 80);

function address(raw: string | undefined): string | null {
  try {
    const url = new URL(raw?.trim() ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

/** Which running Perseva a bot is inside and where the person looks at it, so work on the app itself is checked on that
 * address and not on a second copy the bot starts. The same text for every turn of one server process. */
export function runsHerePrompt(env: NodeJS.ProcessEnv = process.env, host: string = hostname()): string {
  const name = plain(env.OMB_ENVIRONMENT_LABEL || env.OMB_SERVER_NAME || host) || "this machine";
  const port = Number(env.OMB_PORT) || 8799;
  const desktop = env.OMB_DESKTOP_PARENT === "1";
  const open = address(env.OMB_PUBLIC_URL);
  const place = desktop ? `the Perseva app on the person's computer "${name}"` : `the Perseva server "${name}"`;
  const seen = open ? `The person opens it at ${open}.` : desktop ? "The person sees it in the app's own window." : `It has no public address; on its own machine it answers at http://127.0.0.1:${port}.`;
  return ` You are running inside ${place}. ${seen} That running Perseva is the one the person is looking at. Do not stop or restart it, and leave port ${port} alone. A program or server you start yourself has its own address: when you report that something works, name the address you checked, and do not present it as what the person sees.`;
}
