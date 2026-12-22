// Where a project's folders are, worked out from a path alone, for the code that mounts and launches (the bot box, the
// engine drivers) and must not load the projects' records to do it.
import { join, relative, sep } from "node:path";

const ID = /^[A-Za-z0-9_-]{8,64}$/;
export const workProjectsRoot = (dataDir: string): string => join(dataDir, "work-projects");

/** For a conversation's own folder inside a project (`work-projects/<project>/conversations/<one>`, or anything under
 * it), the project's shared folder of files. Null for every other path. A project conversation's engine starts in the
 * first, which only that conversation writes, and is given the second beside it: nothing a teammate wrote is ever in
 * an engine's launch folder, where engines look for settings, tool servers and instruction files. */
export function workProjectFilesFor(cwd: string, dataDir: string): string | null {
  const [project, kind, one] = relative(workProjectsRoot(dataDir), cwd).split(sep);
  if (!project || !one || kind !== "conversations" || !ID.test(project) || !ID.test(one)) return null;
  return join(workProjectsRoot(dataDir), project, "files");
}

/** For Claude Code: a project's shared files as an added folder, one to work in and never one to take settings from. */
export function projectFilesArgs(cwd: string | undefined, dataDir: string): string[] {
  const files = cwd ? workProjectFilesFor(cwd, dataDir) : null;
  return files ? ["--add-dir", files] : [];
}
