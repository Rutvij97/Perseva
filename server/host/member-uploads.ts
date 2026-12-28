// Who uploaded a file to attachments/: the file's uploader alone may discard it before it is sent.
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";

const MAX_RECENT = 1_000;

export function createUploadOwners() {
  const recent = new Map<string, string>();
  return {
    note(uploader: string, name: string): void {
      recent.delete(name);
      recent.set(name, uploader);
      if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value!);
    },
    owns(uploader: string, name: string): boolean {
      return recent.get(name) === uploader;
    },
    /** Whether someone else holds the name. Nothing is taken by asking. */
    heldByAnother(uploader: string, name: string): boolean {
      return recent.has(name) && recent.get(name) !== uploader;
    },
    /** Takes a name nobody holds yet, and says whether it is this uploader's: a name someone else holds is never taken over. */
    claim(uploader: string, name: string): boolean {
      if (!recent.has(name)) this.note(uploader, name);
      return recent.get(name) === uploader;
    },
  };
}

/** The thread routes' `uploads` (server/routes/threads.ts): a session's uploader is its person, anything else "local". */
export function uploadsFor(owners: ReturnType<typeof createUploadOwners>) {
  const uploaderOf = (auth: RequestAuth) => auth.kind === "session" ? personKey(auth.session) : "local";
  return {
    note: (auth: RequestAuth, name: string) => owners.note(uploaderOf(auth), name),
    owns: (auth: RequestAuth, name: string) => owners.owns(uploaderOf(auth), name),
    claim: (auth: RequestAuth, name: string) => owners.claim(uploaderOf(auth), name),
    heldByAnother: (auth: RequestAuth, name: string) => owners.heldByAnother(uploaderOf(auth), name),
  };
}
