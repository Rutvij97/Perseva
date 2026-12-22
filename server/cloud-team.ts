// A Team Cloud: one Cloud machine several people use (docs/team-cloud.md). The Admin signs each person's pairing with a
// `member` claim; this file is what that claim becomes here: the session's scopes, a session that ends within the hour,
// and the lines the server says. The role words on the wire are the Admin's (`owner`, `admin`, `member`); the app shows
// Super admin, Admin and User.

export type TeamRole = "owner" | "admin" | "member";
export const TEAM_ROLES: readonly TeamRole[] = ["owner", "admin", "member"];

export interface CloudTeam {
  id: string;
  name: string;
  /** The team's default language from the Admin (OMB_CLOUD_TEAM_LANGUAGE), used while this server sets none. */
  language?: string;
}
