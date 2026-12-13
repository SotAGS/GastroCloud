BEGIN;

ALTER TABLE product
  ADD COLUMN IF NOT EXISTS product_type varchar(20) NOT NULL DEFAULT 'PRODUCT';

-- Los artículos que ya forman parte de una receta se consideran materias primas.
UPDATE product AS ingredient
SET product_type = 'RAW_MATERIAL'
WHERE ingredient.company_id IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM product_recipe_item AS recipe
    WHERE recipe.company_id = ingredient.company_id
      AND recipe.ingredient_product_id = ingredient.id
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'product_product_type_check'
  ) THEN
    ALTER TABLE product
      ADD CONSTRAINT product_product_type_check
      CHECK (product_type IN ('PRODUCT', 'RAW_MATERIAL'));
  END IF;
END $$;

COMMIT;
