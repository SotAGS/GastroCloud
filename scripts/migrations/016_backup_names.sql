BEGIN;

ALTER TABLE company_backup
  ADD COLUMN IF NOT EXISTS name varchar(120);

UPDATE company_backup
SET name = CASE kind
  WHEN 'MANUAL' THEN 'Backup manual · ' || to_char(created_at, 'DD/MM/YYYY HH24:MI')
  WHEN 'PRE_DELETE' THEN 'Resguardo automático antes de borrar datos'
  WHEN 'PRE_RESTORE' THEN 'Resguardo automático antes de recuperar datos'
  ELSE 'Backup anterior'
END
WHERE name IS NULL OR btrim(name) = '';

ALTER TABLE company_backup
  ALTER COLUMN name SET DEFAULT 'Backup',
  ALTER COLUMN name SET NOT NULL;

COMMIT;
