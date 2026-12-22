// Copyright (c) 2026 the Perseva authors.
import { releaseSource } from "../../shared/release-source";

/** Where this build's releases are published, fixed when the app is built; null while the project names nowhere, and
 * then the app offers no update, no download and no phone app. */
export const RELEASES = releaseSource(typeof __RELEASE_REPOSITORY__ === "string" ? __RELEASE_REPOSITORY__ : "");
