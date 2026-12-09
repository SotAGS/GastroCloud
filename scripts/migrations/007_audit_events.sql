BEGIN;

CREATE TABLE IF NOT EXISTS audit_event (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES company(id),
  user_id uuid NOT NULL REFERENCES "user"(id),
  user_name varchar(120) NOT NULL,
  local_id uuid REFERENCES "local"(id),
  event_type varchar(20) NOT NULL,
  details varchar(255),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_event_company_created_idx
  ON audit_event (company_id, created_at DESC);

COMMIT;
