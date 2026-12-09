BEGIN;

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS recovery_email varchar(120);
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS reset_token_hash varchar(64);
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS reset_expires_at timestamptz;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS reset_requested_at timestamptz;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS auth_version integer NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS user_reset_token_hash_uq ON "user" (reset_token_hash);

COMMIT;
