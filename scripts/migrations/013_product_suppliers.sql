BEGIN;

ALTER TABLE product
  ADD COLUMN supplier_id uuid;

-- Reuse the supplier most often used for this product's prior purchases,
-- considering only suppliers that are active in the same company.
WITH supplier_usage AS (
  SELECT
    pd.product_id,
    p.company_id,
    po.supplier_id,
    count(*) AS purchase_count,
    max(po.purchase_date) AS last_purchase_date
  FROM purchase_detail AS pd
  JOIN purchase AS po ON po.id = pd.purchase_id
  JOIN product AS p ON p.id = pd.product_id
  JOIN supplier AS s
    ON s.id = po.supplier_id
   AND s.company_id IS NOT DISTINCT FROM p.company_id
   AND s.is_active = true
   AND s.deleted_at IS NULL
  WHERE po.company_id IS NOT DISTINCT FROM p.company_id
  GROUP BY pd.product_id, p.company_id, po.supplier_id
), preferred_supplier AS (
  SELECT DISTINCT ON (product_id) product_id, supplier_id
  FROM supplier_usage
  ORDER BY product_id, purchase_count DESC, last_purchase_date DESC, supplier_id
)
UPDATE product AS p
SET supplier_id = preferred_supplier.supplier_id
FROM preferred_supplier
WHERE preferred_supplier.product_id = p.id;

-- If a company has exactly one active supplier, use that unambiguous choice.
WITH sole_supplier AS (
  SELECT company_id, (array_agg(id ORDER BY id))[1] AS supplier_id
  FROM supplier
  WHERE is_active = true AND deleted_at IS NULL
  GROUP BY company_id
  HAVING count(*) = 1
)
UPDATE product AS p
SET supplier_id = sole_supplier.supplier_id
FROM sole_supplier
WHERE p.supplier_id IS NULL
  AND p.company_id IS NOT DISTINCT FROM sole_supplier.company_id;

-- When neither purchase history nor a sole supplier identifies the vendor,
-- accept only an exact supplier-name match contained in the product name.
UPDATE product AS p
SET supplier_id = s.id
FROM supplier AS s
WHERE p.supplier_id IS NULL
  AND s.company_id IS NOT DISTINCT FROM p.company_id
  AND s.is_active = true
  AND s.deleted_at IS NULL
  AND position(s.business_name_normalized IN p.name_normalized) > 0;

-- Do not guess between multiple suppliers when history cannot identify one.
-- Create a clearly named inactive supplier so the product remains linked and
-- can be reassigned from the catalog before it is added to a purchase cart.
INSERT INTO supplier (
  id,
  company_id,
  business_name,
  business_name_normalized,
  is_active,
  created_at,
  updated_at
)
SELECT
  gen_random_uuid(),
  unresolved.company_id,
  'Pendiente de asignar (' || coalesce(left(unresolved.company_id::text, 8), 'global') || ')',
  upper('pendiente de asignar (' || coalesce(left(unresolved.company_id::text, 8), 'global') || ')'),
  false,
  now(),
  now()
FROM (SELECT DISTINCT company_id FROM product WHERE supplier_id IS NULL) AS unresolved
WHERE NOT EXISTS (
  SELECT 1
  FROM supplier AS existing
  WHERE existing.company_id IS NOT DISTINCT FROM unresolved.company_id
    AND existing.business_name_normalized = upper('pendiente de asignar (' || coalesce(left(unresolved.company_id::text, 8), 'global') || ')')
);

UPDATE product AS p
SET supplier_id = s.id
FROM supplier AS s
WHERE p.supplier_id IS NULL
  AND s.company_id IS NOT DISTINCT FROM p.company_id
  AND s.business_name_normalized = upper('pendiente de asignar (' || coalesce(left(p.company_id::text, 8), 'global') || ')');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM product WHERE supplier_id IS NULL) THEN
    RAISE EXCEPTION 'No se pudo asignar un proveedor a todos los productos.';
  END IF;
END $$;

ALTER TABLE product
  ALTER COLUMN supplier_id SET NOT NULL;

ALTER TABLE product
  ADD CONSTRAINT product_supplier_id_fkey
  FOREIGN KEY (supplier_id) REFERENCES supplier(id)
  ON UPDATE CASCADE ON DELETE RESTRICT;

CREATE INDEX product_supplier_id_idx ON product(supplier_id);

COMMIT;
