// Kept apart from config.json so a pasted or exported config never carries a token; a token never follows its entry to another URL.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";

const tokensSchema = z.object({
  access: z.string().min(1),
  refresh: z.string().min(1).optional(),
  expiresAt: z.number().optional(),
  scope: z.string().optional(),
});

const recordSchema = z.object({
  url: z.string(),
  state: z.enum(["needs-sign-in", "signed-in"]),
  issuer: z.string().optional(),
  clientId: z.string().optional(),
  /** The secret stays in config.json; it is never kept here. */
  tokenAuth: z.enum(["client_secret_post", "client_secret_basic"]).optional(),
  redirectUri: z.string().optional(),
  tokenEndpoint: z.string().optional(),
  revocationEndpoint: z.string().optional(),
  tokens: tokensSchema.optional(),
});

const fileSchema = z.object({
  servers: z.record(z.string(), recordSchema).default({}),
});

export type McpOAuthTokens = z.infer<typeof tokensSchema>;
export type McpOAuthRecord = z.infer<typeof recordSchema>;
type StoreFile = z.infer<typeof fileSchema>;

/** One sign-in as this store keeps it, from anywhere else (a sign-in moved from the person's own computer); null if not. */
export function parseMcpOAuthRecord(value: unknown): McpOAuthRecord | null {
  const parsed = recordSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export class McpOAuthStore {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  get(name: string, url: string): McpOAuthRecord | undefined {
    const record = this.read().servers[name];
    return record && record.url === url ? record : undefined;
  }

  put(name: string, record: McpOAuthRecord): void {
    const data = this.read();
    data.servers[name] = recordSchema.parse(record);
    this.write(data);
  }

  delete(name: string): void {
    const data = this.read();
    if (!Object.hasOwn(data.servers, name)) return;
    delete data.servers[name];
    this.write(data);
  }

  // Read through on every call: another process may have changed the file.
  private read(): StoreFile {
    this.lost = false;
    let text: string;
    try {
      text = readFileSync(this.file, "utf8");
    } catch (error) {
      this.lost = Reflect.get(Object(error), "code") !== "ENOENT";
      return { servers: {} };
    }
    try {
      const raw: unknown = JSON.parse(text);
      const parsed = fileSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
      // One record this version cannot read must not cost every other server its sign-in.
      this.lost = true;
      const servers: StoreFile["servers"] = {};
      const saved: unknown = Reflect.get(Object(raw), "servers");
      if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        for (const [name, value] of Object.entries(saved)) {
          const record = recordSchema.safeParse(value);
          if (record.success) servers[name] = record.data;
        }
      }
      return { servers };
    } catch {
      this.lost = true;
      return { servers: {} };
    }
  }

  /** The last read left something behind that the next write would erase. */
  private lost = false;

  private write(data: StoreFile): void {
    mkdirSync(dirname(this.file), { recursive: true });
    if (this.lost) {
      try { copyFileSync(this.file, `${this.file}.unreadable`); } catch { /* nothing there to keep */ }
    }
    writeFileAtomic(this.file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }
}
