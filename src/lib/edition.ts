// Copyright (c) 2026 the Perseva authors.

import { RELEASES } from "./releases";

/** What this edition leaves switched off. A test of a part that is off switches it on
 * for itself. */
export const edition = {
  /** The phone app is downloaded from this edition's releases. Off while there are none: nothing suggests a phone. */
  phoneApp: RELEASES !== null,
  /** Updates come from this edition's releases. Off while there are none: the account menu offers no check. */
  updates: RELEASES !== null,
  /** Addresses of the project this app was forked from. Off: nothing here opens one, whatever asks. */
  upstreamLinks: false,
};
