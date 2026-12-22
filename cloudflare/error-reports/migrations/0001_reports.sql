-- One row for each failure on each install in each version: what arrives again adds to `times`, so the table grows
-- with the number of installs and of different failures, not with how often anything fails.
CREATE TABLE reports (
  id TEXT NOT NULL,
  install_id TEXT NOT NULL,
  version TEXT NOT NULL,
  place TEXT NOT NULL,
  name TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT NOT NULL,
  platform TEXT NOT NULL,
  times INTEGER NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (id, install_id, version)
) WITHOUT ROWID;

CREATE INDEX reports_last_at ON reports (last_at);

-- How many rows `reports` holds, kept beside it so that the limit on them costs one row read, not a count of all.
CREATE TABLE kept (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  rows INTEGER NOT NULL
);
INSERT INTO kept (one, rows) VALUES (1, 0);
