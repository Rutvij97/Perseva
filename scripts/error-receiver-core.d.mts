export interface AcceptedReport {
  receivedAt: number;
  id: string;
  place: string;
  name: string;
  message: string;
  version: string;
  platform: string;
  installId: string;
  count: number;
  newSince: number;
  stack: string[];
}
export interface FailureRow {
  id: string;
  place: string;
  name: string;
  message: string;
  stack: string[];
  times: number;
  installs: number;
  versions: string[];
  lastAt: number;
}
export declare const REPORT_MAX_BYTES: number;
export declare const REPORTS_PER_MINUTE: number;
export declare function acceptReport(body: unknown, now?: number): AcceptedReport | null;
export declare function summarize(lines: readonly string[]): FailureRow[];
export interface AcceptedBugReport {
  receivedAt: number;
  installId: string;
  appVersion: string;
  platform: string;
  description: string;
  diagnostics: string;
  contact: string;
}
export interface BugRow extends AcceptedBugReport {
  id: string;
  status: string;
  fixedIn: string | null;
}
export declare const BUG_REPORT_MAX_BYTES: number;
export declare const BUG_REPORT_STATUS_MAX_IDS: number;
export declare function acceptBugReport(body: unknown, now?: number): AcceptedBugReport | null;
export declare function acceptStatusQuestion(body: unknown): { installId: string; ids: string[] } | null;
export declare function page(rows: readonly FailureRow[], bugs?: readonly BugRow[]): string;
export declare function basicPassword(header: unknown): string;
