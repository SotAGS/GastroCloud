BEGIN;

CREATE TABLE IF NOT EXISTS company_backup (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES company(id),
  created_by_user_id uuid NOT NULL,
  created_by_name varchar(120) NOT NULL,
  kind varchar(20) NOT NULL CHECK (kind IN ('MANUAL', 'PRE_DELETE', 'PRE_RESTORE')),
  counts jsonb NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS company_backup_company_created_idx
  ON company_backup (company_id, created_at DESC);

COMMIT;
