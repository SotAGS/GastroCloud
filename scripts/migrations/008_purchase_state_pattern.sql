-- Expande el ciclo de vida de las órdenes de compra siguiendo el State Pattern.
-- La transacción termina antes de usar los nuevos valores del enum.
BEGIN;

DO $$
DECLARE
  purchase_status_type text;
BEGIN
  SELECT c.udt_name INTO purchase_status_type
  FROM information_schema.columns c
  WHERE c.table_schema = current_schema()
    AND c.table_name = 'purchase'
    AND c.column_name = 'status';

  IF purchase_status_type IS NULL THEN
    RAISE EXCEPTION 'No se encontró purchase.status para migrar los estados de compra.';
  END IF;

  EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', purchase_status_type, 'PARCIALMENTE_COMPLETA');
  EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', purchase_status_type, 'COMPLETA');
  EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', purchase_status_type, 'CERRADA_CON_FALTANTE');
  EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', purchase_status_type, 'CERRADA');
END $$;

COMMIT;

BEGIN;

ALTER TABLE purchase_detail
  ADD COLUMN IF NOT EXISTS received_quantity numeric(14, 3) NOT NULL DEFAULT 0;

-- Las compras que antes figuraban como recibidas ya impactaron todo el stock.
UPDATE purchase_detail pd
SET received_quantity = pd.quantity
FROM purchase p
WHERE p.id = pd.purchase_id
  AND p.status = 'RECIBIDA'
  AND pd.received_quantity = 0;

-- Mantiene esas compras en el estado equivalente del nuevo flujo.
UPDATE purchase
SET status = 'COMPLETA'
WHERE status = 'RECIBIDA';

COMMIT;
