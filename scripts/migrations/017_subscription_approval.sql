BEGIN;

CREATE TABLE IF NOT EXISTS subscription_request (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES company(id),
  requested_by_user_id uuid NOT NULL REFERENCES "user"(id),
  amount numeric(12, 2) NOT NULL DEFAULT 1 CHECK (amount > 0),
  currency varchar(3) NOT NULL DEFAULT 'ARS',
  status varchar(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by_user_id uuid REFERENCES "user"(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS subscription_request_one_pending_per_company_idx
  ON subscription_request (company_id) WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS subscription_request_status_created_idx
  ON subscription_request (status, created_at);

COMMIT;
