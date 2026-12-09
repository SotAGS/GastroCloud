BEGIN;

LOCK TABLE product IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM product
    WHERE company_id IS NOT NULL AND local_id IS NOT NULL
    GROUP BY company_id, name_normalized HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM product
    WHERE company_id IS NOT NULL AND local_id IS NOT NULL AND sku IS NOT NULL
    GROUP BY company_id, sku HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Hay productos con nombres o SKU duplicados en una empresa; revisa sus datos e historiales antes de migrar.';
  END IF;
END $$;

DROP INDEX IF EXISTS product_local_sku_uq;
DROP INDEX IF EXISTS product_local_name_normalized_uq;
CREATE UNIQUE INDEX IF NOT EXISTS product_company_sku_uq
  ON product (company_id, sku) WHERE local_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS product_company_name_normalized_uq
  ON product (company_id, name_normalized) WHERE local_id IS NOT NULL;

COMMIT;
