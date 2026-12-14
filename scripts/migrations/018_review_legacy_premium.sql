BEGIN;

WITH legacy_premium AS (
  SELECT c.id AS company_id, admin.id AS user_id
  FROM company c
  JOIN LATERAL (
    SELECT u.id
    FROM "user" u
    JOIN role r ON r.id = u.role_id AND upper(r.name) = 'ADMIN'
    WHERE u.company_id = c.id AND u.is_active = true
    ORDER BY u.created_at ASC, u.id ASC
    LIMIT 1
  ) admin ON true
  WHERE c.is_support_operator = false
    AND c.is_active = true
    AND c.subscription_plan = 'PREMIUM'
    AND c.subscription_status = 'ACTIVE'
    AND (c.premium_expires_at IS NULL OR c.premium_expires_at > now())
    AND NOT EXISTS (
      SELECT 1 FROM subscription_request sr
      WHERE sr.company_id = c.id AND sr.status IN ('APPROVED', 'PENDING')
    )
)
INSERT INTO subscription_request (
  id, company_id, requested_by_user_id, amount, currency, status, created_at, updated_at
)
SELECT gen_random_uuid(), company_id, user_id, 1, 'ARS', 'PENDING', now(), now()
FROM legacy_premium
ON CONFLICT DO NOTHING;

UPDATE company c
SET subscription_plan = 'FREEMIUM',
    subscription_status = 'ACTIVE',
    premium_expires_at = NULL,
    updated_at = now()
WHERE c.is_support_operator = false
  AND c.is_active = true
  AND c.subscription_plan = 'PREMIUM'
  AND c.subscription_status = 'ACTIVE'
  AND (c.premium_expires_at IS NULL OR c.premium_expires_at > now())
  AND EXISTS (
    SELECT 1 FROM subscription_request sr
    WHERE sr.company_id = c.id AND sr.status = 'PENDING'
  )
  AND NOT EXISTS (
    SELECT 1 FROM subscription_request sr
    WHERE sr.company_id = c.id AND sr.status = 'APPROVED'
  );

COMMIT;
