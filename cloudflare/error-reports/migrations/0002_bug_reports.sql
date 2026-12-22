-- A report a person sent with @devs: their own words and what the app added, one row each, read by the maintainer.
-- `status` is `received` until the maintainer sets it to `fixed` and names the release in `fixed_in`; the app that sent
-- the report asks about it and tells its person once it runs that release.
CREATE TABLE bug_reports (
  id TEXT PRIMARY KEY,
  install_id TEXT NOT NULL,
  app_version TEXT NOT NULL,
  platform TEXT NOT NULL,
  description TEXT NOT NULL,
  diagnostics TEXT NOT NULL,
  contact TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  fixed_in TEXT
) WITHOUT ROWID;

CREATE INDEX bug_reports_received_at ON bug_reports (received_at);
CREATE INDEX bug_reports_install ON bug_reports (install_id);
