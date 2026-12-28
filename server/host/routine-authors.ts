// Which routines the owner wrote and nobody else has changed since: a run of one counts as the owner's own work where
// the server decides whose turn may use a lent computer (server/cloud-lending.ts).
import { existsSync } from "node:fs";

import { createCloudRoutineAuthors } from "../cloud-lending.ts";
import type { LoopbackTrust, RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";

export interface RoutineAuthorsDeps {
  file: string;
  loopbackTrust: LoopbackTrust;
  sharedMembership(): boolean;
  /** Someone other than the owner holds a session here. */
  otherPeople(): boolean;
  routines(): readonly Routine[];
  ownerOrAdmin(auth: RequestAuth): boolean;
}

export function createRoutineAuthors(deps: RoutineAuthorsDeps) {
  const recordsExisted = existsSync(deps.file);
  const authors = createCloudRoutineAuthors(deps.file);
  /** One owner exists only where one person uses this server: never where sign-in lets several people in, and never
   * where a request from this machine is a service, not the owner. */
  const singleOwner = () => !deps.sharedMembership() && deps.loopbackTrust !== "service";

  return {
    authored: authors.authored,
    record: (routine: Routine) => authors.record(routine.id, routine),
    remove: (id: string) => authors.remove(id),
    /** Anyone else's edit makes the routine no longer the owner's; the owner's keeps or renews it. */
    edited(auth: RequestAuth, routine: Routine, ownersAgain: boolean): void {
      if (!deps.ownerOrAdmin(auth)) authors.forget(routine.id);
      else if (ownersAgain) authors.record(routine.id, routine);
    },
    /** Routines written before records were kept can only be the owner's on a single-person server: record them once.
     * The record is kept even with nothing to adopt, so a routine added later is never adopted by a later start. */
    adopt(): number {
      if (recordsExisted || !singleOwner() || deps.otherPeople()) return 0;
      const routines = deps.routines();
      for (const routine of routines) authors.record(routine.id, routine);
      authors.persist();
      return routines.length;
    },
  };
}
