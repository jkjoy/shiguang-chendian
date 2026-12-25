-- Existing accounts keep their current password. Only generated credentials
-- require a password change before administrative actions are allowed.
ALTER TABLE admin_account ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0
  CHECK (must_change_password IN (0, 1));
