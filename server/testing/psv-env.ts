// A shell exporting PSV_* / PERSEVA_* leaks them into every child and import-time env snapshot.

const AMBIENT_PREFIXES = ["PSV_", "PERSEVA_"] as const;

export function isAmbientPsvKey(key: string): boolean {
  return AMBIENT_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function stripPsvEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (!isAmbientPsvKey(key)) clean[key] = value;
  }
  return clean;
}

export function childEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { ...stripPsvEnv(process.env), ...overrides };
}
