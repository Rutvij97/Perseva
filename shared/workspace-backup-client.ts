// Exact app-owned browser state that belongs in an encrypted full backup.
// Never include cookies, authentication tokens, connection caches or unknown keys.
export const WORKSPACE_BACKUP_CLIENT_KEYS = [
  "psv-drafts",
  "psv-draft-attachments",
  "psv-draft-send-ids",
  "psv-draft-channel-modes",
  "psv-skin",
  "psv-show-threads",
  "psv-show-run-card",
  "psv-send-key",
  "psv-color-user-bubbles",
  "psv-chat-width",
  "perseva.sidebarDensity",
  "perseva.sidebarToolsLayout",
  "perseva.sidebarCollapsedSections.v1",
  "perseva.sidebarSectionOrder.v1",
] as const;

export type WorkspaceBackupClientState = Partial<Record<(typeof WORKSPACE_BACKUP_CLIENT_KEYS)[number], string>>;
