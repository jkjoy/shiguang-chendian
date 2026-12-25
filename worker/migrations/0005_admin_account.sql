-- Keep credentials out of the public settings table. Only the D1 owner can
-- read the initial setup code. Claiming the single account consumes it.
CREATE TABLE IF NOT EXISTS admin_account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  username TEXT,
  password_hash TEXT,
  salt TEXT,
  iterations INTEGER,
  setup_code TEXT,
  CHECK (
    (setup_code IS NOT NULL AND username IS NULL AND password_hash IS NULL AND salt IS NULL AND iterations IS NULL)
    OR (setup_code IS NULL AND username IS NOT NULL AND password_hash IS NOT NULL AND salt IS NOT NULL AND iterations IS NOT NULL)
  )
);

INSERT OR IGNORE INTO admin_account (id, setup_code) VALUES (1, lower(hex(randomblob(16))));

CREATE TRIGGER IF NOT EXISTS admin_account_revoke_sessions AFTER UPDATE ON admin_account
BEGIN
  DELETE FROM admin_sessions;
END;
